import * as THREE from 'three';
import { create } from 'zustand';
import type {
  AssemblyLayout,
  CameraPresetId,
  ControlMode,
  HandTelemetry,
  IntroPhase,
  LifecyclePhase,
  MineralThemeId,
  PetalDirection,
  PetalFlightState,
  PetalTarget,
  ReassembleStyle,
  VoiceListenMode,
  VoicePhase,
} from '../types/blossom';
import type { AppRouteMode, GiftConfigV1, GiftIntroKey } from '../gift/giftConfig';
import { soundEngine } from '../utils/soundEngine';

const introWriteDurationFor = (key: GiftIntroKey): number =>
  key === 'parents_en' ? 2.9 : key === 'for_you' ? 2.35 : 2.25;
import type { AtomicAction } from '../voice/voiceCommands';

export type GiftCardStage =
  | 'closed'
  | 'passphrase'
  | 'transitioning'
  | 'envelope'
  | 'unsealing'
  | 'flapping'
  | 'extracting'
  | 'letter';
export type GiftUnlockSource = 'voice' | 'manual' | 'studio_preview' | 'no_passphrase';
export type GiftClueState = 'hidden' | 'full' | 'seal_only';

export const PETAL_SAFE_BOUNDS = Object.freeze({
  minRadius: 1.25,
  maxRadius: 4.35,
  minY: -0.55,
  maxY: 3.15,
  minPairDist: 0.78,
});

const TIER_ORBIT_SPECS = [
  { radius: 3.05, height: 0.25, azOffset: 0, tilt: 0.72, orbitSpeed: 0.36 },
  { radius: 2.48, height: 1.08, azOffset: Math.PI / 6, tilt: 0.56, orbitSpeed: -0.44 },
  { radius: 1.92, height: 1.88, azOffset: Math.PI / 3, tilt: 0.42, orbitSpeed: 0.52 },
] as const;

const TIER_BLUEPRINT_SPECS = [
  { radius: 3.72, height: 0.08, azOffset: 0, tilt: 0.96 },
  { radius: 3.12, height: 0.96, azOffset: Math.PI / 6, tilt: 0.78 },
  { radius: 2.52, height: 1.82, azOffset: Math.PI / 3, tilt: 0.58 },
] as const;

const _initQuat = new THREE.Quaternion();
const _initEuler = new THREE.Euler();

export function computePetalAstronomicalPose(id: number): {
  pos: [number, number, number];
  quat: [number, number, number, number];
  orbitAngle: number;
  orbitRadius: number;
  orbitHeight: number;
  orbitSpeed: number;
} {
  const tier = Math.floor(id / 6) as 0 | 1 | 2;
  const slot = id % 6;
  const spec = TIER_ORBIT_SPECS[tier];
  const az = spec.azOffset + (slot / 6) * Math.PI * 2;
  const x = Math.sin(az) * spec.radius;
  const y = spec.height;
  const z = Math.cos(az) * spec.radius;
  _initEuler.set(spec.tilt, az, 0, 'YXZ');
  _initQuat.setFromEuler(_initEuler);
  return {
    pos: [x, y, z],
    quat: [_initQuat.x, _initQuat.y, _initQuat.z, _initQuat.w],
    orbitAngle: az,
    orbitRadius: spec.radius,
    orbitHeight: spec.height,
    orbitSpeed: spec.orbitSpeed,
  };
}

export function computePetalBlueprintPose(id: number): {
  pos: [number, number, number];
  quat: [number, number, number, number];
  orbitAngle: number;
  orbitRadius: number;
  orbitHeight: number;
} {
  const tier = Math.floor(id / 6) as 0 | 1 | 2;
  const slot = id % 6;
  const spec = TIER_BLUEPRINT_SPECS[tier];
  const az = spec.azOffset + (slot / 6) * Math.PI * 2;
  const x = Math.sin(az) * spec.radius;
  const y = spec.height;
  const z = Math.cos(az) * spec.radius;
  _initEuler.set(spec.tilt, az, 0, 'YXZ');
  _initQuat.setFromEuler(_initEuler);
  return {
    pos: [x, y, z],
    quat: [_initQuat.x, _initQuat.y, _initQuat.z, _initQuat.w],
    orbitAngle: az,
    orbitRadius: spec.radius,
    orbitHeight: spec.height,
  };
}

export function clampPetalTargetPosition(x: number, y: number, z: number): [number, number, number] {
  const cy = Math.max(PETAL_SAFE_BOUNDS.minY, Math.min(PETAL_SAFE_BOUNDS.maxY, y));
  let r = Math.hypot(x, z);
  let cx = x;
  let cz = z;
  if (r < 1e-4) {
    cx = PETAL_SAFE_BOUNDS.minRadius;
    cz = 0;
    r = PETAL_SAFE_BOUNDS.minRadius;
  }
  if (r < PETAL_SAFE_BOUNDS.minRadius) {
    const k = PETAL_SAFE_BOUNDS.minRadius / r;
    cx *= k;
    cz *= k;
  } else if (r > PETAL_SAFE_BOUNDS.maxRadius) {
    const k = PETAL_SAFE_BOUNDS.maxRadius / r;
    cx *= k;
    cz *= k;
  }
  return [cx, cy, cz];
}

function createInitialPetals(): PetalFlightState[] {
  const arr: PetalFlightState[] = [];
  for (let id = 0; id < 18; id++) {
    const tier = Math.floor(id / 6) as 0 | 1 | 2;
    const slot = id % 6;
    const astro = computePetalAstronomicalPose(id);
    arr.push({
      id,
      tier,
      slot,
      detached: false,
      detachBlend: 0,
      flightMode: 'attached',
      pos: [...astro.pos],
      targetPos: [...astro.pos],
      quat: [...astro.quat],
      targetQuat: [...astro.quat],
      orbitAngle: astro.orbitAngle,
      orbitRadius: astro.orbitRadius,
      orbitHeight: astro.orbitHeight,
      orbitSpeed: astro.orbitSpeed,
      selectGlow: 0,
      reassembleDelaySec: 0,
      latchPlayed: true,
      flipped: false,
    });
  }
  return arr;
}

interface UndoSnapshot {
  uiOpenness: number;
  autoBloom: boolean;
  danceMode: boolean;
  theme: MineralThemeId;
  cutaway: boolean;
  cameraPreset: CameraPresetId;
  assemblyLayout: AssemblyLayout;
  motionSpeedScale: number;
  voiceSpinVel: number;
  followPetalId: number | null;
  autoOrbitCamera: boolean;
  selectedPetal: PetalTarget | null;
  blueprintTarget: number;
  petals: Array<{
    detached: boolean;
    flightMode: PetalFlightState['flightMode'];
    targetPos: [number, number, number];
    targetQuat: [number, number, number, number];
    flipped: boolean;
  }>;
}

/**
 * 高频连续物理遥测（置于模块级可变单例供 useFrame 60–240 FPS 零重渲染直接读写）
 */
