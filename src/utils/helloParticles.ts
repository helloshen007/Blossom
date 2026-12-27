/**
 * Blossom 开场粒子系统核心算法：
 * 1) 4,200 颗原创圆润连笔手写「Blossom」三维坐标与真实累计弧长书写进度（100% 属于字形笔画，零外围杂点）
 * 2) 真实欠阻尼果冻弹簧动力学引擎（Zero-GC，每帧直接更新 Float32Array 偏移缓冲，2–3 次自然过冲回弹）
 */

interface CubicSegment {
  p0: [number, number];
  p1: [number, number];
  p2: [number, number];
  p3: [number, number];
  thickness?: number;
}

/**
 * 原创圆润连笔手写「Blossom」贝塞尔笔画（严格按自然书写顺序排列，Round 2 精修版）
 * 归一化字形范围：x ∈ [-2.62, +2.78], y ∈ [-0.46, +0.90]
 * 顺序：B（起笔→主竖→上腹→腰部→下腹→连笔）→ l（修长斜环）→ o（饱满单遍椭圆）→ s（清晰尖顶圆腹）→ s → o → m（三道舒展拱弧+挑锋）
 */
const BLOSSOM_STROKES: readonly CubicSegment[] = [
  // ---- B：起笔轻扬 + 微斜主竖 ----
  { p0: [-2.62, 0.58], p1: [-2.50, 0.76], p2: [-2.36, 0.82], p3: [-2.26, 0.78], thickness: 0.044 },
  { p0: [-2.26, 0.78], p1: [-2.32, 0.42], p2: [-2.40, 0.02], p3: [-2.46, -0.36], thickness: 0.056 },
  // B 上腹：从主竖顶端圆润展开回腰部
  { p0: [-2.28, 0.76], p1: [-1.96, 0.86], p2: [-1.74, 0.62], p3: [-1.84, 0.38], thickness: 0.054 },
  { p0: [-1.84, 0.38], p1: [-1.92, 0.24], p2: [-2.12, 0.18], p3: [-2.26, 0.21], thickness: 0.046 },
  // B 下腹：饱满圆弧，底部收拢
  { p0: [-2.26, 0.21], p1: [-1.84, 0.24], p2: [-1.66, -0.06], p3: [-1.78, -0.28], thickness: 0.056 },
  { p0: [-1.78, -0.28], p1: [-1.88, -0.44], p2: [-2.20, -0.46], p3: [-2.36, -0.34], thickness: 0.050 },
  // B → l 顺滑连笔
  { p0: [-2.36, -0.34], p1: [-2.14, -0.44], p2: [-1.76, -0.34], p3: [-1.52, -0.04], thickness: 0.040 },

  // ---- l：修长微斜连笔环 ----
  { p0: [-1.52, -0.04], p1: [-1.32, 0.28], p2: [-1.14, 0.66], p3: [-1.20, 0.82], thickness: 0.042 },
  { p0: [-1.20, 0.82], p1: [-1.26, 0.90], p2: [-1.38, 0.70], p3: [-1.38, 0.28], thickness: 0.048 },
  { p0: [-1.38, 0.28], p1: [-1.38, -0.08], p2: [-1.36, -0.38], p3: [-1.16, -0.38], thickness: 0.054 },
  // l → o(1) 连笔
  { p0: [-1.16, -0.38], p1: [-1.02, -0.38], p2: [-0.94, -0.20], p3: [-0.88, 0.06], thickness: 0.040 },

  // ---- o (1)：干净单遍椭圆（零重复描边）+ 顶部连笔桥 ----
  { p0: [-0.88, 0.06], p1: [-0.94, -0.22], p2: [-0.74, -0.42], p3: [-0.52, -0.38], thickness: 0.054 },
  { p0: [-0.52, -0.38], p1: [-0.30, -0.34], p2: [-0.26, -0.02], p3: [-0.38, 0.20], thickness: 0.052 },
  { p0: [-0.38, 0.20], p1: [-0.50, 0.36], p2: [-0.82, 0.30], p3: [-0.88, 0.06], thickness: 0.048 },
  // o(1) → s(1) 顶部轻盈过桥至 s 尖顶
  { p0: [-0.38, 0.20], p1: [-0.24, 0.06], p2: [-0.06, 0.08], p3: [0.14, 0.30], thickness: 0.040 },

  // ---- s (1)：清晰手写连笔 s（尖顶 + 饱满开放右腹 + 舒展底收） ----
  { p0: [0.14, 0.30], p1: [0.24, 0.16], p2: [0.36, -0.04], p3: [0.30, -0.24], thickness: 0.056 },
  { p0: [0.30, -0.24], p1: [0.24, -0.40], p2: [0.02, -0.42], p3: [-0.08, -0.30], thickness: 0.052 },
  // s(1) → s(2) 低位牵引至第二枚 s 尖顶
  { p0: [-0.08, -0.30], p1: [-0.02, -0.38], p2: [0.26, -0.32], p3: [0.44, -0.06], thickness: 0.040 },
  { p0: [0.44, -0.06], p1: [0.54, 0.08], p2: [0.62, 0.20], p3: [0.70, 0.30], thickness: 0.040 },

  // ---- s (2)：韵律呼应的第二枚手写 s ----
  { p0: [0.70, 0.30], p1: [0.80, 0.16], p2: [0.92, -0.04], p3: [0.86, -0.24], thickness: 0.056 },
  { p0: [0.86, -0.24], p1: [0.80, -0.40], p2: [0.58, -0.42], p3: [0.48, -0.30], thickness: 0.052 },
  // s(2) → o(2) 连笔
  { p0: [0.48, -0.30], p1: [0.58, -0.40], p2: [0.92, -0.36], p3: [1.08, 0.06], thickness: 0.040 },

  // ---- o (2)：第二枚单遍椭圆 + 顶部连笔桥 ----
  { p0: [1.08, 0.06], p1: [1.02, -0.22], p2: [1.22, -0.42], p3: [1.44, -0.38], thickness: 0.054 },
  { p0: [1.44, -0.38], p1: [1.66, -0.34], p2: [1.70, -0.02], p3: [1.58, 0.20], thickness: 0.052 },
  { p0: [1.58, 0.20], p1: [1.46, 0.36], p2: [1.14, 0.30], p3: [1.08, 0.06], thickness: 0.048 },
  // o(2) → m 连笔
  { p0: [1.58, 0.20], p1: [1.70, 0.08], p2: [1.80, 0.14], p3: [1.88, 0.24], thickness: 0.040 },

  // ---- m：三道舒展等韵拱弧 + 优雅收笔挑锋 ----
  { p0: [1.88, 0.24], p1: [1.94, 0.28], p2: [1.94, 0.02], p3: [1.86, -0.36], thickness: 0.054 },
  { p0: [1.86, -0.36], p1: [1.94, 0.04], p2: [2.10, 0.32], p3: [2.22, 0.20], thickness: 0.046 },
  { p0: [2.22, 0.20], p1: [2.28, 0.10], p2: [2.24, -0.14], p3: [2.18, -0.36], thickness: 0.054 },
  { p0: [2.18, -0.36], p1: [2.26, 0.04], p2: [2.42, 0.32], p3: [2.54, 0.20], thickness: 0.046 },
  { p0: [2.54, 0.20], p1: [2.60, 0.10], p2: [2.54, -0.18], p3: [2.52, -0.34], thickness: 0.054 },
  // m 收笔轻扬
  { p0: [2.52, -0.34], p1: [2.56, -0.44], p2: [2.68, -0.36], p3: [2.78, -0.16], thickness: 0.042 },
];

