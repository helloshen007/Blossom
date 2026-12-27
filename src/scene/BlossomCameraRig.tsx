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
    polar: 1.21, // ~20° 斜俯视，完整纳构三层 18 瓣花冠与底部尖碑及反重力铅垂光针（与底栏留出从容呼吸余量）
    distance: 8.55,
    targetY: -0.14,
  },
  core: {
    azimuth: 0.16,
    polar: 1.06, // 微距凝视中央三轴 Cardan 万向节与 14 切面双锥全息晶核
    distance: 3.25,
    targetY: 0.74,
  },
  mechanism: {
    azimuth: 1.18, // 3/4 精密钟表检视方位：正对 75° 瑞士擒纵狭缝与液压套筒；开启传动透视时直视太阳轮、行星轮与丝杠啮合
    polar: 1.18,
    distance: 3.68,
    targetY: -0.98,
  },
};

/**
 * 360° 全阻尼 3D 透视环绕相机控制器：
 * - 全程指数阻尼 THREE.MathUtils.damp 过渡（零瞬移、零弹簧过冲）
 * - 自动适配窄屏/竖屏视口比例，确保完整机械莲华在 390x844 竖屏至 1440x900 宽屏均构图从容
 * - 支持左键/单指拖拽环绕、滚轮/双指缩放、三机位平滑巡航、手掌空间微视差，且与花心长按蓄能无冲突
 */
export function BlossomCameraRig() {
  const { camera, gl, size } = useThree();

  const rig = useRef({
    targetAz: PRESETS.crown.azimuth,
    targetPolar: PRESETS.crown.polar,
    targetDist: PRESETS.crown.distance,
    targetLookY: PRESETS.crown.targetY,

    curAz: PRESETS.crown.azimuth,
    curPolar: PRESETS.crown.polar,
    curDist: PRESETS.crown.distance,
    curLookY: PRESETS.crown.targetY,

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

      // 若按在画面中央圣核附近区域，预备长按蓄能（一旦拖动超过 6px 立即转为纯粹旋转视角，互不干扰！）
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
          rig.current.targetDist = clamp(rig.current.pinchStartCamDist * ratio, 2.45, 14.5);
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
      rig.current.targetPolar = clamp(rig.current.targetPolar - dy * rotScale, 0.22, 2.52);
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
      rig.current.targetDist = clamp(rig.current.targetDist * factor, 2.45, 14.5);
    };

    const onDoubleClick = (e: MouseEvent) => {
      updateNdc(e.clientX, e.clientY);
      const ndcR = Math.hypot(liveTelemetry.pointerNdcX, liveTelemetry.pointerNdcY);
      // 双击花冠区域触发含羞应激护核演示；双击空白边缘复位视角
      if (ndcR < 0.45 && liveTelemetry.masterOpenness > 0.35) {
        useBlossomStore.getState().triggerStartleReflex();
      } else {
        useBlossomStore.getState().resetCameraOrbit();
      }
    };

    // 长按花心判定定时器（按住不动 220ms 进入发条上弦蓄能）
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

    // 响应精确自定义观测机位（用于一致的跨轮次 A/B 视觉验收及微距检视）
    if (r.lastCustomSeq !== liveTelemetry.customCameraSeq && liveTelemetry.customCameraPose) {
      r.lastCustomSeq = liveTelemetry.customCameraSeq;
      const cp = liveTelemetry.customCameraPose;
      r.targetAz = cp.azimuth;
      r.targetPolar = cp.polar;
      r.targetDist = cp.distance;
      r.targetLookY = cp.targetY;
      if (cp.immediate || store.reducedMotion) {
        r.curAz = cp.azimuth;
        r.curPolar = cp.polar;
        r.curDist = cp.distance;
        r.curLookY = cp.targetY;
      }
    }

    // 响应三机位巡航或视角复位请求
    if (r.lastReqSeq !== liveTelemetry.cameraRequestSeq) {
      r.lastReqSeq = liveTelemetry.cameraRequestSeq;
      const p = PRESETS[store.cameraPreset];
      // 将目标方位角就近对齐当前圈数，避免绕远旋转一整圈
      const turns = Math.round((r.curAz - p.azimuth) / (Math.PI * 2));
      r.targetAz = p.azimuth + turns * Math.PI * 2;
      r.targetPolar = p.polar;
      r.targetDist = p.distance;
      r.targetLookY = p.targetY;
      if (store.reducedMotion) {
        r.curAz = r.targetAz;
        r.curPolar = r.targetPolar;
        r.curDist = r.targetDist;
        r.curLookY = r.targetLookY;
      }
    }

    // 摄像头手势追踪时赋予极克制的手掌空间微视差（如同透过深空展柜观察立体圣物）
    const hand = liveTelemetry.hand;
    const wantParallaxAz = hand.detected && !store.reducedMotion ? hand.palmNdcX * 0.11 : 0;
    const wantParallaxPolar = hand.detected && !store.reducedMotion ? -hand.palmNdcY * 0.08 : 0;
    r.parallaxAz = damp(r.parallaxAz, wantParallaxAz, 3.8, dt);
    r.parallaxPolar = damp(r.parallaxPolar, wantParallaxPolar, 3.8, dt);

    // 窄屏（如 390x844 竖屏）自动按宽高比温和拉远相机，确保盛开时 7.1 单位花冠左右零裁切
    const aspect = size.width / Math.max(size.height, 1);
    const aspectScale = aspect < 1.05 ? clamp(1.04 / Math.max(aspect, 0.42), 1.0, 1.72) : 1.0;

    r.curAz = damp(r.curAz, r.targetAz, 5.2, dt);
    r.curPolar = damp(r.curPolar, r.targetPolar, 5.2, dt);
    r.curDist = damp(r.curDist, r.targetDist * aspectScale, 5.2, dt);
    r.curLookY = damp(r.curLookY, r.targetLookY, 5.0, dt);

    const finalAz = r.curAz + r.parallaxAz;
    const finalPolar = clamp(r.curPolar + r.parallaxPolar, 0.18, 2.58);
    const sinP = Math.sin(finalPolar);

    camera.position.set(
      sinP * Math.sin(finalAz) * r.curDist,
      r.curLookY + Math.cos(finalPolar) * r.curDist,
      sinP * Math.cos(finalAz) * r.curDist,
    );
    lookTarget.current.set(0, r.curLookY, 0);
    camera.lookAt(lookTarget.current);
  });

  return null;
}
