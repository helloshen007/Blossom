export type MineralThemeId = 'ocean' | 'rose' | 'amber';

export type CameraPresetId =
  | 'crown'
  | 'core'
  | 'mechanism'
  | 'gears'
  | 'escapement'
  | 'screws'
  | 'hydraulics'
  | 'top'
  | 'low';

export type ControlMode = 'manual' | 'auto' | 'camera-pending' | 'gesture';

export type VoicePhase = 'off' | 'permission' | 'listening' | 'unsupported' | 'error';

export type VoiceListenMode = 'continuous' | 'ptt';

/** V3 三幕虚实凝结状态机：纯黑果冻 Hello → 粒子塑花 → 扫光凝结实体 → 正常交互 */
export type IntroPhase = 'hello' | 'morphing' | 'solidifying' | 'done';

export type AssemblyLayout = 'attached' | 'orbital' | 'blueprint';

export type ReassembleStyle = 'sync' | 'sequential';

export type PetalFlightMode = 'attached' | 'floating' | 'flying' | 'orbiting' | 'hovering' | 'inspecting';

export type PetalDirection = 'up' | 'down' | 'left' | 'right' | 'forward' | 'backward';

export type PetalTarget = number | 'all';

export type LifecyclePhase =
  | 'dormant'       // 静息稳态
  | 'dancing'       // 四乐章机械律动
  | 'symbiotic'     // 灵犀共生追随
  | 'strum'         // 花琴拨粉微浪
  | 'charging'      // 捏合发条上弦蓄能
  | 'resonance'     // 叶脉谐振绽放
  | 'startled'      // 含羞应激急速锁死
  | 'peeking'       // 警觉试探重绽
  | 'disassembled'  // 十八瓣星轨拆解悬浮
  | 'blueprint';    // 全零部件工程爆炸图

export interface PetalFlightState {
  id: number;
  tier: 0 | 1 | 2;
  slot: number;
  detached: boolean;
  detachBlend: number;
  flightMode: PetalFlightMode;
  pos: [number, number, number];
  targetPos: [number, number, number];
  quat: [number, number, number, number];
  targetQuat: [number, number, number, number];
  orbitAngle: number;
  orbitRadius: number;
  orbitHeight: number;
  orbitSpeed: number;
  selectGlow: number;
  /** 序列合体延迟倒计时（秒），实现内→中→外约 85ms 错峰锁扣 */
  reassembleDelaySec: number;
  /** 标记本轮序列归位是否已触发锁扣声 */
  latchPlayed: boolean;
  /** 是否处于翻面检视背面状态 */
  flipped: boolean;
}

export interface MineralThemeSpec {
  id: MineralThemeId;
  name: string;
  subLabel: string;
  accentHex: string;
  accentRgb: string;
  /** Beer-Lambert 光学吸收谱（决定晶瓣厚薄透射色） */
  absorption: [number, number, number];
  /** 内部微流控激光蚀刻叶脉主色 */
  veinTint: [number, number, number];
  /** 圣核与背光高光主暖色 */
  coreWarm: [number, number, number];
  /** 圣核与边缘冰冷对比色 */
  coreCool: [number, number, number];
  /** 粒子冷色端（V3 默认冷月白/冰蓝，彻底去黄） */
  pollenCool: [number, number, number];
  /** 粒子亮色端 */
  pollenWarm: [number, number, number];
  /** 增透膜干涉相位偏移 */
  filmShift: number;
}

export const MINERAL_THEMES: Record<MineralThemeId, MineralThemeSpec> = {
  ocean: {
    id: 'ocean',
    name: '月光蓝',
    subLabel: '冰晶钛金',
    accentHex: '#8CB6DC',
    accentRgb: '140, 182, 220',
    absorption: [2.28, 1.34, 1.04],
    veinTint: [0.84, 0.92, 1.0],
    coreWarm: [0.90, 0.95, 1.0],
    coreCool: [0.52, 0.80, 1.0],
    pollenCool: [0.68, 0.84, 1.0],
    pollenWarm: [0.94, 0.97, 1.0],
    filmShift: 0.0,
  },
  rose: {
    id: 'rose',
    name: '星云粉',
    subLabel: '烟熏玫瑰晶',
    accentHex: '#CDA4BE',
    accentRgb: '205, 164, 190',
    absorption: [1.18, 2.08, 1.48],
    veinTint: [0.98, 0.82, 0.88],
    coreWarm: [0.98, 0.78, 0.84],
    coreCool: [0.76, 0.68, 0.96],
    pollenCool: [0.80, 0.74, 0.96],
    pollenWarm: [0.97, 0.86, 0.93],
    filmShift: 0.34,
  },
  amber: {
    id: 'amber',
    name: '琥珀金',
    subLabel: '古金黄晶',
    accentHex: '#DFB172',
    accentRgb: '223, 177, 114',
    absorption: [1.06, 1.56, 2.52],
    veinTint: [1.0, 0.88, 0.56],
    coreWarm: [1.0, 0.84, 0.48],
    coreCool: [0.94, 0.72, 0.44],
    pollenCool: [0.86, 0.75, 0.52],
    pollenWarm: [1.0, 0.90, 0.64],
    filmShift: 0.68,
  },
};

export interface HandTelemetry {
  detected: boolean;
  /** 0..1 归一化手掌张开度 */
  openness: number;
  /** 掌心归一化屏幕坐标 (-1..+1) */
  palmNdcX: number;
  palmNdcY: number;
  /** 食指指尖归一化屏幕坐标 (-1..+1)，用于三维粒子拨动与花瓣微倾 */
  indexNdcX: number;
  indexNdcY: number;
  /** 手掌三维俯仰与滚转角（驱动万向节圣核凝视追随） */
  palmPitch: number;
  palmRoll: number;
  /** 拇指-食指正交捏合发条蓄能状态 */
  isPinching: boolean;
  pinchStrength: number;
  /** 手掌突然前扑突刺速率（触发含羞应激护核） */
  lungeRate: number;
  isStartleTriggered: boolean;
  /** 横向挥手角动量（注入圣柜惯性自旋） */
  swipeVelocityX: number;
  /** 识别耗时 ms */
  latencyMs: number;
}