function evalCubic(seg: CubicSegment, t: number): [number, number] {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  const x = uuu * seg.p0[0] + 3 * uu * t * seg.p1[0] + 3 * u * tt * seg.p2[0] + ttt * seg.p3[0];
  const y = uuu * seg.p0[1] + 3 * uu * t * seg.p1[1] + 3 * u * tt * seg.p2[1] + ttt * seg.p3[1];
  return [x, y];
}

function approxSegmentLength(seg: CubicSegment, steps = 32): number {
  let len = 0;
  let prev = evalCubic(seg, 0);
  for (let i = 1; i <= steps; i++) {
    const cur = evalCubic(seg, i / steps);
    len += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    prev = cur;
  }
  return len;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BlossomWordParticleData {
  positions: Float32Array;
  strokeProgress: Float32Array;
}

export type IntroGlyphKey = 'blossom' | 'parents_en' | 'for_you';

export function getIntroWriteDuration(introKey: IntroGlyphKey): number {
  if (introKey === 'parents_en') return 2.9;
  if (introKey === 'for_you') return 2.35;
  return 2.25;
}

function makeCursiveM(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
): { segs: CubicSegment[]; endX: number } {
  const segs: CubicSegment[] = [
    { p0: [x0, y0 + 0.1 * h], p1: [x0 + 0.05 * w, y0 + 0.88 * h], p2: [x0 + 0.16 * w, y0 + 1.02 * h], p3: [x0 + 0.26 * w, y0 + 0.9 * h], thickness: thick * 0.86 },
    { p0: [x0 + 0.26 * w, y0 + 0.9 * h], p1: [x0 + 0.31 * w, y0 + 0.68 * h], p2: [x0 + 0.27 * w, y0 + 0.26 * h], p3: [x0 + 0.24 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.24 * w, y0 + 0.02 * h], p1: [x0 + 0.36 * w, y0 + 0.72 * h], p2: [x0 + 0.58 * w, y0 + 1.06 * h], p3: [x0 + 0.75 * w, y0 + 0.88 * h], thickness: thick * 0.86 },
    { p0: [x0 + 0.75 * w, y0 + 0.88 * h], p1: [x0 + 0.82 * w, y0 + 0.68 * h], p2: [x0 + 0.78 * w, y0 + 0.26 * h], p3: [x0 + 0.75 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.75 * w, y0 + 0.02 * h], p1: [x0 + 0.87 * w, y0 + 0.72 * h], p2: [x0 + 1.09 * w, y0 + 1.06 * h], p3: [x0 + 1.26 * w, y0 + 0.88 * h], thickness: thick * 0.86 },
    { p0: [x0 + 1.26 * w, y0 + 0.88 * h], p1: [x0 + 1.33 * w, y0 + 0.66 * h], p2: [x0 + 1.25 * w, y0 + 0.14 * h], p3: [x0 + 1.37 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 1.37 * w, y0 + 0.02 * h], p1: [x0 + 1.46 * w, y0 - 0.04 * h], p2: [x0 + 1.56 * w, y0 + 0.06 * h], p3: [x0 + 1.65 * w, y0 + 0.24 * h], thickness: thick * 0.76 },
  ];
  return { segs, endX: x0 + 1.65 * w };
}

function makeCursiveN(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
): { segs: CubicSegment[]; endX: number } {
  const segs: CubicSegment[] = [
    { p0: [x0, y0 + 0.22 * h], p1: [x0 + 0.06 * w, y0 + 0.88 * h], p2: [x0 + 0.18 * w, y0 + 1.04 * h], p3: [x0 + 0.28 * w, y0 + 0.9 * h], thickness: thick * 0.86 },
    { p0: [x0 + 0.28 * w, y0 + 0.9 * h], p1: [x0 + 0.34 * w, y0 + 0.68 * h], p2: [x0 + 0.3 * w, y0 + 0.26 * h], p3: [x0 + 0.27 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.27 * w, y0 + 0.02 * h], p1: [x0 + 0.4 * w, y0 + 0.72 * h], p2: [x0 + 0.66 * w, y0 + 1.06 * h], p3: [x0 + 0.83 * w, y0 + 0.88 * h], thickness: thick * 0.86 },
    { p0: [x0 + 0.83 * w, y0 + 0.88 * h], p1: [x0 + 0.9 * w, y0 + 0.66 * h], p2: [x0 + 0.82 * w, y0 + 0.14 * h], p3: [x0 + 0.96 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.96 * w, y0 + 0.02 * h], p1: [x0 + 1.06 * w, y0 - 0.04 * h], p2: [x0 + 1.16 * w, y0 + 0.08 * h], p3: [x0 + 1.25 * w, y0 + 0.24 * h], thickness: thick * 0.76 },
  ];
  return { segs, endX: x0 + 1.25 * w };
}

function makeCursiveU(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
): { segs: CubicSegment[]; endX: number } {
  const segs: CubicSegment[] = [
    { p0: [x0, y0 + 0.24 * h], p1: [x0 + 0.08 * w, y0 + 0.56 * h], p2: [x0 + 0.15 * w, y0 + 0.82 * h], p3: [x0 + 0.19 * w, y0 + 0.96 * h], thickness: thick * 0.82 },
    { p0: [x0 + 0.19 * w, y0 + 0.96 * h], p1: [x0 + 0.12 * w, y0 + 0.5 * h], p2: [x0 + 0.14 * w, y0 + 0.02 * h], p3: [x0 + 0.38 * w, y0], thickness: thick },
    { p0: [x0 + 0.38 * w, y0], p1: [x0 + 0.58 * w, y0 + 0.02 * h], p2: [x0 + 0.7 * w, y0 + 0.44 * h], p3: [x0 + 0.78 * w, y0 + 0.94 * h], thickness: thick * 0.88 },
    { p0: [x0 + 0.78 * w, y0 + 0.94 * h], p1: [x0 + 0.71 * w, y0 + 0.5 * h], p2: [x0 + 0.7 * w, y0 + 0.1 * h], p3: [x0 + 0.85 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.85 * w, y0 + 0.02 * h], p1: [x0 + 0.96 * w, y0 - 0.02 * h], p2: [x0 + 1.06 * w, y0 + 0.04 * h], p3: [x0 + 1.15 * w, y0 + 0.1 * h], thickness: thick * 0.76 },
  ];
  return { segs, endX: x0 + 1.15 * w };
}

function makeCursiveY(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
  finalFlourish: boolean,
): { segs: CubicSegment[]; endX: number } {
  const depth = finalFlourish ? 0.92 : 0.72;
  const segs: CubicSegment[] = [
    { p0: [x0, y0 + 0.24 * h], p1: [x0 + 0.08 * w, y0 + 0.58 * h], p2: [x0 + 0.15 * w, y0 + 0.82 * h], p3: [x0 + 0.19 * w, y0 + 0.96 * h], thickness: thick * 0.82 },
    { p0: [x0 + 0.19 * w, y0 + 0.96 * h], p1: [x0 + 0.12 * w, y0 + 0.48 * h], p2: [x0 + 0.14 * w, y0 + 0.02 * h], p3: [x0 + 0.38 * w, y0], thickness: thick },
    { p0: [x0 + 0.38 * w, y0], p1: [x0 + 0.58 * w, y0 + 0.04 * h], p2: [x0 + 0.7 * w, y0 + 0.46 * h], p3: [x0 + 0.78 * w, y0 + 0.96 * h], thickness: thick * 0.88 },
    { p0: [x0 + 0.78 * w, y0 + 0.96 * h], p1: [x0 + 0.7 * w, y0 + 0.26 * h], p2: [x0 + 0.6 * w, y0 - 0.36 * h], p3: [x0 + 0.48 * w, y0 - depth * h], thickness: thick },
    { p0: [x0 + 0.48 * w, y0 - depth * h], p1: [x0 + 0.38 * w, y0 - (depth + 0.18) * h], p2: [x0 + 0.16 * w, y0 - (depth + 0.12) * h], p3: [x0 + 0.19 * w, y0 - (depth - 0.14) * h], thickness: thick * 0.88 },
    finalFlourish
      ? { p0: [x0 + 0.19 * w, y0 - (depth - 0.14) * h], p1: [x0 + 0.26 * w, y0 - 0.36 * h], p2: [x0 + 0.8 * w, y0 - 0.04 * h], p3: [x0 + 1.22 * w, y0 + 0.24 * h], thickness: thick * 0.78 }
      : { p0: [x0 + 0.19 * w, y0 - (depth - 0.14) * h], p1: [x0 + 0.26 * w, y0 - 0.32 * h], p2: [x0 + 0.7 * w, y0 - 0.06 * h], p3: [x0 + 1.02 * w, y0 + 0.16 * h], thickness: thick * 0.78 },
  ];
  return { segs, endX: x0 + 1.02 * w };
}

function makeCursiveA(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
  hasLead: boolean,
): { segs: CubicSegment[]; endX: number } {
  const segs: CubicSegment[] = [];
  if (hasLead) {
    segs.push({ p0: [x0, y0 + 0.24 * h], p1: [x0 + 0.16 * w, y0 + 0.66 * h], p2: [x0 + 0.46 * w, y0 + 0.98 * h], p3: [x0 + 0.68 * w, y0 + 0.84 * h], thickness: thick * 0.78 });
  }
  segs.push(
    { p0: [x0 + 0.68 * w, y0 + 0.84 * h], p1: [x0 + 0.5 * w, y0 + 1.02 * h], p2: [x0 + 0.14 * w, y0 + 0.88 * h], p3: [x0 + 0.08 * w, y0 + 0.44 * h], thickness: thick * 0.92 },
    { p0: [x0 + 0.08 * w, y0 + 0.44 * h], p1: [x0 + 0.02 * w, y0 + 0.04 * h], p2: [x0 + 0.34 * w, y0 - 0.06 * h], p3: [x0 + 0.64 * w, y0 + 0.24 * h], thickness: thick },
    { p0: [x0 + 0.64 * w, y0 + 0.24 * h], p1: [x0 + 0.74 * w, y0 + 0.44 * h], p2: [x0 + 0.78 * w, y0 + 0.74 * h], p3: [x0 + 0.8 * w, y0 + 0.92 * h], thickness: thick * 0.88 },
    { p0: [x0 + 0.8 * w, y0 + 0.92 * h], p1: [x0 + 0.73 * w, y0 + 0.48 * h], p2: [x0 + 0.71 * w, y0 + 0.1 * h], p3: [x0 + 0.86 * w, y0 + 0.02 * h], thickness: thick },
    { p0: [x0 + 0.86 * w, y0 + 0.02 * h], p1: [x0 + 0.96 * w, y0 - 0.04 * h], p2: [x0 + 1.06 * w, y0 + 0.06 * h], p3: [x0 + 1.15 * w, y0 + 0.22 * h], thickness: thick * 0.76 },
  );
  return { segs, endX: x0 + 1.15 * w };
}

function makeCursiveD(
  x0: number,
  y0: number,
  h: number,
  w: number,
  thick: number,
  hasLead: boolean,
  exitConnector: boolean,
): { segs: CubicSegment[]; endX: number } {
  const segs: CubicSegment[] = [];
  if (hasLead) {
    segs.push({ p0: [x0, y0 + 0.24 * h], p1: [x0 + 0.16 * w, y0 + 0.66 * h], p2: [x0 + 0.46 * w, y0 + 0.98 * h], p3: [x0 + 0.66 * w, y0 + 0.84 * h], thickness: thick * 0.78 });
  }
  segs.push(
    { p0: [x0 + 0.66 * w, y0 + 0.84 * h], p1: [x0 + 0.48 * w, y0 + 1.02 * h], p2: [x0 + 0.12 * w, y0 + 0.88 * h], p3: [x0 + 0.06 * w, y0 + 0.44 * h], thickness: thick * 0.92 },
    { p0: [x0 + 0.06 * w, y0 + 0.44 * h], p1: [x0, y0 + 0.04 * h], p2: [x0 + 0.34 * w, y0 - 0.06 * h], p3: [x0 + 0.62 * w, y0 + 0.26 * h], thickness: thick },
    { p0: [x0 + 0.62 * w, y0 + 0.26 * h], p1: [x0 + 0.77 * w, y0 + 0.76 * h], p2: [x0 + 0.92 * w, y0 + 1.5 * h], p3: [x0 + 0.96 * w, y0 + 1.94 * h], thickness: thick * 0.86 },
    { p0: [x0 + 0.96 * w, y0 + 1.94 * h], p1: [x0 + 0.86 * w, y0 + 1.38 * h], p2: [x0 + 0.72 * w, y0 + 0.44 * h], p3: [x0 + 0.82 * w, y0 + 0.04 * h], thickness: thick },
    exitConnector
      ? { p0: [x0 + 0.82 * w, y0 + 0.04 * h], p1: [x0 + 0.92 * w, y0 - 0.04 * h], p2: [x0 + 1.06 * w, y0 + 0.06 * h], p3: [x0 + 1.16 * w, y0 + 0.24 * h], thickness: thick * 0.76 }
      : { p0: [x0 + 0.82 * w, y0 + 0.04 * h], p1: [x0 + 0.92 * w, y0 - 0.04 * h], p2: [x0 + 1.02 * w, y0 + 0.04 * h], p3: [x0 + 1.08 * w, y0 + 0.14 * h], thickness: thick * 0.76 },
  );
  return { segs, endX: x0 + 1.16 * w };
}

/**
 * 原创双行错落连笔手写「To mummy / and daddy」三次贝塞尔笔画（严格按自然书写顺序排列）
 * 第一行：To mummy（偏左上，舒展连笔）
 * 第二行：and daddy（偏右下错落承接，行间留白充裕，零上下笔画干涉）
 */
const PARENTS_EN_STROKES: readonly CubicSegment[] = (() => {
  const segs: CubicSegment[] = [];
  const y1 = 0.44;
  const h = 0.35;
  const w = 0.38;
  const th = 0.042;

  // T
  segs.push(
    { p0: [-2.38, 1.04], p1: [-2.14, 1.16], p2: [-1.78, 1.12], p3: [-1.54, 1.1], thickness: th * 0.92 },
    { p0: [-1.92, 1.11], p1: [-1.98, 0.82], p2: [-2.06, 0.56], p3: [-2.18, 0.44], thickness: th * 1.08 },
    { p0: [-2.18, 0.44], p1: [-2.24, 0.4], p2: [-2.3, 0.44], p3: [-2.24, 0.52], thickness: th * 0.84 },
  );
  // o
  segs.push(
    { p0: [-1.8, 0.66], p1: [-1.86, 0.48], p2: [-1.7, 0.38], p3: [-1.54, 0.44], thickness: th },
    { p0: [-1.54, 0.44], p1: [-1.38, 0.5], p2: [-1.36, 0.72], p3: [-1.48, 0.8], thickness: th * 0.94 },
    { p0: [-1.48, 0.8], p1: [-1.6, 0.86], p2: [-1.76, 0.78], p3: [-1.8, 0.66], thickness: th * 0.9 },
    { p0: [-1.48, 0.8], p1: [-1.4, 0.72], p2: [-1.32, 0.72], p3: [-1.26, 0.76], thickness: th * 0.76 },
  );

  // mummy
  let x = -0.94;
  let r = makeCursiveM(x, y1, h, w, th); segs.push(...r.segs); x = r.endX;
  r = makeCursiveU(x, y1, h, w, th); segs.push(...r.segs); x = r.endX;
  r = makeCursiveM(x, y1, h, w, th); segs.push(...r.segs); x = r.endX;
  r = makeCursiveM(x, y1, h, w, th); segs.push(...r.segs); x = r.endX;
  r = makeCursiveY(x, y1, h, w, th, false); segs.push(...r.segs);

  // Line 2: and daddy
  const y2 = -0.64;
  x = -1.78;
  r = makeCursiveA(x, y2, h, w, th, false); segs.push(...r.segs); x = r.endX;
  r = makeCursiveN(x, y2, h, w, th); segs.push(...r.segs); x = r.endX;
  r = makeCursiveD(x, y2, h, w, th, true, false); segs.push(...r.segs); x = r.endX;

  x += 0.36;
  r = makeCursiveD(x, y2, h, w, th, false, true); segs.push(...r.segs); x = r.endX;
  r = makeCursiveA(x, y2, h, w, th, true); segs.push(...r.segs); x = r.endX;
  r = makeCursiveD(x, y2, h, w, th, true, true); segs.push(...r.segs); x = r.endX;
  r = makeCursiveD(x, y2, h, w, th, true, true); segs.push(...r.segs); x = r.endX;
  r = makeCursiveY(x, y2, h, w, th, true); segs.push(...r.segs);

  // 自动水平居中至 x = 0，确保桌面与手机竖屏对称饱满
  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of segs) {
    for (const p of [s.p0, s.p1, s.p2, s.p3]) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
    }
  }
  const cx = 0.5 * (minX + maxX);
  return segs.map((s) => ({
    p0: [s.p0[0] - cx, s.p0[1]] as [number, number],
    p1: [s.p1[0] - cx, s.p1[1]] as [number, number],
    p2: [s.p2[0] - cx, s.p2[1]] as [number, number],
    p3: [s.p3[0] - cx, s.p3[1]] as [number, number],
    thickness: s.thickness,
  }));
})();

