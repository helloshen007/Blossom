export type MineralThemeId = 'ocean' | 'rose' | 'amber';

export type CameraPresetId = 'crown' | 'core' | 'mechanism';

export type ControlMode = 'manual' | 'auto' | 'camera-pending' | 'gesture';

export type LifecyclePhase =
  | 'dormant'     // 静息呼吸
  | 'symbiotic'   // 灵犀共生追随
  | 'strum'       // 花琴拨粉微浪
  | 'charging'    // 捏合发条上弦蓄能
  | 'resonance'   // 黄金叶脉谐振绽放
  | 'startled'    // 含羞应激急速锁死
  | 'peeking';    // 警觉试探重绽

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
  /** 花粉冷色端 */
  pollenCool: [number, number, number];
  /** 花粉暖色端 */
  pollenWarm: [number, number, number];
  /** 增透膜干涉相位偏移 */
  filmShift: number;
}

export const MINERAL_THEMES: Record<MineralThemeId, MineralThemeSpec> = {
  ocean: {
    id: 'ocean',
    name: '月光',
    subLabel: '冰晶钛金',
    accentHex: '#8FAECB',
    accentRgb: '143, 174, 203',
    absorption: [2.28, 1.34, 1.04],
    veinTint: [1.0, 0.82, 0.48],
    coreWarm: [1.0, 0.78, 0.46],
    coreCool: [0.46, 0.78, 0.96],
    pollenCool: [0.56, 0.74, 0.88],
    pollenWarm: [0.92, 0.68, 0.42],
    filmShift: 0.0,
  },
  rose: {
    id: 'rose',
    name: '暮光',
    subLabel: '紫晶暗铱',
    accentHex: '#C59BB8',
    accentRgb: '197, 155, 184',
    absorption: [1.26, 2.16, 1.38],
    veinTint: [0.96, 0.74, 0.82],
    coreWarm: [0.98, 0.74, 0.78],
    coreCool: [0.64, 0.66, 0.94],
    pollenCool: [0.68, 0.66, 0.90],
    pollenWarm: [0.94, 0.72, 0.78],
    filmShift: 1.15,
  },
  amber: {
    id: 'amber',
    name: '晨曦',
    subLabel: '曜金青铜',
    accentHex: '#E2A265',
    accentRgb: '226, 162, 101',
    absorption: [0.78, 1.44, 2.95],
    veinTint: [1.10, 0.84, 0.40],
    coreWarm: [1.08, 0.78, 0.36],
    coreCool: [0.82, 0.76, 0.56],
    pollenCool: [0.82, 0.78, 0.62],
    pollenWarm: [1.02, 0.76, 0.36],
    filmShift: 2.35,
  },
};

export interface HandTelemetry {
  detected: boolean;
  openness: number;
  /** 归一化画面掌心坐标 (-1..+1, x 已做镜像翻转对齐屏幕左右) */
  palmNdcX: number;
  palmNdcY: number;
  /** 归一化食指尖坐标 (-1..+1) */
  indexNdcX: number;
  indexNdcY: number;
  /** 手掌法线俯仰与侧倾角（驱动三轴万向节凝视） */
  palmPitch: number;
  palmRoll: number;
  /** 👌 正交精准捏合态（拇食捏合且中/无名指舒展） */
  isPinching: boolean;
  pinchStrength: number;
  /** 整掌突刺膨胀速率（> 阈值触发含羞护核） */
  lungeRate: number;
  isStartleTriggered: boolean;
  /** 横向挥手速度（注入旋转角动量） */
  swipeVelocityX: number;
  /** 最近一次推理耗时 ms */
  latencyMs: number;
}
