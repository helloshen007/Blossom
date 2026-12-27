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

/**
 * 为 4,200 颗粒子生成居中悬浮的连笔手写「Blossom」三维目标坐标 + 真实累计弧长书写进度
 * - 100% 粒子严格分布于文字笔画本身（彻底移除外围杂点）
 * - 按笔画弧长与笔宽加权均匀分层采样，杜绝局部堆积或断裂
 */
export function buildBlossomWordData(
  count = 4200,
  opts: { scale?: number; centerY?: number; depthZ?: number } = {},
): BlossomWordParticleData {
  const scale = opts.scale ?? 1.02;
  const centerY = opts.centerY ?? 0.14;
  const depthZ = opts.depthZ ?? 0.32;
  const rnd = mulberry32(20261227);

  const lengths = BLOSSOM_STROKES.map((s) => approxSegmentLength(s, 32));
  const totalLen = lengths.reduce((acc, v) => acc + v, 0);

  // 按弧长 × 笔宽因子加权分配粒子数，让粗笔饱满、细连笔不堆积
  const weights = BLOSSOM_STROKES.map((s, idx) => lengths[idx] * (0.72 + 0.28 * ((s.thickness ?? 0.048) / 0.048)));
  const totalWeight = weights.reduce((acc, v) => acc + v, 0);

  const positions = new Float32Array(count * 3);
  const strokeProgress = new Float32Array(count);

  let cursor = 0;
  let cumLen = 0;

  for (let sIdx = 0; sIdx < BLOSSOM_STROKES.length; sIdx++) {
    const seg = BLOSSOM_STROKES[sIdx];
    const segLen = lengths[sIdx];
    const segCount =
      sIdx === BLOSSOM_STROKES.length - 1
        ? count - cursor
        : Math.max(24, Math.round((weights[sIdx] / totalWeight) * count));
    const thick = (seg.thickness ?? 0.048) * scale;

    for (let i = 0; i < segCount && cursor < count; i++) {
      // 分层抖动采样，保证沿笔画弧长均匀无断层
      const t = Math.min(1, Math.max(0, (i + 0.18 + rnd() * 0.64) / Math.max(segCount, 1)));
      const [bx, by] = evalCubic(seg, t);

      // 柔和饱满截面分布（中心偏密、边缘光滑）
      const ang = rnd() * Math.PI * 2;
      const rad = Math.pow(rnd(), 0.62) * thick;
      const x = (bx - 0.06) * scale + Math.cos(ang) * rad;
      const y = centerY + by * scale + Math.sin(ang) * rad;
      const z = depthZ + (rnd() - 0.5) * 0.10;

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