/**
 * 原创单行连笔手写「For You」三次贝塞尔笔画（严格按自然书写顺序排列）
 * 舒展优雅，自动水平居中至 x = 0，适配桌面与手机竖屏视口
 */
const FOR_YOU_STROKES: readonly CubicSegment[] = (() => {
  const segs: CubicSegment[] = [];
  const y0 = -0.18;
  const h = 0.56;
  const w = 0.52;
  const th = 0.048;

  // F（顶部飘逸波浪横、修长微倾主竖与底勾、中段轻盈横画）
  segs.push(
    { p0: [-2.42, 0.68], p1: [-2.22, 0.92], p2: [-1.76, 0.88], p3: [-1.42, 0.82], thickness: th * 0.96 },
    { p0: [-1.96, 0.84], p1: [-2.06, 0.42], p2: [-2.14, 0.04], p3: [-2.28, -0.18], thickness: th * 1.1 },
    { p0: [-2.28, -0.18], p1: [-2.36, -0.24], p2: [-2.46, -0.18], p3: [-2.38, -0.06], thickness: th * 0.84 },
    { p0: [-2.22, 0.34], p1: [-2.02, 0.38], p2: [-1.8, 0.38], p3: [-1.62, 0.35], thickness: th * 0.88 },
  );

  // o
  segs.push(
    { p0: [-1.52, 0.14], p1: [-1.6, -0.12], p2: [-1.36, -0.24], p3: [-1.14, -0.16], thickness: th },
    { p0: [-1.14, -0.16], p1: [-0.94, -0.06], p2: [-0.92, 0.24], p3: [-1.1, 0.34], thickness: th * 0.94 },
    { p0: [-1.1, 0.34], p1: [-1.28, 0.42], p2: [-1.48, 0.3], p3: [-1.52, 0.14], thickness: th * 0.9 },
    { p0: [-1.1, 0.34], p1: [-0.98, 0.22], p2: [-0.88, 0.22], p3: [-0.78, 0.3], thickness: th * 0.78 },
  );

  // r（连笔小写 r：上扬起笔、肩部微顿、顺滑落笔与出锋）
  segs.push(
    { p0: [-0.78, 0.3], p1: [-0.7, 0.38], p2: [-0.62, 0.38], p3: [-0.56, 0.32], thickness: th * 0.88 },
    { p0: [-0.56, 0.32], p1: [-0.6, 0.12], p2: [-0.64, -0.08], p3: [-0.54, -0.18], thickness: th },
    { p0: [-0.54, -0.18], p1: [-0.44, -0.24], p2: [-0.32, -0.12], p3: [-0.24, 0.04], thickness: th * 0.78 },
  );

  // Y（大写连笔 Y：左翼上扬入碗、右翼高起直落并划出优雅下延回环）
  segs.push(
    { p0: [0.16, 0.74], p1: [0.22, 0.88], p2: [0.34, 0.86], p3: [0.36, 0.62], thickness: th * 0.92 },
    { p0: [0.36, 0.62], p1: [0.36, 0.26], p2: [0.46, 0.14], p3: [0.64, 0.22], thickness: th },
    { p0: [0.64, 0.22], p1: [0.8, 0.32], p2: [0.92, 0.62], p3: [0.98, 0.84], thickness: th * 0.94 },
    { p0: [0.98, 0.84], p1: [0.86, 0.32], p2: [0.7, -0.34], p3: [0.54, -0.78], thickness: th * 1.08 },
    { p0: [0.54, -0.78], p1: [0.44, -0.94], p2: [0.28, -0.82], p3: [0.38, -0.58], thickness: th * 0.84 },
    { p0: [0.38, -0.58], p1: [0.5, -0.34], p2: [0.74, -0.14], p3: [0.98, 0.02], thickness: th * 0.76 },
  );

  // o
  segs.push(
    { p0: [1.04, 0.14], p1: [0.96, -0.12], p2: [1.2, -0.24], p3: [1.42, -0.16], thickness: th },
    { p0: [1.42, -0.16], p1: [1.62, -0.06], p2: [1.64, 0.24], p3: [1.46, 0.34], thickness: th * 0.94 },
    { p0: [1.46, 0.34], p1: [1.28, 0.42], p2: [1.08, 0.3], p3: [1.04, 0.14], thickness: th * 0.9 },
    { p0: [1.46, 0.34], p1: [1.56, 0.22], p2: [1.64, 0.16], p3: [1.72, 0.18], thickness: th * 0.76 },
  );

  // u
  const uRes = makeCursiveU(1.72, y0, h, w, th);
  segs.push(...uRes.segs);

  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of segs) {
    for (const p of [s.p0, s.p1, s.p2, s.p3]) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
    }
  }
  const cx = 0.5 * (minX + maxX);
  return segs.map((s) => ({
    p0: [s.p0[0] - cx, s.p0[1]] as [number, number],
    p1: [s.p1[0] - cx, s.p1[1]] as [number, number],
    p2: [s.p2[0] - cx, s.p2[1]] as [number, number],
    p3: [s.p3[0] - cx, s.p3[1]] as [number, number],
    thickness: s.thickness,
  }));
})();

