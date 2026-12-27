/**
 * Blossom 四乐章精密机械编舞引擎（纯数学 · 零 GC · 96 BPM 无声虚拟节拍时钟）
 *
 * 周期结构：96 BPM（1 拍 = 0.625s，1 四拍小节 = 2.5s）
 * 总循环：13 小节 = 52 拍 = 32.5 秒（3 + 3 + 3 + 4 小节四乐章，首尾 C1 连续无缝衔接）
 *
 * 1. 潮汐舒展（Tidal Swell, 3 小节 / 0.0s–7.5s）：外→中→内递进舒展，底座缓慢仪式旋转
 * 2. 螺旋涟漪（Spiral Ripple, 3 小节 / 7.5s–15.0s）：在实测液压行程自由度内（±0.042 rad）实现连续方位角波浪
 * 3. 弹性重拍（Kinetic Pulse, 3 小节 / 15.0s–22.5s）：微收蓄力 → 重拍舒展 → 欠阻尼回弹，金脉/晶核/星尘同步脉动
 * 4. 星轨悬停（Celestial Poise, 4 小节 / 22.5s–32.5s）：高位舒展、克制微幅呼吸与三轴 Cardan 万向节星轨摆动
 *
 * 架构解耦：
 * - 显式分离「节拍/乐句时钟 (DanceBeatClock)」与「预留音频特征 (DanceAudioFeatures)」
 * - 当前阶段仅使用无声虚拟节拍时钟，后期接入真实音乐分析器时无需重写编舞核心或着色器
 */

export const DANCE_DEFAULT_BPM = 96;
export const DANCE_BEATS_PER_BAR = 4;
export const DANCE_MOVEMENT_BARS = [3, 3, 3, 4] as const;
export const DANCE_TOTAL_BARS = 13; // 3 + 3 + 3 + 4
export const DANCE_TOTAL_BEATS = DANCE_TOTAL_BARS * DANCE_BEATS_PER_BAR; // 52 beats
export const DANCE_CYCLE_SECONDS = (DANCE_TOTAL_BEATS * 60) / DANCE_DEFAULT_BPM; // 32.5s

/** 经运动学数值验证的两段式液压推拉杆安全偏置红线（rad，全行程保证 >80mm 套筒重合、零脱缸零触底） */
export const DANCE_MAX_HYDRAULIC_OFFSET_RAD = 0.042;
/** 经三轴 Cardan 万向节净空验证的最大俯仰/滚转摆角（rad，低于物理轴承限幅 ±0.46 rad） */
export const DANCE_MAX_GIMBAL_RAD = 0.36;
/** 拆解/跟拍安全态下的最大允许振幅倍率（<=25%） */
export const DANCE_SAFE_MICRO_SCALE = 0.25;
/** 律动自然停止平滑阻尼时长（秒） */
export const DANCE_SMOOTH_EXIT_SEC = 0.6;

export type DanceMovementId = 'tidal' | 'spiral' | 'pulse' | 'celestial';

export interface DanceMovementMeta {
  index: 0 | 1 | 2 | 3;
  id: DanceMovementId;
  name: string;
  bars: number;
  startBar: number;
  endBar: number;
  startBeat: number;
  endBeat: number;
}

export const DANCE_MOVEMENTS: readonly DanceMovementMeta[] = [
  { index: 0, id: 'tidal', name: '潮汐舒展', bars: 3, startBar: 0, endBar: 3, startBeat: 0, endBeat: 12 },
  { index: 1, id: 'spiral', name: '螺旋涟漪', bars: 3, startBar: 3, endBar: 6, startBeat: 12, endBeat: 24 },
  { index: 2, id: 'pulse', name: '弹性重拍', bars: 3, startBar: 6, endBar: 9, startBeat: 24, endBeat: 36 },
  { index: 3, id: 'celestial', name: '星轨悬停', bars: 4, startBar: 9, endBar: 13, startBeat: 36, endBeat: 52 },
] as const;

/** 预留给未来音乐驱动的瞬态音频特征（当前阶段不接入音频，全字段可选） */
export interface DanceAudioFeatures {
  rms?: number;
  bass?: number;
  mid?: number;
  treble?: number;
  onset?: number;
  beatConfidence?: number;
}