export const liveTelemetry = {
  /** 目标开合度 0..1（默认 0.86 盛放态，与粒子塑花表面采样 1:1 严密贴合） */
  targetOpenness: 0.86,
  masterOpenness: 0.86,
  snapOpennessSeq: 0,
  autoPhaseRad: Math.acos(1 - 2 * 0.86),

  /** 四乐章无声虚拟节拍编舞遥测（零 GC 帧级状态） */
  danceTimeSec: 0,
  danceWeight: 0,
  danceBpm: 96,
  danceMovementIndex: 0 as 0 | 1 | 2 | 3,

  motionSpeedScale: 1.0,
  curSpeedScale: 1.0,

  pointerNdcX: 0,
  pointerNdcY: 0,
  pointerActive: false,
  pointerDownOnCore: false,

  /** V3 三幕虚实凝结遥测（手写果冻 Blossom → 粒子塑花 → 扫光凝结实体） */
  writeProgress: 0,
  writeElapsed: 0,
  morphToFlower: 0,
  materialize: 0,
  introTimer: 0,
  jellyResetSeq: 0,
  helloFocus: [99, 99, 0.32] as [number, number, number],
  helloVel: [0, 0] as [number, number],
  helloPointerActive: false,

  /** 当前最正对镜头的可见花瓣编号（0..17），用于语音模糊指代智能默认 */
  frontPetalId: 0,

  /** 阶段 B：全零部件工程爆炸图分离系数（0=精密合拢，1=全总成同轴径向展开） */
  blueprintTarget: 0,
  blueprintBlend: 0,
  /** 序列合体单瓣磁吸锁扣微震动脉冲 */
  cameraImpulse: 0,

  spinImpulseVel: 0,
  voiceSpinTargetVel: 0,
  curVoiceSpinVel: 0,

  petals: createInitialPetals(),
  disassembledCount: 0,

  chargeLevel: 0,
  isChargingInput: false,
  resonanceWave: 0,
  resonanceProgress: 0,

  startleLockTimer: 0,
  startlePeekTimer: 0,
  startleCooldown: 0,

  fps: 60,
  p95FrameMs: 16.7,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,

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

function resolveTargetIds(target: PetalTarget | undefined, selected: PetalTarget | null): number[] {
  const effective = target ?? selected ?? 'all';
  if (effective === 'all') {
    return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  }
  const idx = Math.max(0, Math.min(17, Math.floor(effective)));
  return [idx];
}

function recountDisassembled(): number {
  let count = 0;
  for (let i = 0; i < 18; i++) {
    if (liveTelemetry.petals[i].detached) count++;
  }
  liveTelemetry.disassembledCount = count;
  return count;
}

function captureSnapshot(state: BlossomStoreState): UndoSnapshot {
  return {
    uiOpenness: liveTelemetry.targetOpenness,
    autoBloom: state.autoBloom,
    danceMode: state.danceMode,
    theme: state.theme,
    cutaway: state.cutaway,
    cameraPreset: state.cameraPreset,
    assemblyLayout: state.assemblyLayout,
    motionSpeedScale: state.motionSpeedScale,
    voiceSpinVel: state.voiceSpinVel,
    followPetalId: state.followPetalId,
    autoOrbitCamera: state.autoOrbitCamera,
    selectedPetal: state.selectedPetal,
    blueprintTarget: liveTelemetry.blueprintTarget,
    petals: liveTelemetry.petals.map((p) => ({
      detached: p.detached,
      flightMode: p.flightMode,
      targetPos: [...p.targetPos] as [number, number, number],
      targetQuat: [...p.targetQuat] as [number, number, number, number],
      flipped: p.flipped,
    })),
  };
}

export interface BlossomStoreState {
  /** V3 三幕虚实凝结状态机 */
  introPhase: IntroPhase;
  introMessage: string;

  uiOpenness: number;
  mode: ControlMode;
  autoBloom: boolean;
  danceMode: boolean;
  theme: MineralThemeId;
  cameraPreset: CameraPresetId;
  cutaway: boolean;
  soundEnabled: boolean;
  pureView: boolean;
  reducedMotion: boolean;
  lifecycle: LifecyclePhase;
  fpsDisplay: number;

  /** 阶段 B：工程爆炸图、动力学、单瓣跟拍与环绕展示 */
  motionSpeedScale: number;
  voiceSpinVel: number;
  disassembled: boolean;
  assemblyLayout: AssemblyLayout;
  selectedPetal: PetalTarget | null;
  hoveredPetal: number | null;
  lastInteractedPetal: number | null;
  followPetalId: number | null;
  autoOrbitCamera: boolean;

  /** 阶段 C：语音控制、双监听模式、NLU 延迟与撤销栈 */
  voicePhase: VoicePhase;
  voiceListenMode: VoiceListenMode;
  voiceMessage: string;
  voiceTranscript: string;
  voiceActionBadge: string;
  voiceEchoSeq: number;
  lastNluParseMs: number;
  commandDrawerOpen: boolean;
  undoDepth: number;

  cameraPhase: 'off' | 'permission' | 'loading' | 'searching' | 'tracking' | 'error';
  cameraMessage: string;
  handDetected: boolean;
  handOpennessDisplay: number | null;

  /** 个性化数字赠礼三态与礼卡状态机（主站模式保持纯净默认） */
  appMode: AppRouteMode;
  activeGift: GiftConfigV1 | null;
  giftError: string | null;
  giftIntroKey: GiftIntroKey;
  giftCardStage: GiftCardStage;
  giftClueState: GiftClueState;
  giftEngravingSeq: number;

  introWriteReady: boolean;
  /** V3 开场三幕控制 */
  setIntroWriteReady: (ready: boolean) => void;
  setIntroPhase: (phase: IntroPhase, message?: string) => void;
  awakenMechanicalFlower: () => void;
  skipIntro: () => void;
  enterSandboxFromHello: () => void;
  replayIntro: () => void;

  /** 赠礼路由、工坊预览与礼卡控制 */
  applyRouteState: (
    mode: AppRouteMode,
    gift: GiftConfigV1 | null,
    error: string | null,
    opts?: { skipIntro?: boolean },
  ) => void;
  syncStudioGift: (gift: GiftConfigV1) => void;
  openPassphraseGate: () => boolean;
  unlockGiftCard: (source: GiftUnlockSource) => boolean;
  triggerGiftCard: () => boolean;
  setGiftCardStage: (stage: GiftCardStage) => void;
  closeGiftCard: () => void;
  setGiftClueState: (state: GiftClueState) => void;
  triggerGiftEngraving: () => void;

  setOpennessUnified: (value: number, opts?: { manual?: boolean; fromAuto?: boolean }) => void;
  syncUiOpenness: (value: number) => void;
  setAutoBloom: (enabled: boolean) => void;
  setDanceMode: (enabled: boolean, opts?: { immediate?: boolean }) => void;
  emergencyStop: () => void;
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
  setCameraStatus: (
    patch: Partial<
      Pick<BlossomStoreState, 'cameraPhase' | 'cameraMessage' | 'handDetected' | 'handOpennessDisplay'>
    >,
  ) => void;
  setVoiceStatus: (
    patch: Partial<
      Pick<BlossomStoreState, 'voicePhase' | 'voiceMessage' | 'voiceTranscript' | 'voiceActionBadge'>
    >,
  ) => void;
  setVoiceListenMode: (mode: VoiceListenMode) => void;
  setCommandDrawerOpen: (open: boolean) => void;
  pushVoiceEcho: (transcript: string, badge: string) => void;

  setMotionSpeedScale: (scale: number) => void;
  adjustMotionSpeed: (factor: number) => void;
  setVoiceSpin: (vel: number) => void;
  stopSpin: () => void;
  selectPetal: (target: PetalTarget | null) => void;
  setHoveredPetal: (id: number | null) => void;
  setExplodedBlueprint: () => void;
  disassemblePetals: (target?: PetalTarget) => void;
  reassemblePetals: (target?: PetalTarget, style?: ReassembleStyle) => void;
  flyPetal: (direction: PetalDirection, target?: PetalTarget, step?: number) => void;
  orbitPetal: (target?: PetalTarget) => void;
  hoverPetal: (target?: PetalTarget) => void;
  inspectPetal: (target?: PetalTarget, flip?: boolean) => void;
  followPetal: (target: number | null) => void;
  setAutoOrbitCamera: (enabled: boolean) => void;
  undoLastAction: () => boolean;
  executeAtomicActions: (
    actions: AtomicAction[],
    label: string,
    rawTranscript?: string,
    parseMs?: number,
  ) => void;

  triggerStartleReflex: () => void;
  setChargingInput: (charging: boolean) => void;
  injectSpinImpulse: (omegaDelta: number) => void;
}

const undoStack: UndoSnapshot[] = [];

export const useBlossomStore = create<BlossomStoreState>((set, get) => ({
  introPhase: 'hello',
  introWriteReady: false,
  introMessage: '轻滑拨动粒子，点击唤醒机械花',

  uiOpenness: 0.86,
  mode: 'manual',
  autoBloom: false,
  danceMode: false,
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

  motionSpeedScale: 1.0,
  voiceSpinVel: 0,
  disassembled: false,
  assemblyLayout: 'attached',
  selectedPetal: null,
  hoveredPetal: null,
  lastInteractedPetal: null,
  followPetalId: null,
  autoOrbitCamera: false,

  voicePhase: 'off',
  voiceListenMode: 'continuous',
  voiceMessage: '点击「语音控制」即可说话操控（语义本地解析 <2ms，语音转写需联网）。',
  voiceTranscript: '',
  voiceActionBadge: '',
  voiceEchoSeq: 0,
  lastNluParseMs: 0,
  commandDrawerOpen: false,
  undoDepth: 0,

  cameraPhase: 'off',
  cameraMessage: '仅在本机离线识别手势，随时可用鼠标或滑块操控。',
  handDetected: false,
  handOpennessDisplay: null,

  appMode: 'main',
  activeGift: null,
  giftError: null,
  giftIntroKey: 'blossom',
  giftCardStage: 'closed',
  giftClueState: 'hidden',
  giftEngravingSeq: 0,

  setIntroWriteReady: (introWriteReady) => {
    if (get().introWriteReady === introWriteReady) return;
    set({ introWriteReady });
  },

  setIntroPhase: (introPhase, message) => {
    set((s) => ({
      introPhase,
      introMessage: message ?? s.introMessage,
    }));
  },

  awakenMechanicalFlower: () => {
    const cur = get().introPhase;
    if (cur !== 'hello') return;
    liveTelemetry.writeProgress = 1;
    liveTelemetry.writeElapsed = introWriteDurationFor(get().giftIntroKey);
    liveTelemetry.introTimer = 0;
    liveTelemetry.targetOpenness = 0.86;
    liveTelemetry.masterOpenness = 0.86;
    liveTelemetry.snapOpennessSeq++;
    liveTelemetry.autoPhaseRad = Math.acos(1 - 2 * 0.86);
    soundEngine.playResonanceBurst(0.65);
    if (get().reducedMotion) {
      liveTelemetry.morphToFlower = 1;
      liveTelemetry.materialize = 1;
      set({ introPhase: 'done', introWriteReady: true, uiOpenness: 0.86 });
      return;
    }
    set({
      introPhase: 'morphing',
      introWriteReady: true,
      uiOpenness: 0.86,
      introMessage: '粒子正在塑形…',
    });
  },

  skipIntro: () => {
    liveTelemetry.writeProgress = 1;
    liveTelemetry.writeElapsed = 2.25;
    liveTelemetry.introTimer = 0;
    liveTelemetry.morphToFlower = 1;
    liveTelemetry.materialize = 1;
    liveTelemetry.helloPointerActive = false;
    liveTelemetry.helloFocus = [99, 99, 0.32];
    liveTelemetry.helloVel = [0, 0];
    liveTelemetry.jellyResetSeq++;
    liveTelemetry.targetOpenness = 0.86;
    liveTelemetry.masterOpenness = 0.86;
    liveTelemetry.snapOpennessSeq++;
    liveTelemetry.autoPhaseRad = Math.acos(1 - 2 * 0.86);
    set({
      introPhase: 'done',
      introWriteReady: true,
      uiOpenness: 0.86,
    });
  },

  enterSandboxFromHello: () => {
    const cur = get().introPhase;
    if (cur === 'done') return;
    if (cur === 'hello') {
      get().awakenMechanicalFlower();
      return;
    }
    get().skipIntro();
  },

  replayIntro: () => {
    liveTelemetry.blueprintTarget = 0;
    liveTelemetry.blueprintBlend = 0;
    liveTelemetry.writeProgress = 0;
    liveTelemetry.writeElapsed = 0;
    liveTelemetry.morphToFlower = 0;
    liveTelemetry.materialize = 0;
    liveTelemetry.introTimer = 0;
    liveTelemetry.helloPointerActive = false;
    liveTelemetry.helloFocus = [99, 99, 0.32];
    liveTelemetry.helloVel = [0, 0];
    liveTelemetry.jellyResetSeq++;
    liveTelemetry.voiceSpinTargetVel = 0;
    liveTelemetry.curVoiceSpinVel = 0;
    liveTelemetry.spinImpulseVel = 0;
    liveTelemetry.danceTimeSec = 0;
    liveTelemetry.danceWeight = 0;
    liveTelemetry.danceMovementIndex = 0;
    liveTelemetry.targetOpenness = 0.86;
    liveTelemetry.masterOpenness = 0.86;
    liveTelemetry.snapOpennessSeq++;
    liveTelemetry.autoPhaseRad = Math.acos(1 - 2 * 0.86);
    for (let i = 0; i < 18; i++) {
      const p = liveTelemetry.petals[i];
      p.detached = false;
      p.detachBlend = 0;
      p.flightMode = 'attached';
      p.reassembleDelaySec = 0;
      p.latchPlayed = true;
      p.flipped = false;
    }
    recountDisassembled();
    liveTelemetry.cameraResetSeq++;
    liveTelemetry.cameraRequestSeq++;
    set({
      introPhase: 'hello',
      introWriteReady: false,
      introMessage: '轻滑拨动粒子，点击唤醒机械花',
      uiOpenness: 0.86,
      autoBloom: false,
      danceMode: false,
      mode: 'manual',
      disassembled: false,
      assemblyLayout: 'attached',
      cutaway: false,
      followPetalId: null,
      autoOrbitCamera: false,
      selectedPetal: null,
      hoveredPetal: null,
      cameraPreset: 'crown',
      voiceSpinVel: 0,
      lifecycle: 'dormant',
      commandDrawerOpen: false,
      pureView: false,
    });
  },

  setOpennessUnified: (value, { manual = true, fromAuto = false } = {}) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    const clamped = Math.max(0, Math.min(1, value));
    liveTelemetry.targetOpenness = clamped;

    if (manual) {
      liveTelemetry.startleLockTimer = 0;
      liveTelemetry.startlePeekTimer = 0;
      set({
        uiOpenness: clamped,
        autoBloom: false,
        danceMode: false,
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
    get().setDanceMode(enabled);
  },

  setDanceMode: (enabled, { immediate = false } = {}) => {
    if (enabled) {
      liveTelemetry.startleLockTimer = 0;
      liveTelemetry.startlePeekTimer = 0;
      if (!get().danceMode && liveTelemetry.danceWeight < 0.01) {
        liveTelemetry.danceTimeSec = 0;
      }
      set((s) => ({
        danceMode: true,
        autoBloom: false,
        lifecycle: s.disassembled ? s.lifecycle : 'dancing',
      }));
    } else {
      if (immediate) {
        liveTelemetry.danceWeight = 0;
      }
      // 平滑交接当前开度，退出律动后不回弹跳变
      const curOpen = Math.max(0, Math.min(1, liveTelemetry.masterOpenness));
      liveTelemetry.targetOpenness = curOpen;
      set((s) => ({
        danceMode: false,
        autoBloom: false,
        uiOpenness: curOpen,
        lifecycle: s.lifecycle === 'dancing' ? 'dormant' : s.lifecycle,
      }));
    }
  },

  emergencyStop: () => {
    liveTelemetry.danceWeight = 0;
    liveTelemetry.voiceSpinTargetVel = 0;
    liveTelemetry.curVoiceSpinVel = 0;
    liveTelemetry.spinImpulseVel = 0;
    const curOpen = Math.max(0, Math.min(1, liveTelemetry.masterOpenness));
    liveTelemetry.targetOpenness = curOpen;
    if (liveTelemetry.disassembledCount > 0) {
      get().hoverPetal('all');
    }
    set((s) => ({
      danceMode: false,
      autoBloom: false,
      voiceSpinVel: 0,
      autoOrbitCamera: false,
      uiOpenness: curOpen,
      lifecycle: s.disassembled ? s.lifecycle : 'dormant',
    }));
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
    // 切换微距/部位机位时自动解除单瓣跟拍，避免镜头抢夺控制权
    const needsCutaway =
      cameraPreset === 'gears' ||
      cameraPreset === 'escapement' ||
      cameraPreset === 'screws' ||
      cameraPreset === 'hydraulics' ||
      cameraPreset === 'mechanism';
    set((s) => ({
      cameraPreset,
      followPetalId: null,
      cutaway: needsCutaway ? true : s.cutaway,
    }));
  },

  resetCameraOrbit: () => {
    liveTelemetry.cameraResetSeq++;
    liveTelemetry.cameraRequestSeq++;
    set({ cameraPreset: 'crown', followPetalId: null, autoOrbitCamera: false });
  },

  setCutaway: (cutaway) => {
    set({ cutaway });
    if (cutaway) {
      get().triggerGiftEngraving();
    }
  },
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  setPureView: (pureView) => set({ pureView }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setLifecycle: (lifecycle) => {
    if (get().lifecycle !== lifecycle) set({ lifecycle });
  },
  setFpsDisplay: (fpsDisplay) => set({ fpsDisplay }),
  setCameraStatus: (patch) => set(patch),
  setVoiceStatus: (patch) => set(patch),
  setVoiceListenMode: (voiceListenMode) => set({ voiceListenMode }),
  setCommandDrawerOpen: (commandDrawerOpen) => set({ commandDrawerOpen }),

  pushVoiceEcho: (transcript, badge) => {
    set((s) => ({
      voiceTranscript: transcript,
      voiceActionBadge: badge,
      voiceEchoSeq: s.voiceEchoSeq + 1,
    }));
  },

  setMotionSpeedScale: (scale) => {
    if (!Number.isFinite(scale)) return;
    const clamped = Math.max(0.25, Math.min(3.0, Number(scale.toFixed(2))));
    liveTelemetry.motionSpeedScale = clamped;
    set({ motionSpeedScale: clamped });
  },

  adjustMotionSpeed: (factor) => {
    const next = liveTelemetry.motionSpeedScale * factor;
    get().setMotionSpeedScale(next);
  },

  setVoiceSpin: (vel) => {
    if (!Number.isFinite(vel)) return;
    const clamped = Math.max(-2.2, Math.min(2.2, Number(vel.toFixed(2))));
    liveTelemetry.voiceSpinTargetVel = clamped;
    set({ voiceSpinVel: clamped });
  },

  stopSpin: () => {
    liveTelemetry.voiceSpinTargetVel = 0;
    liveTelemetry.spinImpulseVel *= 0.2;
    set({ voiceSpinVel: 0 });
  },

  selectPetal: (target) => {
    set((s) => ({
      selectedPetal: target,
      lastInteractedPetal: typeof target === 'number' ? target : s.lastInteractedPetal,
    }));
    if (typeof target === 'number') {
      soundEngine.playPetalHarmonic(target, 0.45);
    }
  },

  setHoveredPetal: (hoveredPetal) => {
    if (get().hoveredPetal !== hoveredPetal) {
      set({ hoveredPetal });
    }
  },

  setExplodedBlueprint: () => {
    liveTelemetry.blueprintTarget = 1;
    liveTelemetry.targetOpenness = Math.max(liveTelemetry.targetOpenness, 0.82);

    for (let id = 0; id < 18; id++) {
      const p = liveTelemetry.petals[id];
      const bp = computePetalBlueprintPose(id);
      p.detached = true;
      p.flightMode = 'hovering';
      p.reassembleDelaySec = 0;
      p.latchPlayed = false;
      p.flipped = false;
      p.targetPos[0] = bp.pos[0];
      p.targetPos[1] = bp.pos[1];
      p.targetPos[2] = bp.pos[2];
      p.targetQuat[0] = bp.quat[0];
      p.targetQuat[1] = bp.quat[1];
      p.targetQuat[2] = bp.quat[2];
      p.targetQuat[3] = bp.quat[3];
      p.orbitAngle = bp.orbitAngle;
      p.orbitRadius = bp.orbitRadius;
      p.orbitHeight = bp.orbitHeight;
    }

    recountDisassembled();
    soundEngine.playPneumaticUnlock();
    set({
      disassembled: true,
      assemblyLayout: 'blueprint',
      cutaway: true,
      autoBloom: false,
      danceMode: false,
      uiOpenness: liveTelemetry.targetOpenness,
      lifecycle: 'blueprint',
      selectedPetal: 'all',
    });
  },

  disassemblePetals: (target = 'all') => {
    const ids = target === 'all' ? resolveTargetIds('all', null) : resolveTargetIds(target, null);
    let newlyDetached = false;

    if (target === 'all') {
      liveTelemetry.blueprintTarget = 0;
    }

    for (const id of ids) {
      const p = liveTelemetry.petals[id];
      if (!p.detached) {
        newlyDetached = true;
        const astro = computePetalAstronomicalPose(id);
        p.detached = true;
        p.flightMode = 'floating';
        p.reassembleDelaySec = 0;
        p.latchPlayed = false;
        p.flipped = false;
        p.targetPos[0] = astro.pos[0];
        p.targetPos[1] = astro.pos[1];
        p.targetPos[2] = astro.pos[2];
        p.targetQuat[0] = astro.quat[0];
        p.targetQuat[1] = astro.quat[1];
        p.targetQuat[2] = astro.quat[2];
        p.targetQuat[3] = astro.quat[3];
        p.orbitAngle = astro.orbitAngle;
        p.orbitRadius = astro.orbitRadius;
        p.orbitHeight = astro.orbitHeight;
        p.orbitSpeed = astro.orbitSpeed;
      } else if (p.flightMode === 'attached' || target === 'all') {
        const astro = computePetalAstronomicalPose(id);
        p.flightMode = 'floating';
        p.targetPos[0] = astro.pos[0];
        p.targetPos[1] = astro.pos[1];
        p.targetPos[2] = astro.pos[2];
        p.targetQuat[0] = astro.quat[0];
        p.targetQuat[1] = astro.quat[1];
        p.targetQuat[2] = astro.quat[2];
        p.targetQuat[3] = astro.quat[3];
      }
    }

    const count = recountDisassembled();
    if (newlyDetached) {
      soundEngine.playPneumaticUnlock();
    }
    set((s) => ({
      disassembled: count > 0,
      danceMode: false,
      assemblyLayout:
        target === 'all' ? 'orbital' : s.assemblyLayout === 'blueprint' ? 'blueprint' : 'orbital',
      selectedPetal: target === 'all' ? (s.selectedPetal ?? 'all') : target,
      lastInteractedPetal: typeof target === 'number' ? target : s.lastInteractedPetal,
      lifecycle: count > 0 ? (liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled') : s.lifecycle,
    }));
  },

  reassemblePetals: (target = 'all', style: ReassembleStyle = 'sync') => {
    const ids = target === 'all' ? resolveTargetIds('all', null) : resolveTargetIds(target, get().selectedPetal);
    const wasBlueprint = liveTelemetry.blueprintTarget > 0.5;
    if (target === 'all') {
      liveTelemetry.blueprintTarget = 0;
    }

    let anyReassembled = false;

    if (style === 'sequential' && ids.length > 1) {
      // 马克机甲式序列合体：内层 (12-17) → 中层 (6-11) → 外层 (0-5)，严格 85ms 错峰锁扣
      const orderedIds = [...ids].sort((a, b) => {
        const ta = Math.floor(a / 6);
        const tb = Math.floor(b / 6);
        if (ta !== tb) return tb - ta; // tier 2 -> 1 -> 0
        return (a % 6) - (b % 6);
      });
      const baseLead = wasBlueprint ? 0.22 : 0.02;
      orderedIds.forEach((id, seqIdx) => {
        const p = liveTelemetry.petals[id];
        if (p.detached || p.detachBlend > 0.01) {
          anyReassembled = true;
          p.detached = false;
          p.flightMode = 'attached';
          p.flipped = false;
          p.reassembleDelaySec = baseLead + seqIdx * 0.085;
          p.latchPlayed = false;
        }
      });
      if (anyReassembled || wasBlueprint) {
        // 底层齿轮/丝杠先触发一次清脆归位棘轮提示
        soundEngine.playEscapementTick(0.95, true);
      }
    } else {
      for (const id of ids) {
        const p = liveTelemetry.petals[id];
        if (p.detached || p.detachBlend > 0.01) {
          anyReassembled = true;
          p.detached = false;
          p.flightMode = 'attached';
          p.flipped = false;
          p.reassembleDelaySec = 0;
          p.latchPlayed = true;
        }
      }
      if (anyReassembled || wasBlueprint) {
        soundEngine.playReassembleLatch();
      }
    }

    const count = recountDisassembled();
    set((s) => ({
      disassembled: count > 0,
      assemblyLayout: count === 0 ? 'attached' : s.assemblyLayout,
      selectedPetal: count === 0 ? null : target === s.selectedPetal ? null : s.selectedPetal,
      followPetalId:
        count === 0 || (typeof target === 'number' && s.followPetalId === target) ? null : s.followPetalId,
      lifecycle: count === 0 ? 'dormant' : liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled',
    }));
  },

  flyPetal: (direction, target, step = 0.92) => {
    const curSel = get().selectedPetal;
    const effectiveTarget: PetalTarget = target ?? curSel ?? 0;
    const ids = resolveTargetIds(effectiveTarget, curSel);

    let unlocked = false;
    for (const id of ids) {
      const p = liveTelemetry.petals[id];
      if (!p.detached) {
        unlocked = true;
        const astro = computePetalAstronomicalPose(id);
        p.detached = true;
        p.reassembleDelaySec = 0;
        p.latchPlayed = false;
        p.targetPos[0] = astro.pos[0];
        p.targetPos[1] = astro.pos[1];
        p.targetPos[2] = astro.pos[2];
        p.targetQuat[0] = astro.quat[0];
        p.targetQuat[1] = astro.quat[1];
        p.targetQuat[2] = astro.quat[2];
        p.targetQuat[3] = astro.quat[3];
        p.orbitAngle = astro.orbitAngle;
        p.orbitRadius = astro.orbitRadius;
        p.orbitHeight = astro.orbitHeight;
      }

      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (direction === 'up') dy = step;
      else if (direction === 'down') dy = -step;
      else if (direction === 'left') dx = -step;
      else if (direction === 'right') dx = step;
      else if (direction === 'forward') dz = step;
      else if (direction === 'backward') dz = -step;

      const [nx, ny, nz] = clampPetalTargetPosition(
        p.targetPos[0] + dx,
        p.targetPos[1] + dy,
        p.targetPos[2] + dz,
      );
      p.targetPos[0] = nx;
      p.targetPos[1] = ny;
      p.targetPos[2] = nz;
      p.flightMode = 'flying';
      p.flipped = false;
      p.orbitRadius = Math.hypot(nx, nz);
      p.orbitAngle = Math.atan2(nx, nz);
      p.orbitHeight = ny;

      const tiltPitch = direction === 'up' ? 0.34 : direction === 'down' ? 0.88 : 0.56;
      const rollBank = direction === 'left' ? 0.24 : direction === 'right' ? -0.24 : 0;
      _initEuler.set(tiltPitch, p.orbitAngle, rollBank, 'YXZ');
      _initQuat.setFromEuler(_initEuler);
      p.targetQuat[0] = _initQuat.x;
      p.targetQuat[1] = _initQuat.y;
      p.targetQuat[2] = _initQuat.z;
      p.targetQuat[3] = _initQuat.w;
    }

    const count = recountDisassembled();
    if (unlocked) {
      soundEngine.playPneumaticUnlock();
    } else {
      soundEngine.playPetalFlightGlide(
        ids[0] ?? 0,
        direction === 'up' || direction === 'right' || direction === 'forward',
      );
    }

    set((s) => ({
      disassembled: count > 0,
      assemblyLayout: liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'orbital',
      selectedPetal: effectiveTarget,
      lastInteractedPetal: typeof effectiveTarget === 'number' ? effectiveTarget : s.lastInteractedPetal,
      lifecycle: count > 0 ? (liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled') : 'dormant',
    }));
  },

  orbitPetal: (target) => {
    const curSel = get().selectedPetal;
    const effectiveTarget: PetalTarget = target ?? curSel ?? 'all';
    const ids = resolveTargetIds(effectiveTarget, curSel);

    let unlocked = false;
    for (const id of ids) {
      const p = liveTelemetry.petals[id];
      if (!p.detached) {
        unlocked = true;
        const astro = computePetalAstronomicalPose(id);
        p.detached = true;
        p.reassembleDelaySec = 0;
        p.latchPlayed = false;
        p.targetPos[0] = astro.pos[0];
        p.targetPos[1] = astro.pos[1];
        p.targetPos[2] = astro.pos[2];
        p.targetQuat[0] = astro.quat[0];
        p.targetQuat[1] = astro.quat[1];
        p.targetQuat[2] = astro.quat[2];
        p.targetQuat[3] = astro.quat[3];
        p.orbitAngle = astro.orbitAngle;
        p.orbitRadius = astro.orbitRadius;
        p.orbitHeight = astro.orbitHeight;
        p.orbitSpeed = astro.orbitSpeed;
      }
      p.flightMode = 'orbiting';
      p.flipped = false;
    }

    const count = recountDisassembled();
    if (unlocked) soundEngine.playPneumaticUnlock();
    else soundEngine.playPetalFlightGlide(ids[0] ?? 0, true);

    set((s) => ({
      disassembled: count > 0,
      assemblyLayout: liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'orbital',
      selectedPetal: effectiveTarget,
      lastInteractedPetal: typeof effectiveTarget === 'number' ? effectiveTarget : s.lastInteractedPetal,
      lifecycle: count > 0 ? (liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled') : 'dormant',
    }));
  },

  hoverPetal: (target) => {
    const curSel = get().selectedPetal;
    const effectiveTarget: PetalTarget = target ?? curSel ?? 'all';
    const ids = resolveTargetIds(effectiveTarget, curSel);

    for (const id of ids) {
      const p = liveTelemetry.petals[id];
      if (!p.detached) {
        const astro = computePetalAstronomicalPose(id);
        p.detached = true;
        p.reassembleDelaySec = 0;
        p.latchPlayed = false;
        p.targetPos[0] = astro.pos[0];
        p.targetPos[1] = astro.pos[1];
        p.targetPos[2] = astro.pos[2];
      } else {
        p.targetPos[0] = p.pos[0];
        p.targetPos[1] = p.pos[1];
        p.targetPos[2] = p.pos[2];
      }
      p.flightMode = 'hovering';
    }

    const count = recountDisassembled();
    set((s) => ({
      disassembled: count > 0,
      assemblyLayout: liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'orbital',
      selectedPetal: effectiveTarget,
      lastInteractedPetal: typeof effectiveTarget === 'number' ? effectiveTarget : s.lastInteractedPetal,
      lifecycle: count > 0 ? (liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled') : 'dormant',
    }));
  },

  inspectPetal: (target, flip = false) => {
    const curSel = get().selectedPetal;
    const effectiveTarget: PetalTarget =
      typeof target === 'number'
        ? target
        : typeof curSel === 'number'
          ? curSel
          : get().lastInteractedPetal ?? 0;
    const id = Math.max(0, Math.min(17, Math.floor(effectiveTarget)));
    const p = liveTelemetry.petals[id];
    const wasDetached = p.detached;

    p.detached = true;
    p.reassembleDelaySec = 0;
    p.latchPlayed = false;
    p.flightMode = 'inspecting';
    p.flipped = flip;

    // 飞抵前方清晰检视位（安全包围盒内），并翻转展示内侧微流控叶脉或外侧晶面
    const [nx, ny, nz] = clampPetalTargetPosition(0.18, 1.38, 2.38);
    p.targetPos[0] = nx;
    p.targetPos[1] = ny;
    p.targetPos[2] = nz;
    p.orbitRadius = Math.hypot(nx, nz);
    p.orbitAngle = Math.atan2(nx, nz);
    p.orbitHeight = ny;

    _initEuler.set(flip ? -0.35 : 0.35, flip ? Math.PI : 0, 0, 'YXZ');
    _initQuat.setFromEuler(_initEuler);
    p.targetQuat[0] = _initQuat.x;
    p.targetQuat[1] = _initQuat.y;
    p.targetQuat[2] = _initQuat.z;
    p.targetQuat[3] = _initQuat.w;

    recountDisassembled();
    if (!wasDetached) soundEngine.playPneumaticUnlock();
    else soundEngine.playPetalFlightGlide(id, true);

    set({
      disassembled: true,
      assemblyLayout: liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'orbital',
      selectedPetal: id,
      lastInteractedPetal: id,
      followPetalId: id,
      lifecycle: liveTelemetry.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled',
    });
  },

  followPetal: (target) => {
    if (target === null) {
      set({ followPetalId: null });
      return;
    }
    const id = Math.max(0, Math.min(17, Math.floor(target)));
    set({
      followPetalId: id,
      selectedPetal: id,
      lastInteractedPetal: id,
      autoOrbitCamera: false,
    });
  },

  setAutoOrbitCamera: (autoOrbitCamera) => {
    set((s) => ({
      autoOrbitCamera,
      followPetalId: autoOrbitCamera ? null : s.followPetalId,
    }));
  },

  undoLastAction: () => {
    const snap = undoStack.pop();
    if (!snap) return false;
    liveTelemetry.targetOpenness = snap.uiOpenness;
    liveTelemetry.motionSpeedScale = snap.motionSpeedScale;
    liveTelemetry.voiceSpinTargetVel = snap.voiceSpinVel;
    liveTelemetry.blueprintTarget = snap.blueprintTarget;
    for (let i = 0; i < 18; i++) {
      const p = liveTelemetry.petals[i];
      const sp = snap.petals[i];
      p.detached = sp.detached;
      p.flightMode = sp.flightMode;
      p.targetPos[0] = sp.targetPos[0];
      p.targetPos[1] = sp.targetPos[1];
      p.targetPos[2] = sp.targetPos[2];
      p.targetQuat[0] = sp.targetQuat[0];
      p.targetQuat[1] = sp.targetQuat[1];
      p.targetQuat[2] = sp.targetQuat[2];
      p.targetQuat[3] = sp.targetQuat[3];
      p.flipped = sp.flipped;
      p.reassembleDelaySec = 0;
      p.latchPlayed = true;
    }
    const count = recountDisassembled();
    liveTelemetry.cameraRequestSeq++;
    soundEngine.playEscapementTick(0.65, true);
    set({
      uiOpenness: snap.uiOpenness,
      autoBloom: snap.autoBloom,
      danceMode: snap.danceMode,
      theme: snap.theme,
      cutaway: snap.cutaway,
      cameraPreset: snap.cameraPreset,
      assemblyLayout: snap.assemblyLayout,
      motionSpeedScale: snap.motionSpeedScale,
      voiceSpinVel: snap.voiceSpinVel,
      followPetalId: snap.followPetalId,
      autoOrbitCamera: snap.autoOrbitCamera,
      selectedPetal: snap.selectedPetal,
      disassembled: count > 0,
      lifecycle:
        count === 0 ? (snap.danceMode ? 'dancing' : 'dormant') : snap.blueprintTarget > 0.5 ? 'blueprint' : 'disassembled',
      undoDepth: undoStack.length,
    });
    return true;
  },

  executeAtomicActions: (actions, label, rawTranscript, parseMs = 0) => {
    const s = get();
    const isPureUndo = actions.length === 1 && actions[0].domain === 'system' && actions[0].op === 'undo';
    if (!isPureUndo) {
      undoStack.push(captureSnapshot(s));
      if (undoStack.length > 12) undoStack.shift();
      set({ undoDepth: undoStack.length, lastNluParseMs: parseMs });
    }

    // V3 智能指代解析：优先悬停瓣 -> 选中瓣 -> 上次交互瓣 -> 当前最正对镜头的可见花瓣（确定性选择，清晰反馈）
    let usedFrontFallbackId: number | null = null;
    const resolveDeicticTarget = (
      raw: PetalTarget | 'deictic' | undefined,
    ): { ok: true; value: PetalTarget | undefined } => {
      if (raw !== 'deictic') return { ok: true, value: raw };
      const st = get();
      if (st.hoveredPetal !== null) return { ok: true, value: st.hoveredPetal };
      if (typeof st.selectedPetal === 'number') return { ok: true, value: st.selectedPetal };
      if (st.lastInteractedPetal !== null) return { ok: true, value: st.lastInteractedPetal };
      const frontId = Math.max(0, Math.min(17, Math.floor(liveTelemetry.frontPetalId)));
      usedFrontFallbackId = frontId;
      return { ok: true, value: frontId };
    };

    for (const act of actions) {
      switch (act.domain) {
        case 'system': {
          if (act.op === 'undo') {
            const ok = get().undoLastAction();
            get().pushVoiceEcho(rawTranscript ?? label, ok ? '已撤销上一步' : '没有可撤销的操作');
            return;
          }
          if (act.op === 'replay_intro') {
            get().replayIntro();
            break;
          }
          if (act.op === 'enter_sandbox') {
            get().enterSandboxFromHello();
            break;
          }
          if (act.op === 'open_gift_card') {
            get().unlockGiftCard('voice');
            break;
          }
          break;
        }
        case 'aperture': {
          if (act.op === 'set') get().setOpennessUnified(act.value, { manual: true });
          else if (act.op === 'delta') {
            get().setOpennessUnified(liveTelemetry.targetOpenness + act.delta, { manual: true });
          } else if (act.op === 'dance' || act.op === 'auto') get().setDanceMode(act.enabled);
          break;
        }
        case 'kinetics': {
          if (act.op === 'spin') get().setVoiceSpin(act.vel);
          else if (act.op === 'stop_spin') get().stopSpin();
          else if (act.op === 'speed_factor') get().adjustMotionSpeed(act.factor);
          else if (act.op === 'speed_set') get().setMotionSpeedScale(act.scale);
          else if (act.op === 'freeze') {
            get().emergencyStop();
          }
          break;
        }
        case 'assembly': {
          if (act.op === 'blueprint') {
            get().setExplodedBlueprint();
          } else if (act.op === 'disassemble') {
            const resolved = resolveDeicticTarget(act.target);
            get().disassemblePetals(resolved.value ?? 'all');
          } else if (act.op === 'reassemble') {
            const resolved = resolveDeicticTarget(act.target);
            get().reassemblePetals(resolved.value ?? 'all', act.style);
          }
          break;
        }
        case 'petal': {
          const resolved = resolveDeicticTarget(act.target);
          if (act.op === 'select') {
            get().selectPetal(resolved.value ?? null);
          } else if (act.op === 'fly') {
            get().flyPetal(act.direction, resolved.value, act.step);
          } else if (act.op === 'orbit') {
            get().orbitPetal(resolved.value);
          } else if (act.op === 'hover') {
            get().hoverPetal(resolved.value);
          } else if (act.op === 'inspect') {
            get().inspectPetal(resolved.value, act.flip);
          }
          break;
        }
        case 'optics': {
          if (act.op === 'theme') {
            get().setTheme(act.theme);
          } else if (act.op === 'theme_next') {
            const order: MineralThemeId[] = ['ocean', 'rose', 'amber'];
            const nextIdx = (order.indexOf(get().theme) + 1) % order.length;
            get().setTheme(order[nextIdx]);
          } else if (act.op === 'cutaway') {
            get().setCutaway(act.enabled);
          } else if (act.op === 'sound') {
            get().setSoundEnabled(act.enabled);
            soundEngine.setEnabled(act.enabled);
          } else if (act.op === 'pure_view') {
            get().setPureView(act.enabled);
          }
          break;
        }
        case 'camera': {
          if (act.op === 'preset') {
            get().setCameraPreset(act.preset);
          } else if (act.op === 'follow_petal') {
            if (act.target === null) {
              get().followPetal(null);
            } else {
              const resolved = resolveDeicticTarget(act.target);
              if (typeof resolved.value === 'number') {
                get().followPetal(resolved.value);
              }
            }
          } else if (act.op === 'orbit_mode') {
            get().setAutoOrbitCamera(act.enabled);
          } else if (act.op === 'reset') {
            get().resetCameraOrbit();
          }
          break;
        }
      }
    }

    const badge =
      usedFrontFallbackId !== null
        ? label.replace('当前花瓣', `${usedFrontFallbackId + 1}号花瓣`)
        : label;
    get().pushVoiceEcho(rawTranscript ?? label, badge);
  },

  triggerStartleReflex: () => {
    if (liveTelemetry.startleCooldown > 0) return;
    liveTelemetry.startleLockTimer = 0.85;
    liveTelemetry.startlePeekTimer = 1.6;
    liveTelemetry.startleCooldown = 2.8;
    liveTelemetry.chargeLevel = 0;
    liveTelemetry.isChargingInput = false;
    soundEngine.playStartleLatch();
    set({ lifecycle: 'startled' });
  },

  setChargingInput: (charging) => {
    liveTelemetry.isChargingInput = charging;
    if (charging) {
      set({ lifecycle: 'charging' });
    }
  },

  injectSpinImpulse: (omegaDelta) => {
    if (!Number.isFinite(omegaDelta)) return;
    liveTelemetry.spinImpulseVel = Math.max(-2.6, Math.min(2.6, liveTelemetry.spinImpulseVel + omegaDelta));
  },

  applyRouteState: (mode, gift, error, opts) => {
    undoStack.length = 0;
    liveTelemetry.blueprintTarget = 0;
    liveTelemetry.voiceSpinTargetVel = 0;
    liveTelemetry.curVoiceSpinVel = 0;
    liveTelemetry.spinImpulseVel = 0;
    liveTelemetry.motionSpeedScale = 1.0;
    liveTelemetry.curSpeedScale = 1.0;
    liveTelemetry.targetOpenness = 0.86;
    liveTelemetry.masterOpenness = 0.86;
    liveTelemetry.snapOpennessSeq++;
    liveTelemetry.danceTimeSec = 0;
    liveTelemetry.danceWeight = 0;
    liveTelemetry.danceMovementIndex = 0;
    liveTelemetry.cameraRequestSeq++;
    for (let i = 0; i < 18; i++) {
      const p = liveTelemetry.petals[i];
      p.detached = false;
      p.detachBlend = 0;
      p.flightMode = 'attached';
      p.flipped = false;
      p.reassembleDelaySec = 0;
      p.latchPlayed = true;
    }
    liveTelemetry.disassembledCount = 0;

    const nextTheme: MineralThemeId = gift ? gift.theme : 'ocean';
    const nextIntroKey: GiftIntroKey = gift ? gift.introKey : 'blossom';
    const skipToDone = Boolean(opts?.skipIntro || error);
    if (skipToDone) {
      liveTelemetry.writeProgress = 1;
      liveTelemetry.writeElapsed = introWriteDurationFor(nextIntroKey);
      liveTelemetry.morphToFlower = 1;
      liveTelemetry.materialize = 1;
      liveTelemetry.introTimer = 0;
    } else {
      liveTelemetry.writeProgress = 0;
      liveTelemetry.writeElapsed = 0;
      liveTelemetry.morphToFlower = 0;
      liveTelemetry.materialize = 0;
      liveTelemetry.introTimer = 0;
      liveTelemetry.jellyResetSeq++;
    }

    set({
      appMode: mode,
      activeGift: gift,
      giftError: error,
      giftIntroKey: nextIntroKey,
      giftCardStage: 'closed',
      giftClueState: 'hidden',
      theme: nextTheme,
      introPhase: skipToDone ? 'done' : 'hello',
      introWriteReady: skipToDone,
      introMessage: '轻滑拨动粒子，点击唤醒机械花',
      uiOpenness: 0.86,
      autoBloom: false,
      danceMode: false,
      mode: 'manual',
      cameraPreset: 'crown',
      cutaway: false,
      pureView: false,
      commandDrawerOpen: false,
      disassembled: false,
      assemblyLayout: 'attached',
      selectedPetal: null,
      followPetalId: null,
      autoOrbitCamera: false,
      voiceSpinVel: 0,
      motionSpeedScale: 1.0,
      lifecycle: 'dormant',
      undoDepth: 0,
    });
  },

  syncStudioGift: (gift) => {
    set((s) => ({
      activeGift: gift,
      giftIntroKey: gift.introKey,
      theme: gift.theme,
      giftError: null,
      giftClueState: s.introPhase === 'done' && s.giftCardStage === 'closed' ? 'full' : s.giftClueState,
    }));
  },

  openPassphraseGate: () => {
    const st = get();
    if (!st.activeGift || st.giftCardStage !== 'closed') return false;
    if (!st.activeGift.passphrase.trim()) {
      return get().unlockGiftCard('no_passphrase');
    }
    set({
      giftCardStage: 'passphrase',
      commandDrawerOpen: false,
      pureView: false,
    });
    return true;
  },

  unlockGiftCard: (source) => {
    const st = get();
    if (!st.activeGift) return false;
    if (st.giftCardStage !== 'closed' && st.giftCardStage !== 'passphrase') return false;
    const requiresPassphrase = st.activeGift.passphrase.trim().length > 0;
    if (requiresPassphrase && st.appMode !== 'studio' && source !== 'voice' && source !== 'manual') {
      return false;
    }
    // 机械花先泛起一圈温暖黄金叶脉谐振微光再柔焦退景
    liveTelemetry.resonanceWave = Math.max(liveTelemetry.resonanceWave, 1.0);
    liveTelemetry.resonanceProgress = 0;
    soundEngine.playResonanceBurst(0.72);
    set({
      giftCardStage: st.reducedMotion ? 'envelope' : 'transitioning',
      commandDrawerOpen: false,
      pureView: false,
    });
    return true;
  },

  triggerGiftCard: () => {
    const st = get();
    if (!st.activeGift) return false;
    if (st.appMode === 'studio') {
      return get().unlockGiftCard('studio_preview');
    }
    if (!st.activeGift.passphrase.trim()) {
      return get().unlockGiftCard('no_passphrase');
    }
    return get().openPassphraseGate();
  },

  setGiftCardStage: (giftCardStage) => {
    set({ giftCardStage });
  },

  closeGiftCard: () => {
    set((s) => ({
      giftCardStage: 'closed',
      giftClueState: s.activeGift ? 'seal_only' : 'hidden',
    }));
  },

  setGiftClueState: (giftClueState) => {
    if (get().giftClueState === giftClueState) return;
    set({ giftClueState });
  },

  triggerGiftEngraving: () => {
    const st = get();
    if (!st.activeGift || !st.activeGift.engraving || st.giftCardStage !== 'closed') return;
    set((s) => ({ giftEngravingSeq: s.giftEngravingSeq + 1 }));
  },
}));