function sampleStrokesToParticles(
  strokes: readonly CubicSegment[],
  count: number,
  opts: { scale?: number; centerY?: number; depthZ?: number; xShift?: number; baseThick?: number; seed?: number },
): BlossomWordParticleData {
  const scale = opts.scale ?? 1.02;
  const centerY = opts.centerY ?? 0.14;
  const depthZ = opts.depthZ ?? 0.32;
  const xShift = opts.xShift ?? 0;
  const baseThick = opts.baseThick ?? 0.048;
  const rnd = mulberry32(opts.seed ?? 20261227);

  const lengths = strokes.map((s) => approxSegmentLength(s, 32));
  const totalLen = lengths.reduce((acc, v) => acc + v, 0);

  // 按弧长 × 笔宽因子加权分配粒子数，让粗笔饱满、细连笔不堆积
  const weights = strokes.map((s, idx) => lengths[idx] * (0.72 + 0.28 * ((s.thickness ?? baseThick) / baseThick)));
  const totalWeight = weights.reduce((acc, v) => acc + v, 0);

  const positions = new Float32Array(count * 3);
  const strokeProgress = new Float32Array(count);

  let cursor = 0;
  let cumLen = 0;

  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const seg = strokes[sIdx];
    const segLen = lengths[sIdx];
    const segCount =
      sIdx === strokes.length - 1
        ? count - cursor
        : Math.max(12, Math.round((weights[sIdx] / totalWeight) * count));
    const thick = (seg.thickness ?? baseThick) * scale;

    for (let i = 0; i < segCount && cursor < count; i++) {
      // 分层抖动采样，保证沿笔画弧长均匀无断层
      const t = Math.min(1, Math.max(0, (i + 0.18 + rnd() * 0.64) / Math.max(segCount, 1)));
      const [bx, by] = evalCubic(seg, t);

      // 柔和饱满截面分布（中心偏密、边缘光滑）
      const ang = rnd() * Math.PI * 2;
      const rad = Math.pow(rnd(), 0.62) * thick;
      const x = (bx + xShift) * scale + Math.cos(ang) * rad;
      const y = centerY + by * scale + Math.sin(ang) * rad;
      const z = depthZ + (rnd() - 0.5) * 0.1;

      positions[cursor * 3] = x;
      positions[cursor * 3 + 1] = y;
      positions[cursor * 3 + 2] = z;

      // 真实累计弧长书写进度 [0, 1]
      strokeProgress[cursor] = Math.min(1, Math.max(0, (cumLen + t * segLen) / totalLen));
      cursor++;
    }
    cumLen += segLen;
  }

  return { positions, strokeProgress };
}

