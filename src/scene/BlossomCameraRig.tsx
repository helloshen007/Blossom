import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { liveTelemetry, useBlossomStore } from '../store/useBlossomStore';
import type { CameraPresetId } from '../types/blossom';

const { damp, clamp } = THREE.MathUtils;

interface PresetPose {
  azimuth: number;
  polar: number; // 从 +Y 北极向下的极角 (0..PI)，PI/2 为平视
  distance: number;
  targetY: number;
}

const PRESETS: Record<CameraPresetId, PresetPose> = {
  crown: {
    azimuth: 0.24,
    polar: 1.21,
    distance: 8.55,
    targetY: -0.14,
  },
  core: {
    azimuth: 0.16,
    polar: 1.06,
    distance: 3.25,
    targetY: 0.74,
  },
  mechanism: {
    azimuth: 1.18,
    polar: 1.18,
    distance: 3.68,
    targetY: -0.98,
  },
  gears: {
    azimuth: 0.52,
    polar: 0.88,
    distance: 2.95,
    targetY: -1.16,
  },
  escapement: {
    azimuth: 1.31, // 正对 75° 瑞士擒纵观察窗
    polar: 1.36,
    distance: 2.55,
    targetY: -0.92,
  },
  screws: {
    azimuth: 0.04,
    polar: 1.26,
    distance: 3.05,
    targetY: -0.88,
  },
  hydraulics: {
    azimuth: 0.38,
    polar: 1.14,
    distance: 3.85,
    targetY: -0.32,
  },
  top: {
    azimuth: 0.24,
    polar: 0.24,
    distance: 8.15,
    targetY: 0.12,
  },
  low: {
    azimuth: 0.24,
    polar: 1.78,
    distance: 7.95,
    targetY: 0.10,
  },
};

const _helloPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.32);
const _helloRaycaster = new THREE.Raycaster();
const _helloNdc = new THREE.Vector2();
const _helloHit = new THREE.Vector3();

/**
 * 360° 全阻尼 3D 透视环绕相机控制器：
 * - 支持九大部位微距直达（花冠全景 / 圣核 / 机芯 / 行星齿轮 / 瑞士擒纵 / 丝杠 / 液压连杆 / 俯视 / 仰视）
 * - 支持单瓣伴飞追踪摄影（followPetalId）与环绕展示（autoOrbitCamera）
 * - 开场粒子 Hello 阶段实时将鼠标/指尖投影至 Hello 平面驱动三维弹性拨动
 */