/** 编舞引擎统一输入契约：节拍时钟与音频特征严格分离 */
export interface DanceDriverInput {
  /** 节拍速度（默认 96 BPM） */
  bpm: number;
  /** 累计虚拟乐句时间（秒，已乘以 motionSpeedScale） */
  beatTimeSec: number;
  /** 可选覆盖：当前拍内相位 [0, 1) */
  beatPhase?: number;
  /** 可选覆盖：当前乐句编号 */
  phraseIndex?: number;
  /** 动作安全缩放系数：1.0 = 完整合体编舞；0.25 = 拆解/特写安全微律动 */
  amplitudeScale: number;
  /** 预留音频特征接口（当前无声阶段留空） */
  audioFeatures?: DanceAudioFeatures | null;
}

/** 编舞引擎单帧输出信号（预先分配并复用，零堆内存分配） */
export interface DanceFrameSignal {
  /** 当前所处乐章编号 (0..3) */
  movementIndex: 0 | 1 | 2 | 3;
  /** 当前乐章 ID */
  movementId: DanceMovementId;
  /** 当前乐章内归一化进度 [0, 1) */
  movementProgress: number;
  /** 当前循环内连续拍数 [0, 52) */
  cycleBeat: number;
  /** 当前小节编号 [0, 12] */
  barIndex: number;
  /** 当前拍内相位 [0, 1) */
  beatPhase: number;
  /** 目标主花冠开合度 [0, 1] */
  masterOpenness: number;
  /** 18 枚花瓣的液压推杆安全倾角偏置（rad，严格限制在 ±0.042 rad 内，长度恒为 18） */
  petalTiltOffsets: Float32Array;
  /** 圣柜底座目标附加角速度（rad/s） */
  baseYawRate: number;
  /** 三轴 Cardan 万向节外环俯仰偏置（rad） */
  gimbalPitch: number;
  /** 三轴 Cardan 万向节内环滚转偏置（rad） */
  gimbalRoll: number;
  /** 晶核自旋附加倍率 */
  seedSpinBoost: number;
  /** 金脉谐振光浪强度 [0, 1]（同步驱动金脉、晶核与外围星尘） */
  resonanceWave: number;
  /** 金脉谐振光浪推进位置 [0, 1.35] */
  resonanceProgress: number;
  /** 晶核脉动能量 [0, 1] */
  corePulse: number;
  /** 外围星尘脉动能量 [0, 1] */
  stardustPulse: number;
}

const TAU = Math.PI * 2;
const BASE_POISE_OPENNESS = 0.64;
const BASE_POISE_YAW_RATE = 0.14;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** C2 连续五次 Hermite 平滑函数（端点一阶、二阶导数均为 0） */
function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** 乐章内部平滑窗口：首尾各留 fadeBeats 拍完成 C2 渐入渐出，保证接缝及 32.5s→0s 零跳变 */
function movementEnvelope(localBeat: number, durationBeats: number, fadeInBeats = 1.6, fadeOutBeats = 1.6): number {
  const envIn = smootherstep(0, fadeInBeats, localBeat);
  const envOut = 1 - smootherstep(durationBeats - fadeOutBeats, durationBeats, localBeat);
  return envIn * envOut;
}

/** 预先分配一帧可复用的 DanceFrameSignal（零 GC） */
export function createDanceFrameSignal(): DanceFrameSignal {
  return {
    movementIndex: 0,
    movementId: 'tidal',
    movementProgress: 0,
    cycleBeat: 0,
    barIndex: 0,
    beatPhase: 0,
    masterOpenness: BASE_POISE_OPENNESS,
    petalTiltOffsets: new Float32Array(18),
    baseYawRate: BASE_POISE_YAW_RATE,
    gimbalPitch: 0,
    gimbalRoll: 0,
    seedSpinBoost: 0,
    resonanceWave: 0,
    resonanceProgress: 0,
    corePulse: 0,
    stardustPulse: 0,
  };
}

/**
 * 计算单帧四乐章机械编舞信号（原地写入 out，零内存分配）
 */