/**
 * 为 4,200 颗粒子生成居中悬浮的连笔手写「Blossom」三维目标坐标 + 真实累计弧长书写进度
 * - 100% 粒子严格分布于文字笔画本身（彻底移除外围杂点）
 * - 按笔画弧长与笔宽加权均匀分层采样，杜绝局部堆积或断裂
 */
export function buildBlossomWordData(
  count = 4200,
  opts: { scale?: number; centerY?: number; depthZ?: number } = {},
): BlossomWordParticleData {
  return sampleStrokesToParticles(BLOSSOM_STROKES, count, {
    scale: opts.scale ?? 1.02,
    centerY: opts.centerY ?? 0.14,
    depthZ: opts.depthZ ?? 0.32,
    xShift: -0.06,
    baseThick: 0.048,
    seed: 20261227,
  });
}

/**
 * 统一开场字形粒子入口：支持原版「Blossom」与双行连笔「To mummy and daddy」
 * 复用完全相同的 4,200 颗粒子几何体、五段渐变与果冻物理，零新增 Draw Call
 */
export function buildIntroWordData(
  introKey: IntroGlyphKey,
  count = 4200,
  opts: { scale?: number; centerY?: number; depthZ?: number } = {},
): BlossomWordParticleData {
  if (introKey === 'parents_en') {
    return sampleStrokesToParticles(PARENTS_EN_STROKES, count, {
      scale: opts.scale ?? 1.0,
      centerY: opts.centerY ?? 0.08,
      depthZ: opts.depthZ ?? 0.32,
      xShift: 0,
      baseThick: 0.042,
      seed: 20261228,
    });
  }
  if (introKey === 'for_you') {
    return sampleStrokesToParticles(FOR_YOU_STROKES, count, {
      scale: opts.scale ?? 1.02,
      centerY: opts.centerY ?? 0.14,
      depthZ: opts.depthZ ?? 0.32,
      xShift: 0,
      baseThick: 0.048,
      seed: 20261229,
    });
  }
  return buildBlossomWordData(count, opts);
}

