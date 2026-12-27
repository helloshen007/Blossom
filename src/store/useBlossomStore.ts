import { create } from 'zustand';
import type {
  CameraPresetId,
  ControlMode,
  HandTelemetry,
  LifecyclePhase,
  MineralThemeId,
} from '../types/blossom';

/**
 * 高频连续物理遥测（置于模块级可变单例供 useFrame 60FPS 零重渲染直接读写，彻底杜绝 React 每帧 setState 开销）
 */
export const liveTelemetry = {
  /** 目标开合度 0..1 */
  targetOpenness: 0.86,
  /** 实际主开合度 0..1（经运动学阻尼后） */
  masterOpenness: 0.86,
  snapOpennessSeq: 0,
  /** 自动呼吸起始相位与时间戳 */
  autoStartSec: 0,
  autoPhaseRad: Math.acos(1 - 2 * 0.86),

  /** 指针/手指在屏幕归一化坐标 (-1..+1) 及是否活跃 */
  pointerNdcX: 0,
  pointerNdcY: 0,
  pointerActive: false,
  pointerDownOnCore: false,

  /** 圣柜自转附加角速度（由挥手或拨动注入，指数阻尼衰减） */
  spinImpulseVel: 0,

  /** 发条/圣核捏合蓄能量 0..1 */
  chargeLevel: 0,
  isChargingInput: false,
  /** 释放后的黄金叶脉谐振波强度 0..1 与传播进度 0..1 */
  resonanceWave: 0,
  resonanceProgress: 0,

  /** 含羞应激护核状态计时（>0 表示锁死倒计时，随后进入试探重绽） */
  startleLockTimer: 0,
  startlePeekTimer: 0,
  startleCooldown: 0,

  /** 实时帧率与渲染统计 */
  fps: 60,
  p95FrameMs: 16.7,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,

  /** 摄像头实时多维手势遥测 */
  hand: {
    detected: false,
    openness: 0.86,
    palmNdcX: 0,
    palmNdcY: 0,
    indexNdcX: 0,
    indexNdcY: 0,
    palmPitch: 0,
    palmRoll: 0,
    isPinching: false,
    pinchStrength: 0,
    lungeRate: 0,
    isStartleTriggered: false,
    swipeVelocityX: 0,
    latencyMs: 0,
  } as HandTelemetry,

  /** 相机目标方位请求序列号（点击机位按钮时递增触发阻尼巡航） */
  cameraRequestSeq: 0,
  cameraResetSeq: 0,
  customCameraPose: null as {
    azimuth: number;
    polar: number;
    distance: number;
    targetY: number;
    immediate?: boolean;
  } | null,
  customCameraSeq: 0,
};

export interface BlossomStoreState {
  /** UI 显示的开合度（节流同步，供滑块与读数显示） */
  uiOpenness: number;
  mode: ControlMode;
  autoBloom: boolean;
  theme: MineralThemeId;
  cameraPreset: CameraPresetId;
  cutaway: boolean;
  soundEnabled: boolean;
  pureView: boolean;
  reducedMotion: boolean;
  lifecycle: LifecyclePhase;
  fpsDisplay: number;

  cameraPhase: 'off' | 'permission' | 'loading' | 'searching' | 'tracking' | 'error';
  cameraMessage: string;
  handDetected: boolean;
  handOpennessDisplay: number | null;