export function evaluateDanceChoreography(
  input: DanceDriverInput,
  out: DanceFrameSignal,
): DanceFrameSignal {
  const bpm = input.bpm > 10 ? input.bpm : DANCE_DEFAULT_BPM;
  const amp = clamp(input.amplitudeScale, 0, 1);
  const rawBeats = (Math.max(0, input.beatTimeSec) * bpm) / 60;
  const cycleBeat = ((rawBeats % DANCE_TOTAL_BEATS) + DANCE_TOTAL_BEATS) % DANCE_TOTAL_BEATS;
  const barIndex = Math.floor(cycleBeat / DANCE_BEATS_PER_BAR);
  const beatPhase = input.beatPhase ?? (cycleBeat - Math.floor(cycleBeat));

  // 判定当前所处乐章（3 + 3 + 3 + 4 小节）
  let mvIdx: 0 | 1 | 2 | 3 = 3;
  if (cycleBeat < 12) mvIdx = 0;
  else if (cycleBeat < 24) mvIdx = 1;
  else if (cycleBeat < 36) mvIdx = 2;
  const meta = DANCE_MOVEMENTS[mvIdx];
  const localBeat = cycleBeat - meta.startBeat;
  const mvDuration = meta.endBeat - meta.startBeat;
  const mvProg = clamp(localBeat / mvDuration, 0, 1);

  out.movementIndex = mvIdx;
  out.movementId = meta.id;
  out.movementProgress = mvProg;
  out.cycleBeat = cycleBeat;
  out.barIndex = barIndex;
  out.beatPhase = beatPhase;

  // 默认回落至平滑中性衔接态，确保所有四乐章边界与 32.5s→0.0s 严格 C1/C2 连续
  let openDelta = 0;
  let yawDelta = 0;
  let gimbalPitch = 0;
  let gimbalRoll = 0;
  let seedSpinBoost = 0;
  let resonanceWave = 0;
  let resonanceProgress = 0;
  let corePulse = 0;
  let stardustPulse = 0;

  const offsets = out.petalTiltOffsets;
  for (let i = 0; i < 18; i++) offsets[i] = 0;

  if (mvIdx === 0) {
    /* ========================================================================
     * 第一乐章：潮汐舒展（Tidal Swell · 3 小节 / 12 拍）
     * 外→中→内三层递进舒展，配合缓慢仪式旋转，展现优雅的机械层次感
     * ======================================================================== */
    const env = movementEnvelope(localBeat, mvDuration, 1.8, 1.8);
    // 12 拍内完成 2 次完整潮汐起伏（每 6 拍一次深呼吸潮汐）
    const swellPhase = (localBeat / 6) * TAU;
    const swell = 0.5 - 0.5 * Math.cos(swellPhase); // 0 -> 1 -> 0
    const secondary = Math.sin((localBeat / 12) * TAU) * 0.04;
    openDelta = env * ((swell * 0.44 - 0.16) + secondary); // 覆盖约 [0.48, 0.92]

    // 外(0) → 中(1) → 内(2) 逐层递进相位差 + 微弱花冠顺时针呼吸
    for (let tier = 0; tier < 3; tier++) {
      const tierLag = tier * 0.62;
      const tierWave = Math.sin(((localBeat - tierLag) / 6) * TAU);
      for (let slot = 0; slot < 6; slot++) {
        const slotSubtle = Math.sin(swellPhase - slot * (TAU / 6) * 0.25) * 0.008;
        const raw = env * (tierWave * (0.026 - tier * 0.004) + slotSubtle);
        offsets[tier * 6 + slot] = raw;
      }
    }

    yawDelta = env * (0.04 + 0.05 * swell);
    gimbalPitch = env * 0.16 * Math.sin(swellPhase - 0.5);
    gimbalRoll = env * 0.12 * Math.sin((localBeat / 12) * TAU);
    seedSpinBoost = env * (0.15 + 0.22 * swell);
    resonanceWave = env * (0.08 + 0.14 * swell);
    resonanceProgress = (localBeat / 6) % 1;
    corePulse = env * (0.18 + 0.28 * swell);
    stardustPulse = env * (0.14 + 0.22 * swell);
  } else if (mvIdx === 1) {
    /* ========================================================================
     * 第二乐章：螺旋涟漪（Spiral Ripple · 3 小节 / 12 拍）
     * 在两段式液压杆实测行程安全范围内（±0.042 rad）实现连续方位角行波，
     * 打破同层 6 瓣死板同步，呈现精密机械莲花的旋涡质感
     * ======================================================================== */
    const env = movementEnvelope(localBeat, mvDuration, 1.5, 1.5);
    // 维持高位展示开度，让 18 枚花瓣的方位角涟漪清晰可读
    openDelta = env * (0.14 + 0.06 * Math.sin((localBeat / 4) * TAU));

    // 中间第 2 小节轻微变奏（中层反向相位，形成双螺旋交织）
    const counterMix = smootherstep(3.5, 5.0, localBeat) * (1 - smootherstep(7.5, 9.0, localBeat));
    const waveSpeed = 0.5; // 每 2 拍转过一圈方位角行波
    for (let tier = 0; tier < 3; tier++) {
      const dir = tier === 1 ? 1 - 2 * counterMix : 1;
      const tierAmp = tier === 0 ? 0.040 : tier === 1 ? 0.036 : 0.031;
      for (let slot = 0; slot < 6; slot++) {
        const azPhase = (slot / 6) * TAU * dir + tier * 0.72;
        const traveling = Math.sin(localBeat * waveSpeed * TAU - azPhase);
        const harmonic = 0.22 * Math.sin(localBeat * TAU - azPhase * 2);
        offsets[tier * 6 + slot] = env * tierAmp * (0.82 * traveling + harmonic);
      }
    }

    yawDelta = env * (0.14 + 0.06 * Math.sin((localBeat / 6) * TAU));
    // 万向节做平滑圆锥章动，呼应花冠螺旋行波
    const nutationAngle = (localBeat / 4) * TAU;
    gimbalPitch = env * 0.22 * Math.sin(nutationAngle);
    gimbalRoll = env * 0.22 * Math.cos(nutationAngle);
    seedSpinBoost = env * 0.42;
    resonanceWave = env * (0.20 + 0.16 * (0.5 + 0.5 * Math.sin((localBeat / 2) * TAU)));
    resonanceProgress = ((localBeat * 0.5) % 1) * 1.1;
    corePulse = env * 0.34;
    stardustPulse = env * 0.42;
  } else if (mvIdx === 2) {
    /* ========================================================================
     * 第三乐章：弹性重拍（Kinetic Pulse · 3 小节 / 12 拍）
     * 每 4 拍小节执行一次「微收蓄力 → 重拍爆发舒展 → 欠阻尼机械回弹」，
     * 金脉谐振波、晶核与外围星尘严格按拍点同步响应
     * ======================================================================== */
    const env = movementEnvelope(localBeat, mvDuration, 1.2, 1.4);
    const barBeat = localBeat % 4; // [0, 4)

    // 拍尾 [3.15, 4.0) 微收蓄力（压缩势能），拍头 [0.0, 2.2) 爆发舒展 + 欠阻尼机械回弹
    const gather = smootherstep(3.05, 3.85, barBeat) * (1 - smootherstep(3.85, 4.0, barBeat));
    const impactAttack = smootherstep(0.0, 0.12, barBeat);
    const rebound =
      impactAttack *
      Math.exp(-2.25 * barBeat) *
      (0.74 + 0.26 * Math.cos(barBeat * 9.8));
    // 拍 2.0 增加一次轻副拍回响（强-弱-次强-微收）
    const halfBarTau = Math.max(0, barBeat - 2.0);
    const offBeat =
      barBeat >= 2.0
        ? smootherstep(2.0, 2.14, barBeat) * Math.exp(-3.4 * halfBarTau) * Math.cos(halfBarTau * 10.5) * 0.32
        : 0;

    openDelta = env * (-0.18 * gather + 0.26 * rebound + 0.08 * offBeat);

    // 三层花瓣逐层延迟 0 / 0.14 / 0.28 拍传递弹性冲击波
    for (let tier = 0; tier < 3; tier++) {
      const tTau = Math.max(0, barBeat - tier * 0.14);
      const tAttack = smootherstep(tier * 0.14, tier * 0.14 + 0.14, barBeat);
      const tBounce = tAttack * Math.exp(-2.8 * tTau) * Math.cos(tTau * 11.2);
      const tGather = -0.022 * gather;
      for (let slot = 0; slot < 6; slot++) {
        const microJitter = ((slot % 2 === 0 ? 1 : -1) * 0.004) * tBounce;
        offsets[tier * 6 + slot] = env * (0.036 * tBounce + tGather + microJitter);
      }
    }

    yawDelta = env * (0.04 + 0.22 * Math.max(0, rebound) - 0.06 * gather);
    gimbalPitch = env * (0.24 * rebound - 0.14 * gather);
    gimbalRoll = env * 0.15 * Math.sin((localBeat / 4) * TAU);
    seedSpinBoost = env * (0.35 + 1.15 * Math.max(0, rebound));

    // 金脉谐振波 + 晶核 + 星尘在重拍瞬间沿花瓣由根至梢扫过
    const waveDecay = impactAttack * Math.exp(-1.45 * barBeat);
    resonanceWave = env * clamp(1.04 * waveDecay + 0.30 * Math.max(0, offBeat), 0, 0.92);
    resonanceProgress = clamp(barBeat * 0.56, 0, 1.32);
    corePulse = env * clamp(1.05 * waveDecay + 0.26 * gather, 0, 1);
    stardustPulse = env * clamp(0.98 * waveDecay + 0.24 * Math.max(0, offBeat), 0, 1);
  } else {
    /* ========================================================================
     * 第四乐章：星轨悬停（Celestial Poise · 4 小节 / 16 拍）
     * 高位舒展静谧悬停，花瓣克制微幅呼吸，三轴 Cardan 万向节展现优雅星轨姿态，
     * 末小节平滑收敛回中性态，无缝衔接第一乐章（32.5s → 0.0s）
     * ======================================================================== */
    const env = movementEnvelope(localBeat, mvDuration, 2.0, 2.6);
    // 高位舒展 [~0.84..0.89]，温和呼吸
    const slowBreath = Math.sin((localBeat / 8) * TAU) * 0.035;
    openDelta = env * (0.23 + slowBreath);

    // 极其克制的微幅星光呼吸偏置（<= ±0.014 rad），突出晶核与万向节姿态主角地位
    for (let tier = 0; tier < 3; tier++) {
      for (let slot = 0; slot < 6; slot++) {
        const shimmer = Math.sin((localBeat / 4) * TAU + slot * (TAU / 6) + tier * 1.1);
        offsets[tier * 6 + slot] = env * 0.012 * shimmer;
      }
    }

    // 极缓静谧自旋
    yawDelta = env * (-0.03 + 0.02 * Math.cos((localBeat / 8) * TAU));
    // 三轴 Cardan 万向节优雅 Lissajous 星轨姿态（严格在 ±0.36 rad 轴承净空内）
    gimbalPitch = env * (0.28 * Math.sin((localBeat / 8) * TAU) + 0.06 * Math.sin((localBeat / 4) * TAU));
    gimbalRoll = env * (0.32 * Math.cos((localBeat / 16) * TAU * 1.5 - 0.4));
    seedSpinBoost = env * (0.52 + 0.20 * Math.sin((localBeat / 8) * TAU));
    resonanceWave = env * (0.14 + 0.08 * (0.5 + 0.5 * Math.sin((localBeat / 4) * TAU)));
    resonanceProgress = 0.45 + 0.35 * Math.sin((localBeat / 8) * TAU);
    corePulse = env * (0.45 + 0.20 * Math.sin((localBeat / 4) * TAU));
    stardustPulse = env * (0.25 + 0.15 * Math.cos((localBeat / 4) * TAU));
  }

  // 应用安全振幅缩放（正常合体 amp=1.0；拆解/特写主动开启时 amp<=0.25，仅留安全微动+光效）
  out.masterOpenness = clamp(BASE_POISE_OPENNESS + openDelta * amp, 0.12, 0.96);
  for (let i = 0; i < 18; i++) {
    offsets[i] = clamp(offsets[i] * amp, -DANCE_MAX_HYDRAULIC_OFFSET_RAD, DANCE_MAX_HYDRAULIC_OFFSET_RAD);
  }
  out.baseYawRate = (BASE_POISE_YAW_RATE + yawDelta) * amp;
  out.gimbalPitch = clamp(gimbalPitch * amp, -DANCE_MAX_GIMBAL_RAD, DANCE_MAX_GIMBAL_RAD);
  out.gimbalRoll = clamp(gimbalRoll * amp, -DANCE_MAX_GIMBAL_RAD, DANCE_MAX_GIMBAL_RAD);
  out.seedSpinBoost = seedSpinBoost * Math.max(amp, 0.45); // 光效与晶核自旋在微律动态保持优雅可读
  out.resonanceWave = clamp(resonanceWave, 0, 0.95);
  out.resonanceProgress = clamp(resonanceProgress, 0, 1.35);
  out.corePulse = clamp(corePulse, 0, 1);
  out.stardustPulse = clamp(stardustPulse, 0, 1);

  return out;
}