/** 兼容旧调用签名：直接返回 4,200 颗 Blossom 文字目标坐标 */
export function buildHelloTextPositions(
  count = 4200,
  opts: { scale?: number; centerY?: number; depthZ?: number } = {},
): Float32Array {
  return buildBlossomWordData(count, opts).positions;
}

/* ============================================================================
 * 真实欠阻尼果冻弹簧物理引擎（Zero-GC，每帧直接更新 Float32Array 偏移缓冲）
 * - 阻尼比 ζ = c / (2 * sqrt(k * m)) ∈ [0.205, 0.26] < 1，保证划过后自然过冲并回弹晃动 2–3 次
 * - 邻域相干推力 + 切向拖拽 + 柔润 Z 轴鼓起，营造真实果冻手感
 * ============================================================================ */
export interface JellyPhysicsState {
  readonly count: number;
  readonly basePos: Float32Array;
  readonly offsets: Float32Array;
  readonly velocities: Float32Array;
  readonly stiffness: Float32Array;
  readonly damping: Float32Array;
  activeEnergy: number;
}

export interface JellyPointerImpulse {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius?: number;
  strength?: number;
}

export function createJellyPhysics(basePos: Float32Array): JellyPhysicsState {
  const count = Math.floor(basePos.length / 3);
  const offsets = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const stiffness = new Float32Array(count);
  const damping = new Float32Array(count);

  const rnd = mulberry32(990317);
  for (let i = 0; i < count; i++) {
    const k = 132 + rnd() * 66;
    const omega = Math.sqrt(k);
    const zeta = 0.205 + rnd() * 0.055;
    stiffness[i] = k;
    damping[i] = 2 * zeta * omega;
  }

  return {
    count,
    basePos,
    offsets,
    velocities,
    stiffness,
    damping,
    activeEnergy: 0,
  };
}

