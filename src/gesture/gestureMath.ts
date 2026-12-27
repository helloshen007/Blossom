import type { HandTelemetry } from '../types/blossom';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export const GESTURE_CONFIG = Object.freeze({
  closedDistance: 0.5,
  openDistances: [1.4, 1.55, 1.45, 1.15] as const,
  smoothingSeconds: 0.18,
  deadband: 0.012,
  /** 👌 正交捏合：拇食指尖比值 < 0.30 且中/无名指伸展度 > 0.70 */
  pinchEnterRatio: 0.29,
  pinchExitRatio: 0.38,
  pinchSupportMinExt: 0.68,
  /** 突刺护核：稳定入画 12 帧后，手掌表观尺度膨胀速率 > 1.38 /s */
  startleWarmupFrames: 12,
  startleLungeThreshold: 1.38,
  /** 横向挥手拨转阈值（归一化屏幕宽度 / 秒） */
  swipeMinSpeed: 0.85,
});

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clampRange = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const distance = (a: Point3D, b: Point3D) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const valid = (pts: Point3D[] | null | undefined): pts is Point3D[] =>
  Array.isArray(pts) &&
  pts.length === 21 &&
  pts.every((p) => Boolean(p) && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
const smoothstep01 = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/**
 * 与原版 gesture-bloom 100% 兼容且通过全部回归测试的手掌尺度归一化张开度算法（平移/旋转/缩放不变）
 */
export function estimateOpenness(
  landmarks: Point3D[] | null | undefined,
  worldLandmarks?: Point3D[] | null,
  aspectRatio = 4 / 3,
): number | null {
  if (!valid(landmarks)) return null;
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0.1 ? aspectRatio : 4 / 3;
  const points = valid(worldLandmarks)
    ? worldLandmarks
    : landmarks.map((p) => ({ x: p.x, y: p.y / safeAspect, z: p.z }));

  const palmSize = (distance(points[0], points[9]) + distance(points[5], points[17])) / 2;
  if (!Number.isFinite(palmSize) || palmSize < 1e-6) return null;

  const center = { x: 0, y: 0, z: 0 };
  for (const index of [0, 5, 9, 13, 17]) {
    center.x += points[index].x / 5;
    center.y += points[index].y / 5;
    center.z += points[index].z / 5;
  }

  const fingers = ([8, 12, 16, 20] as const).map((index, finger) => {
    const ratio = distance(points[index], center) / palmSize;
    return smoothstep01(
      (ratio - GESTURE_CONFIG.closedDistance) /
        (GESTURE_CONFIG.openDistances[finger] - GESTURE_CONFIG.closedDistance),
    );
  });

  const thumbRatio = distance(points[4], center) / palmSize;
  const thumb = smoothstep01((thumbRatio - 0.45) / 0.7);
  return clamp01((fingers.reduce((sum, v) => sum + v, 0) / 4) * 0.9 + thumb * 0.1);
}

export function createGestureSmoother(initial = 0.86) {
  let value = clamp01(initial);
  let lastTime: number | null = null;
  return {
    update(sample: number | null | undefined, seconds: number) {
      const delta = lastTime === null ? 1 / 15 : Math.max(0, Math.min(seconds - lastTime, 0.25));
      lastTime = seconds;
      if (sample === null || sample === undefined || !Number.isFinite(sample)) return value;
      const target = clamp01(sample);
      if (Math.abs(target - value) < GESTURE_CONFIG.deadband) return value;
      const alpha = 1 - Math.exp(-delta / GESTURE_CONFIG.smoothingSeconds);
      value += (target - value) * alpha;
      return value;
    },
    set(next: number) {
      if (Number.isFinite(next)) value = clamp01(next);
    },
    get value() {
      return value;
    },
  };
}

/**
 * 多维手部运动学状态提取器：
 * 在保持张手/握拳连续开合绝对稳定的前提下，正交解算：
 * 1) 掌心与食指尖镜像屏幕坐标（驱动花粉涡流、18 瓣单瓣微浪与相机微视差）
 * 2) 手掌三维俯仰/侧倾角（驱动中央三轴 Cardan 万向节圣核“灵犀注视”）
 * 3) 👌 正交精准捏合（拇食捏合 + 中/无名指舒展，与握拳严格区分零冲突）
 * 4) 突刺猛扑膨胀率（整掌快速扑向镜头触发含羞护核反射，带入画热身防误触）
 * 5) 横向开掌挥动角速度（注入圣柜旋转角动量）
 */
export function createHandKinematicsAnalyzer(initialOpenness = 0.86) {
  const openSmoother = createGestureSmoother(initialOpenness);
  let trackedFrames = 0;
  let lastSec: number | null = null;
  let prevPalm2DSize = 0;
  let prevPalmNdcX = 0;
  let pinching = false;
  let lockedOpenWhilePinching = initialOpenness;

  let smoothPalmX = 0;
  let smoothPalmY = 0;
  let smoothIndexX = 0;
  let smoothIndexY = 0;
  let smoothPitch = 0;
  let smoothRoll = 0;

  return {
    reset(currentOpenness = openSmoother.value) {
      openSmoother.set(currentOpenness);
      trackedFrames = 0;
      lastSec = null;
      prevPalm2DSize = 0;
      pinching = false;
    },

    update(
      landmarks: Point3D[] | null | undefined,
      worldLandmarks: Point3D[] | null | undefined,
      seconds: number,
      aspectRatio = 4 / 3,
      latencyMs = 0,
    ): HandTelemetry {
      const dt = lastSec === null ? 1 / 15 : clampRange(seconds - lastSec, 0.01, 0.25);
      lastSec = seconds;

      const rawOpen = estimateOpenness(landmarks, worldLandmarks, aspectRatio);
      if (rawOpen === null || !valid(landmarks)) {
        trackedFrames = 0;
        pinching = false;
        return {
          detected: false,
          openness: openSmoother.value,
          palmNdcX: smoothPalmX,
          palmNdcY: smoothPalmY,
          indexNdcX: smoothIndexX,
          indexNdcY: smoothIndexY,
          palmPitch: smoothPitch,
          palmRoll: smoothRoll,
          isPinching: false,
          pinchStrength: 0,
          lungeRate: 0,
          isStartleTriggered: false,
          swipeVelocityX: 0,
          latencyMs,
        };
      }

      trackedFrames++;
      const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0.1 ? aspectRatio : 4 / 3;
      const pts3 = valid(worldLandmarks)
        ? worldLandmarks
        : landmarks.map((p) => ({ x: p.x, y: p.y / safeAspect, z: p.z }));
      const palm3Size = Math.max(
        (distance(pts3[0], pts3[9]) + distance(pts3[5], pts3[17])) / 2,
        1e-5,
      );

      // 1) 镜像屏幕归一化坐标 (-1 左 .. +1 右, -1 下 .. +1 上)
      let cx2 = 0;
      let cy2 = 0;
      for (const idx of [0, 5, 9, 13, 17]) {
        cx2 += landmarks[idx].x / 5;
        cy2 += landmarks[idx].y / 5;
      }
      const rawPalmNdcX = clampRange((0.5 - cx2) * 2, -1, 1);
      const rawPalmNdcY = clampRange((0.5 - cy2) * 2, -1, 1);
      const rawIndexNdcX = clampRange((0.5 - landmarks[8].x) * 2, -1, 1);
      const rawIndexNdcY = clampRange((0.5 - landmarks[8].y) * 2, -1, 1);

      const posAlpha = 1 - Math.exp(-dt / 0.09);
      const vx = trackedFrames > 2 ? (rawPalmNdcX - prevPalmNdcX) / dt : 0;
      prevPalmNdcX = rawPalmNdcX;

      smoothPalmX += (rawPalmNdcX - smoothPalmX) * posAlpha;
      smoothPalmY += (rawPalmNdcY - smoothPalmY) * posAlpha;
      smoothIndexX += (rawIndexNdcX - smoothIndexX) * posAlpha;
      smoothIndexY += (rawIndexNdcY - smoothIndexY) * posAlpha;

      // 2) 手掌法线倾角 -> 驱动万向节凝视
      const upVec = {
        x: landmarks[9].x - landmarks[0].x,
        y: (landmarks[9].y - landmarks[0].y) / safeAspect,
        z: landmarks[9].z - landmarks[0].z,
      };
      const acrossVec = {
        x: landmarks[17].x - landmarks[5].x,
        y: (landmarks[17].y - landmarks[5].y) / safeAspect,
        z: landmarks[17].z - landmarks[5].z,
      };
      const upLen = Math.max(Math.hypot(upVec.x, upVec.y, upVec.z), 1e-4);
      const acLen = Math.max(Math.hypot(acrossVec.x, acrossVec.y, acrossVec.z), 1e-4);
      const targetPitch = clampRange(-smoothPalmY * 0.52 + (upVec.z / upLen) * 0.45, -0.65, 0.65);
      const targetRoll = clampRange(smoothPalmX * 0.58 + (acrossVec.y / acLen) * 0.38, -0.68, 0.68);
      smoothPitch += (targetPitch - smoothPitch) * posAlpha;
      smoothRoll += (targetRoll - smoothRoll) * posAlpha;

      // 3) 👌 正交精准捏合判定（拇食指尖靠近 + 中指与无名指明显伸展 -> 绝不与握拳冲突！）
      const center3 = { x: 0, y: 0, z: 0 };
      for (const idx of [0, 5, 9, 13, 17]) {
        center3.x += pts3[idx].x / 5;
        center3.y += pts3[idx].y / 5;
        center3.z += pts3[idx].z / 5;
      }
      const thumbIndexRatio = distance(pts3[4], pts3[8]) / palm3Size;
      const midExt = smoothstep01(
        (distance(pts3[12], center3) / palm3Size - GESTURE_CONFIG.closedDistance) /
          (GESTURE_CONFIG.openDistances[1] - GESTURE_CONFIG.closedDistance),
      );
      const ringExt = smoothstep01(
        (distance(pts3[16], center3) / palm3Size - GESTURE_CONFIG.closedDistance) /
          (GESTURE_CONFIG.openDistances[2] - GESTURE_CONFIG.closedDistance),
      );
      const supportExt = (midExt + ringExt) * 0.5;

      if (!pinching) {
        if (
          thumbIndexRatio < GESTURE_CONFIG.pinchEnterRatio &&
          supportExt >= GESTURE_CONFIG.pinchSupportMinExt &&
          openSmoother.value > 0.42
        ) {
          pinching = true;
          lockedOpenWhilePinching = Math.max(openSmoother.value, 0.72);
        }
      } else {
        if (
          thumbIndexRatio > GESTURE_CONFIG.pinchExitRatio ||
          supportExt < 0.46
        ) {
          pinching = false;
        }
      }

      const pinchStrength = pinching
        ? clamp01(1 - (thumbIndexRatio - 0.10) / (GESTURE_CONFIG.pinchExitRatio - 0.10))
        : 0;

      // 捏合蓄能期间保持张开度锁定不因食指弯曲而误关花瓣；解除捏合或握拳时立即恢复连续跟踪
      const effectiveRawOpen = pinching ? lockedOpenWhilePinching : rawOpen;
      const smoothedOpen = openSmoother.update(effectiveRawOpen, seconds);

      // 4) 突刺猛扑应激检测（监测二维图像平面手掌表观尺度突然急剧放大）
      const p0 = landmarks[0];
      const p9 = landmarks[9];
      const p5 = landmarks[5];
      const p17 = landmarks[17];
      const palm2DSize =
        (Math.hypot(p0.x - p9.x, (p0.y - p9.y) / safeAspect) +
          Math.hypot(p5.x - p17.x, (p5.y - p17.y) / safeAspect)) *
        0.5;

      let lungeRate = 0;
      if (trackedFrames > 2 && prevPalm2DSize > 0.03) {
        lungeRate = (palm2DSize - prevPalm2DSize) / Math.max(prevPalm2DSize * dt, 1e-3);
      }
      prevPalm2DSize = palm2DSize;

      const isStartleTriggered =
        trackedFrames >= GESTURE_CONFIG.startleWarmupFrames &&
        !pinching &&
        lungeRate > GESTURE_CONFIG.startleLungeThreshold;

      // 5) 横向开掌挥动速度（仅在手掌张开且非捏合时注入角动量）
      const swipeVelocityX =
        trackedFrames >= 4 && !pinching && smoothedOpen > 0.55 && Math.abs(vx) > GESTURE_CONFIG.swipeMinSpeed
          ? clampRange(vx * 0.42, -1.8, 1.8)
          : 0;

      return {
        detected: true,
        openness: smoothedOpen,
        palmNdcX: smoothPalmX,
        palmNdcY: smoothPalmY,
        indexNdcX: smoothIndexX,
        indexNdcY: smoothIndexY,
        palmPitch: smoothPitch,
        palmRoll: smoothRoll,
        isPinching: pinching,
        pinchStrength,
        lungeRate,
        isStartleTriggered,
        swipeVelocityX,
        latencyMs,
      };
    },
  };
}