  setOpennessUnified: (value: number, opts?: { manual?: boolean; fromAuto?: boolean }) => void;
  syncUiOpenness: (value: number) => void;
  setAutoBloom: (enabled: boolean) => void;
  setMode: (mode: ControlMode) => void;
  setTheme: (theme: MineralThemeId) => void;
  setCameraPreset: (preset: CameraPresetId) => void;
  resetCameraOrbit: () => void;
  setCutaway: (cutaway: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setPureView: (pure: boolean) => void;
  setReducedMotion: (reduced: boolean) => void;
  setLifecycle: (phase: LifecyclePhase) => void;
  setFpsDisplay: (fps: number) => void;
  setCameraStatus: (patch: Partial<Pick<BlossomStoreState, 'cameraPhase' | 'cameraMessage' | 'handDetected' | 'handOpennessDisplay'>>) => void;
  triggerStartleReflex: () => void;
  setChargingInput: (charging: boolean) => void;
  injectSpinImpulse: (omegaDelta: number) => void;
}

export const useBlossomStore = create<BlossomStoreState>((set, get) => ({
  uiOpenness: 0.86,
  mode: 'manual',
  autoBloom: false,
  theme: 'ocean',
  cameraPreset: 'crown',
  cutaway: false,
  soundEnabled: false,
  pureView: false,
  reducedMotion:
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
      : false,
  lifecycle: 'dormant',
  fpsDisplay: 60,

  cameraPhase: 'off',
  cameraMessage: '点击开启后才请求权限；仅在本机离线识别，也可随时使用滑块与鼠标交互。',
  handDetected: false,
  handOpennessDisplay: null,

  setOpennessUnified: (value, { manual = true, fromAuto = false } = {}) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    const clamped = Math.max(0, Math.min(1, value));
    liveTelemetry.targetOpenness = clamped;

    if (manual) {
      // 用户主动拖动滑块或调用公开接口：退出自动模式，并解除应激锁死以便立即响应用户意图
      liveTelemetry.startleLockTimer = 0;
      liveTelemetry.startlePeekTimer = 0;
      set({
        uiOpenness: clamped,
        autoBloom: false,
        mode: 'manual',
      });
    } else if (fromAuto) {
      set({ uiOpenness: clamped });
    } else {
      set({ uiOpenness: clamped });
    }
  },

  syncUiOpenness: (value) => {
    if (Math.abs(get().uiOpenness - value) >= 0.004) {
      set({ uiOpenness: value });
    }
  },

  setAutoBloom: (enabled) => {
    const cur = liveTelemetry.targetOpenness;
    liveTelemetry.autoPhaseRad = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * cur)));
    liveTelemetry.autoStartSec = performance.now() / 1000;
    liveTelemetry.startleLockTimer = 0;
    set({
      autoBloom: enabled,
      mode: enabled ? 'auto' : 'manual',
    });
  },

  setMode: (mode) => {
    set((s) => ({
      mode,
      autoBloom: mode === 'manual' ? s.autoBloom : mode === 'auto',
    }));
  },

  setTheme: (theme) => set({ theme }),

  setCameraPreset: (cameraPreset) => {
    liveTelemetry.cameraRequestSeq++;
    set({ cameraPreset });
  },

  resetCameraOrbit: () => {
    liveTelemetry.cameraResetSeq++;
    liveTelemetry.cameraRequestSeq++;
    set({ cameraPreset: 'crown' });
  },

  setCutaway: (cutaway) => set({ cutaway }),
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  setPureView: (pureView) => set({ pureView }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setLifecycle: (lifecycle) => {
    if (get().lifecycle !== lifecycle) set({ lifecycle });
  },
  setFpsDisplay: (fpsDisplay) => set({ fpsDisplay }),
  setCameraStatus: (patch) => set(patch),

  triggerStartleReflex: () => {
    if (liveTelemetry.startleCooldown > 0) return;
    if (liveTelemetry.masterOpenness < 0.25) return;
    liveTelemetry.startleLockTimer = 1.35;
    liveTelemetry.startlePeekTimer = 1.15;
    liveTelemetry.startleCooldown = 3.8;
    liveTelemetry.isChargingInput = false;
    liveTelemetry.chargeLevel = 0;
    set({ lifecycle: 'startled' });
  },

  setChargingInput: (charging) => {
    if (charging && liveTelemetry.startleLockTimer <= 0 && liveTelemetry.masterOpenness > 0.32) {
      liveTelemetry.isChargingInput = true;
    } else if (!charging && liveTelemetry.isChargingInput) {
      liveTelemetry.isChargingInput = false;
      if (liveTelemetry.chargeLevel >= 0.18) {
        liveTelemetry.resonanceWave = Math.min(1.0, 0.45 + liveTelemetry.chargeLevel * 0.75);
        liveTelemetry.resonanceProgress = 0.0;
        set({ lifecycle: 'resonance' });
      }
      liveTelemetry.chargeLevel = 0;
    }
  },

  injectSpinImpulse: (omegaDelta) => {
    if (!Number.isFinite(omegaDelta)) return;
    liveTelemetry.spinImpulseVel = Math.max(-2.4, Math.min(2.4, liveTelemetry.spinImpulseVel + omegaDelta));
  },
}));