export function BlossomCameraRig() {
  const { camera, gl, size } = useThree();

  const rig = useRef({
    targetAz: PRESETS.crown.azimuth,
    targetPolar: PRESETS.crown.polar,
    targetDist: PRESETS.crown.distance,
    targetLookX: 0,
    targetLookY: PRESETS.crown.targetY,
    targetLookZ: 0,

    curAz: PRESETS.crown.azimuth,
    curPolar: PRESETS.crown.polar,
    curDist: PRESETS.crown.distance,
    curLookX: 0,
    curLookY: PRESETS.crown.targetY,
    curLookZ: 0,

    parallaxAz: 0,
    parallaxPolar: 0,

    lastReqSeq: 0,
    lastCustomSeq: 0,
    lastResetSeq: 0,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    dragMovedPx: 0,
    pinchStartDist: 0,
    pinchStartCamDist: PRESETS.crown.distance,
    prevHelloX: 99,
    prevHelloY: 99,
  });

  const lookTarget = useRef(new THREE.Vector3(0, PRESETS.crown.targetY, 0));

  useEffect(() => {
    const dom = gl.domElement;
    const activeTouches = new Map<number, { x: number; y: number }>();

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      liveTelemetry.pointerNdcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      liveTelemetry.pointerNdcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
      liveTelemetry.pointerActive = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      updateNdc(e.clientX, e.clientY);
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // V3 第一幕 Hello 交互阶段：单指/鼠标滑动完全用于果冻拨动粒子，不旋转相机
      const phase = useBlossomStore.getState().introPhase;
      if (phase !== 'done') {
        return;
      }

      if (activeTouches.size === 2) {
        const pts = [...activeTouches.values()];
        rig.current.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        rig.current.pinchStartCamDist = rig.current.targetDist;
        rig.current.dragging = false;
        useBlossomStore.getState().setChargingInput(false);
        return;
      }

      if (e.button !== 0 && e.pointerType === 'mouse') return;
      rig.current.dragging = true;
      rig.current.pointerId = e.pointerId;
      rig.current.lastX = e.clientX;
      rig.current.lastY = e.clientY;
      rig.current.dragMovedPx = 0;

      const ndcR = Math.hypot(liveTelemetry.pointerNdcX, liveTelemetry.pointerNdcY - 0.08);
      if (ndcR < 0.22) {
        liveTelemetry.pointerDownOnCore = true;
      }
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e: PointerEvent) => {
      updateNdc(e.clientX, e.clientY);
      if (activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (activeTouches.size === 2) {
        const pts = [...activeTouches.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (rig.current.pinchStartDist > 12 && d > 12) {
          const ratio = rig.current.pinchStartDist / d;
          rig.current.targetDist = clamp(rig.current.pinchStartCamDist * ratio, 2.2, 14.8);
        }
        return;
      }

      if (!rig.current.dragging || e.pointerId !== rig.current.pointerId) return;
      const dx = e.clientX - rig.current.lastX;
      const dy = e.clientY - rig.current.lastY;
      rig.current.lastX = e.clientX;
      rig.current.lastY = e.clientY;
      rig.current.dragMovedPx += Math.hypot(dx, dy);

      if (rig.current.dragMovedPx > 6 && liveTelemetry.pointerDownOnCore) {
        liveTelemetry.pointerDownOnCore = false;
        useBlossomStore.getState().setChargingInput(false);
      }

      const rotScale = 0.0052;
      rig.current.targetAz -= dx * rotScale;
      rig.current.targetPolar = clamp(rig.current.targetPolar - dy * rotScale, 0.2, 2.52);
    };

    const onPointerUp = (e: PointerEvent) => {
      activeTouches.delete(e.pointerId);
      if (e.pointerId === rig.current.pointerId) {
        rig.current.dragging = false;
        rig.current.pointerId = -1;
      }
      if (liveTelemetry.pointerDownOnCore) {
        liveTelemetry.pointerDownOnCore = false;
        useBlossomStore.getState().setChargingInput(false);
      }
      try {
        if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      } catch {}
    };

    const onPointerLeave = () => {
      if (!rig.current.dragging) {
        liveTelemetry.pointerActive = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(clamp(e.deltaY, -180, 180) * 0.0011);
      rig.current.targetDist = clamp(rig.current.targetDist * factor, 2.2, 14.8);
    };

    const onDoubleClick = (e: MouseEvent) => {
      const phase = useBlossomStore.getState().introPhase;
      if (phase === 'hello') {
        useBlossomStore.getState().awakenMechanicalFlower();
        return;
      }
      if (phase !== 'done') return;
      updateNdc(e.clientX, e.clientY);
      const ndcR = Math.hypot(liveTelemetry.pointerNdcX, liveTelemetry.pointerNdcY);
      if (ndcR < 0.45 && liveTelemetry.masterOpenness > 0.35) {
        useBlossomStore.getState().triggerStartleReflex();
      } else {
        useBlossomStore.getState().resetCameraOrbit();
      }
    };

    const holdInterval = window.setInterval(() => {
      if (liveTelemetry.pointerDownOnCore && rig.current.dragMovedPx <= 6 && !liveTelemetry.isChargingInput) {
        useBlossomStore.getState().setChargingInput(true);
      }
    }, 110);

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('dblclick', onDoubleClick);

    return () => {
      window.clearInterval(holdInterval);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('dblclick', onDoubleClick);
    };
  }, [gl]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const r = rig.current;
    const store = useBlossomStore.getState();

    // V3 第一幕果冻 Hello 平面投影（实时输出准确世界位置与划动速度给欠阻尼弹簧物理引擎）
    if (store.introPhase === 'hello' && liveTelemetry.pointerActive) {
      _helloNdc.set(liveTelemetry.pointerNdcX, liveTelemetry.pointerNdcY);
      _helloRaycaster.setFromCamera(_helloNdc, camera);
      const hit = _helloRaycaster.ray.intersectPlane(_helloPlane, _helloHit);
      if (hit && Math.abs(_helloHit.x) < 6.5 && Math.abs(_helloHit.y - 0.14) < 4.5) {
        const vx = r.prevHelloX < 50 ? clamp((_helloHit.x - r.prevHelloX) / Math.max(dt, 0.008), -16, 16) : 0;
        const vy = r.prevHelloY < 50 ? clamp((_helloHit.y - r.prevHelloY) / Math.max(dt, 0.008), -16, 16) : 0;
        r.prevHelloX = _helloHit.x;
        r.prevHelloY = _helloHit.y;
        liveTelemetry.helloPointerActive = true;
        liveTelemetry.helloFocus[0] = _helloHit.x;
        liveTelemetry.helloFocus[1] = _helloHit.y;
        liveTelemetry.helloFocus[2] = _helloHit.z;
        liveTelemetry.helloVel[0] = damp(liveTelemetry.helloVel[0], vx, 18, dt);
        liveTelemetry.helloVel[1] = damp(liveTelemetry.helloVel[1], vy, 18, dt);
      } else {
        liveTelemetry.helloPointerActive = false;
      }
    } else {
      r.prevHelloX = 99;
      r.prevHelloY = 99;
      liveTelemetry.helloPointerActive = false;
      liveTelemetry.helloFocus[0] = 99;
      liveTelemetry.helloFocus[1] = 99;
      liveTelemetry.helloVel[0] = damp(liveTelemetry.helloVel[0], 0, 10, dt);
      liveTelemetry.helloVel[1] = damp(liveTelemetry.helloVel[1], 0, 10, dt);
    }

    if (r.lastCustomSeq !== liveTelemetry.customCameraSeq && liveTelemetry.customCameraPose) {
      r.lastCustomSeq = liveTelemetry.customCameraSeq;
      const cp = liveTelemetry.customCameraPose;
      r.targetAz = cp.azimuth;
      r.targetPolar = cp.polar;
      r.targetDist = cp.distance;
      r.targetLookX = 0;
      r.targetLookY = cp.targetY;
      r.targetLookZ = 0;
      if (cp.immediate || store.reducedMotion) {
        r.curAz = cp.azimuth;
        r.curPolar = cp.polar;
        r.curDist = cp.distance;
        r.curLookX = 0;
        r.curLookY = cp.targetY;
        r.curLookZ = 0;
      }
    }

    if (r.lastReqSeq !== liveTelemetry.cameraRequestSeq) {
      r.lastReqSeq = liveTelemetry.cameraRequestSeq;
      const p = PRESETS[store.cameraPreset];
      const turns = Math.round((r.curAz - p.azimuth) / (Math.PI * 2));
      r.targetAz = p.azimuth + turns * Math.PI * 2;
      r.targetPolar = p.polar;
      r.targetDist = p.distance;
      r.targetLookX = 0;
      r.targetLookY = p.targetY;
      r.targetLookZ = 0;
      if (store.reducedMotion) {
        r.curAz = r.targetAz;
        r.curPolar = r.targetPolar;
        r.curDist = r.targetDist;
        r.curLookX = 0;
        r.curLookY = r.targetLookY;
        r.curLookZ = 0;
      }
    }

    // 环绕展示模式
    if (store.autoOrbitCamera && !r.dragging && !store.reducedMotion) {
      r.targetAz += dt * 0.28 * liveTelemetry.curSpeedScale;
    }

    // 单瓣伴飞追踪摄影：平滑锁定目标花瓣世界坐标，镜头无跳变、不遮挡
    if (store.followPetalId !== null) {
      const p = liveTelemetry.petals[store.followPetalId];
      if (p) {
        r.targetLookX = p.pos[0] * 0.72;
        r.targetLookY = clamp(p.pos[1], -0.4, 2.6);
        r.targetLookZ = p.pos[2] * 0.72;
        if (!r.dragging) {
          r.targetDist = 3.85;
          r.targetPolar = clamp(1.18 - p.pos[1] * 0.08, 0.55, 1.65);
        }
      }
    } else {
      r.targetLookX = 0;
      r.targetLookZ = 0;
    }

    // 序列合体单瓣锁扣微震动衰减
    liveTelemetry.cameraImpulse = damp(liveTelemetry.cameraImpulse, 0, 12.0, dt);
    const impulseOffset = store.reducedMotion ? 0 : -liveTelemetry.cameraImpulse * 0.14;

    const hand = liveTelemetry.hand;
    const wantParallaxAz = hand.detected && !store.reducedMotion ? hand.palmNdcX * 0.11 : 0;
    const wantParallaxPolar = hand.detected && !store.reducedMotion ? -hand.palmNdcY * 0.08 : 0;
    r.parallaxAz = damp(r.parallaxAz, wantParallaxAz, 3.8, dt);
    r.parallaxPolar = damp(r.parallaxPolar, wantParallaxPolar, 3.8, dt);

    const aspect = size.width / Math.max(size.height, 1);
    const isIntroWord = store.introPhase === 'hello';
    // 开场 Blossom 阶段采用正面居中构图：桌面宽阔大气（约占屏宽 64%），手机竖屏按视锥宽度动态拉距保证 7 个字母完整不裁切、不强行缩字
    const aspectScale = isIntroWord
      ? aspect < 1.24
        ? clamp(1.28 / Math.max(aspect, 0.38), 1.0, 2.78)
        : 1.0
      : aspect < 1.05
        ? clamp(1.04 / Math.max(aspect, 0.42), 1.0, 1.72)
        : 1.0;

    const explodeScale =
      !isIntroWord && store.cameraPreset === 'crown' && store.followPetalId === null
        ? liveTelemetry.blueprintBlend > 0.05
          ? 1.0 + 0.28 * liveTelemetry.blueprintBlend
          : liveTelemetry.disassembledCount > 0
            ? 1.18
            : 1.0
        : 1.0;

    const goalAz = isIntroWord ? 0 : r.targetAz;
    const goalPolar = isIntroWord ? Math.PI * 0.5 : r.targetPolar;
    const goalDist = (isIntroWord ? 6.65 : r.targetDist) * aspectScale * explodeScale + impulseOffset;
    const goalLookX = isIntroWord ? 0 : r.targetLookX;
    const goalLookY = isIntroWord ? 0.14 : r.targetLookY;
    const goalLookZ = isIntroWord ? 0 : r.targetLookZ;

    r.curAz = damp(r.curAz, goalAz, isIntroWord ? 7.2 : 5.2, dt);
    r.curPolar = damp(r.curPolar, goalPolar, isIntroWord ? 7.2 : 5.2, dt);
    r.curDist = damp(r.curDist, goalDist, isIntroWord ? 6.5 : 4.6, dt);
    r.curLookX = damp(r.curLookX, goalLookX, 5.5, dt);
    r.curLookY = damp(r.curLookY, goalLookY, 5.5, dt);
    r.curLookZ = damp(r.curLookZ, goalLookZ, 5.5, dt);

    const finalAz = r.curAz + (isIntroWord ? 0 : r.parallaxAz);
    const finalPolar = clamp(r.curPolar + (isIntroWord ? 0 : r.parallaxPolar), 0.18, 2.58);
    const sinP = Math.sin(finalPolar);

    camera.position.set(
      r.curLookX + sinP * Math.sin(finalAz) * r.curDist,
      r.curLookY + Math.cos(finalPolar) * r.curDist,
      r.curLookZ + sinP * Math.cos(finalAz) * r.curDist,
    );
    lookTarget.current.set(r.curLookX, r.curLookY, r.curLookZ);
    camera.lookAt(lookTarget.current);
  });

  return null;
}