export function resetJellyPhysics(state: JellyPhysicsState): void {
  state.offsets.fill(0);
  state.velocities.fill(0);
  state.activeEnergy = 0;
}

/**
 * 推进一帧欠阻尼弹簧-阻尼物理（半隐式欧拉，支持大步长拆分以保证低帧率下 100% 数值稳定）
 * 返回 true 表示偏移缓冲发生有效变化需要上传 GPU
 */
export function stepJellyPhysics(
  state: JellyPhysicsState,
  dtRaw: number,
  pointer: JellyPointerImpulse,
): boolean {
  const dtTotal = Math.min(Math.max(dtRaw, 0), 0.05);
  if (dtTotal <= 0) return false;

  if (!pointer.active && state.activeEnergy < 1e-6) {
    return false;
  }

  const subSteps = dtTotal > 0.022 ? 2 : 1;
  const dt = dtTotal / subSteps;

  const { count, basePos, offsets, velocities, stiffness, damping } = state;
  const radius = pointer.radius ?? 0.88;
  const invRadSq = 1 / (radius * radius);
  const strength = pointer.strength ?? 1.0;
  const px = pointer.x;
  const py = pointer.y;
  const pvx = pointer.vx;
  const pvy = pointer.vy;
  const speed = Math.hypot(pvx, pvy);

  let energy = 0;

  for (let step = 0; step < subSteps; step++) {
    energy = 0;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      let ox = offsets[i3];
      let oy = offsets[i3 + 1];
      let oz = offsets[i3 + 2];

      let vx = velocities[i3];
      let vy = velocities[i3 + 1];
      let vz = velocities[i3 + 2];

      const k = stiffness[i];
      const c = damping[i];
      let ax = -k * ox - c * vx;
      let ay = -k * oy - c * vy;
      let az = -k * 1.15 * oz - c * vz;

      if (pointer.active) {
        const curX = basePos[i3] + ox;
        const curY = basePos[i3 + 1] + oy;
        const dx = curX - px;
        const dy = curY - py;
        const d2 = dx * dx + dy * dy;

        if (d2 < radius * radius * 2.4) {
          const w = Math.exp(-d2 * invRadSq * 1.55) * strength;
          const dist = Math.sqrt(d2) + 1e-4;
          const radialPush = (26.0 + Math.min(speed * 3.8, 34.0)) * w;
          ax += (dx / dist) * radialPush + pvx * w * 13.5;
          ay += (dy / dist) * radialPush + pvy * w * 13.5;
          az += (12.0 + Math.min(speed * 2.0, 16.0)) * w;
        }
      }

      vx += ax * dt;
      vy += ay * dt;
      vz += az * dt;

      ox += vx * dt;
      oy += vy * dt;
      oz += vz * dt;

      const magSq = ox * ox + oy * oy + oz * oz;
      if (magSq > 1.35 * 1.35) {
        const inv = 1.35 / Math.sqrt(magSq);
        ox *= inv;
        oy *= inv;
        oz *= inv;
        vx *= 0.72;
        vy *= 0.72;
        vz *= 0.72;
      }

      offsets[i3] = ox;
      offsets[i3 + 1] = oy;
      offsets[i3 + 2] = oz;
      velocities[i3] = vx;
      velocities[i3 + 1] = vy;
      velocities[i3 + 2] = vz;

      energy += magSq + (vx * vx + vy * vy + vz * vz) * 0.01;
    }
  }

  state.activeEnergy = energy / Math.max(count, 1);
  if (!pointer.active && state.activeEnergy < 1e-6) {
    offsets.fill(0);
    velocities.fill(0);
    state.activeEnergy = 0;
  }
  return true;
}
