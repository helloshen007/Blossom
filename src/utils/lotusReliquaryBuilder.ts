import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './procedural';
import { buildBlossomWordData } from './helloParticles';

const V = THREE.Vector3;
type Vec = THREE.Vector3;
const { sin, cos, tan, acos, PI } = Math;
const TAU = PI * 2;
const UP = new V(0, 1, 0);

// 与 lotusMetalFragment 严格对应的 7 级高等文明材质 ID
export const MAT_BASALT = 0;   // 风化黑曜玄武岩
export const MAT_GRAPHITE = 1; // 暗石墨机械深槽
export const MAT_IRIDIUM = 2;  // 拉丝暗铱钛合金
export const MAT_CERAMIC = 3;  // 磨砂灰青陶瓷
export const MAT_BRONZE = 4;   // 远古蚀刻青铜
export const MAT_GOLD = 5;     // 暖金微光能量导轨
export const MAT_ICE = 6;      // 冰青游标分度刻线

// 真实机械传动唯一参数真源（行星齿轮组 + 三丝杠 + 擒纵机构 + 万向节）
export const GEAR_MODULE = 0.024;
export const GEAR_SUN_Z = 18;
export const GEAR_PLANET_Z = 12;
export const GEAR_RING_Z = 42;
export const GEAR_ORBIT_R = 0.36; // (18 + 12) * 0.024 / 2 = (42 - 12) * 0.024 / 2
export const GEAR_RING_OUTER_R = 0.555;
export const GEAR_PLANE_Y = -1.22;
export const GEAR_THICK = 0.05;
export const PLANET_AZIMUTHS = [PI / 12, (3 * PI) / 4, (17 * PI) / 12] as const; // 15°, 135°, 255°
export const LEAD_SCREW_LENGTH = 0.65;
export const LEAD_SCREW_LEAD = 0.06;
export const LEAD_SCREW_BASE_Y = -1.20;
export const GIMBAL_CENTER_Y = 0.80;
export const GIMBAL_OUTER_R = 0.36;
export const GIMBAL_INNER_R = 0.29;
export const GIMBAL_SEED_SCALE = 0.38; // 保证尖端 ±0.258 严密容纳于内环内径 0.275 内，通过轴销物理相连

export interface LotusTierSpec {
  tier: 0 | 1 | 2;
  count: number;
  azimuthOffset: number;
  hingeR: number;
  hingeY: number;
  length: number;
  closedAngle: number;
  openAngle: number;
  /** 推拉连杆在花瓣局部坐标系中的耳座锚点 */
  lugLocal: [number, number, number];
  /** 推拉连杆在中央滑动驱动环上的锚点半径 */
  collarR: number;
}

export const LOTUS_TIERS: LotusTierSpec[] = [
  {
    tier: 0,
    count: 6,
    azimuthOffset: 0,
    hingeR: 1.08,
    hingeY: -0.36,
    length: 2.72,
    closedAngle: 0.0,
    openAngle: 1.15, // ~66°
    lugLocal: [0, 0.54, 0.23],
    collarR: 0.78,
  },
  {
    tier: 1,
    count: 6,
    azimuthOffset: PI / 6, // 交错 30°
    hingeR: 0.85,
    hingeY: -0.28,
    length: 2.28,
    closedAngle: 0.0,
    openAngle: 0.84, // ~48°
    lugLocal: [0, 0.45, 0.18],
    collarR: 0.61,
  },
  {
    tier: 2,
    count: 6,
    azimuthOffset: 0, // 再交错 30°
    hingeR: 0.63,
    hingeY: -0.20,
    length: 1.82,
    closedAngle: 0.0,
    openAngle: 0.50, // ~28.6°
    lugLocal: [0, 0.36, 0.14],
    collarR: 0.45,
  },
];

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / Math.max(e1 - e0, 1e-5), 0), 1);
  return t * t * (3 - 2 * t);
}

/** 统一规范化辅助函数：转为 non-indexed、剔除多余属性、补齐法线并注入常量 finish(mat, tone) */
function withFinish(raw: THREE.BufferGeometry, mat: number, tone = 1.0): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (raw.index) raw.dispose();
  else raw.dispose();

  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (g.getAttribute('uv')) {
    g.deleteAttribute('uv');
  }
  if (g.getAttribute('color')) {
    g.deleteAttribute('color');
  }

  const count = g.getAttribute('position').count;
  const finish = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    finish[i * 2] = mat;
    finish[i * 2 + 1] = tone;
  }
  g.setAttribute('finish', new THREE.BufferAttribute(finish, 2));
  return g;
}

/** 合并多个已统一属性的 BufferGeometry（空值立即抛错避免静默缺失） */
function mergeChecked(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) {
    throw new Error('[lotusReliquaryBuilder] mergeGeometries failed: mismatched attributes');
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 独立硬表面几何装配器（生成带倒角盖板、深凹缝、精密桁架与车削阶梯环的高密度遗迹网格）
 */
export class RelicYard {
  private vertices: number[] = [];
  private normals: number[] = [];
  private finishes: number[] = [];
  private indices: number[] = [];

  face(points: Vec[], mat: number, brightness = 1.0) {
    if (points.length < 3) return;
    const base = this.vertices.length / 3;
    const e1 = points[1].clone().sub(points[0]);
    const e2 = points[points.length - 1].clone().sub(points[0]);
    const n = e1.cross(e2);
    if (n.lengthSq() < 1e-13) return;
    n.normalize();

    for (const p of points) {
      this.vertices.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.finishes.push(mat, brightness);
    }
    for (let i = 2; i < points.length; i++) {
      this.indices.push(base, base + i - 1, base + i);
    }
  }

  /** 带真实斜切倒角与石墨暗槽立壁的装甲镶板（仅基座等局部硬结构使用，花瓣绝不使用） */
  plate(p: Vec[], h: number, bevel: number, mat: number, brightness = 1.0) {
    const [a, b, c, d] = p;
    const n = b.clone().sub(a).cross(d.clone().sub(a));
    if (n.lengthSq() < 1e-12) return;
    n.normalize();

    const top = p.map((v) => v.clone().addScaledVector(n, h));
    const shoulder = p.map((v) => v.clone().addScaledVector(n, Math.max(0, h - bevel)));
    const inset = top.map((v, i) => {
      const prev = top[(i + 3) % 4].clone().sub(v);
      const next = top[(i + 1) % 4].clone().sub(v);
      const fPrev = Math.min(0.24, bevel / Math.max(1e-3, prev.length()));
      const fNext = Math.min(0.24, bevel / Math.max(1e-3, next.length()));
      return v.clone().addScaledVector(prev, fPrev).addScaledVector(next, fNext);
    });

    if (Math.abs(c.clone().sub(a).dot(n)) > 0.08) {
      this.face([inset[0], inset[1], inset[2]], mat, brightness);
      this.face([inset[0], inset[2], inset[3]], mat, brightness);
    } else {
      this.face(inset, mat, brightness);
    }

    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([p[i], p[j], shoulder[j], shoulder[i]], MAT_GRAPHITE, brightness * 0.52);
      this.face([shoulder[i], shoulder[j], inset[j], inset[i]], mat, brightness * 1.18);
    }
  }

  /** 空间定向六面实体桁架梁 / 导轨 / 铰链耳板 */
  rail(a: Vec, b: Vec, width: number, height: number, mat: number, up = UP, brightness = 1.0) {
    const dir = b.clone().sub(a);
    if (dir.lengthSq() < 1e-10) return;
    dir.normalize();

    let x = up.clone().cross(dir);
    if (x.lengthSq() < 1e-6) {
      x = new V(1, 0, 0).cross(dir);
    }
    x.normalize().multiplyScalar(width * 0.5);
    const y = dir.clone().cross(x).normalize().multiplyScalar(height * 0.5);

    const p = [a.clone().sub(x), b.clone().sub(x), b.clone().add(x), a.clone().add(x)];
    const lo = p.map((v) => v.clone().sub(y));
    const hi = p.map((v) => v.clone().add(y));

    this.face(hi, mat, brightness);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([lo[i], lo[j], hi[j], hi[i]], mat, brightness * 0.80);
    }
    this.face([lo[3], lo[2], lo[1], lo[0]], mat, brightness * 0.68);
    this.face([lo[0], hi[0], hi[3], lo[3]], mat, brightness * 0.75);
    this.face([lo[1], lo[2], hi[2], hi[1]], mat, brightness * 0.75);
  }

  /** 车削旋转阶梯体（绕 Y 轴逆时针生成向外法线） */
  lathe(profile: [r: number, y: number, mat: number, tone?: number][], steps = 72, arcStart = 0, arcLen = TAU) {
    const pt = (ang: number, r: number, y: number) => new V(sin(ang) * r, y, cos(ang) * r);
    for (let i = 0; i < steps; i++) {
      const a0 = arcStart + (i / steps) * arcLen;
      const a1 = arcStart + ((i + 1) / steps) * arcLen;
      for (let k = 1; k < profile.length; k++) {
        const [r0, y0] = profile[k - 1];
        const [r1, y1, mat, tone] = profile[k];
        this.face([pt(a0, r0, y0), pt(a1, r0, y0), pt(a1, r1, y1), pt(a0, r1, y1)], mat, tone ?? 1.0);
      }
    }
  }

  finish(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('finish', new THREE.Float32BufferAttribute(this.finishes, 2));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }

  finishNonIndexed(): THREE.BufferGeometry {
    const indexed = this.finish();
    const out = indexed.toNonIndexed();
    indexed.dispose();
    return out;
  }
}

/* ============================================================================
 * 子系统 A：航天流线一体萼壳 (Monolithic Calyx Shroud)、12 段径向开槽铰链甲板、
 *           6 道窄长嵌入式检修狭缝、流线翼型承力肋与倒置钛金尖碑
 * ============================================================================ */
export function buildPedestalAndAltarGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const g = new RelicYard();

  // 1. 中央实体光学圣坛井 (r <= 0.28, y = -0.14 顶面，承托万向节支架立柱)
  g.lathe(
    [
      [0.002, -0.14, MAT_GRAPHITE, 0.85],
      [0.16, -0.14, MAT_GRAPHITE, 0.85],
      [0.20, -0.12, MAT_IRIDIUM, 0.96],
      [0.28, -0.12, MAT_BASALT, 0.90],
      [0.30, -0.52, MAT_GRAPHITE, 0.78],
      [0.12, -0.52, MAT_GRAPHITE, 0.82],
    ],
    48,
  );

  // 2. 12 分段径向开槽铰链甲板 (r = 0.32..1.20)，在 k*30° 留出半角 0.10 rad 推杆穿行槽
  //    配色克制：哑光碳硅黑 + 拉丝钛合金，剔除宽橙色环带，仅保留极细香槟金光学基准线
  const deckProfile: [r: number, y: number, mat: number, tone?: number][] = [
    [0.32, -0.52, MAT_GRAPHITE, 0.72],
    [0.32, -0.02, MAT_IRIDIUM, 0.92],
    [0.34, -0.02, MAT_BRONZE, 0.95],
    [0.46, -0.02, MAT_BASALT, 0.92],
    [0.52, -0.16, MAT_GRAPHITE, 0.78],
    // 内层铰链阶梯台 (r ~ 0.63, y = -0.20)
    [0.68, -0.18, MAT_IRIDIUM, 0.94],
    [0.72, -0.26, MAT_GRAPHITE, 0.85],
    // 中层铰链阶梯台 (r ~ 0.85, y = -0.28)
    [0.90, -0.26, MAT_BASALT, 0.94],
    [0.95, -0.34, MAT_IRIDIUM, 0.92],
    // 外层主萼冠边缘 (r ~ 1.16, y = -0.35..-0.56)
    [1.14, -0.35, MAT_BASALT, 0.96],
    [1.20, -0.41, MAT_IRIDIUM, 0.98],
    [1.20, -0.48, MAT_BASALT, 0.94],
    [1.15, -0.56, MAT_GRAPHITE, 0.78],
    [0.92, -0.60, MAT_GRAPHITE, 0.76],
    [0.86, -0.52, MAT_GRAPHITE, 0.74],
    [0.32, -0.52, MAT_GRAPHITE, 0.72],
  ];

  let sumR = 0;
  let sumY = 0;
  const nProf = deckProfile.length - 1;
  for (let p = 0; p < nProf; p++) {
    sumR += deckProfile[p][0];
    sumY += deckProfile[p][1];
  }
  const cR = sumR / nProf;
  const cY = sumY / nProf;

  const slotHalf = 0.10;
  const wedgePitch = PI / 6; // 30°
  for (let k = 0; k < 12; k++) {
    const arcStart = k * wedgePitch + slotHalf;
    const arcLen = wedgePitch - slotHalf * 2;
    const arcEnd = arcStart + arcLen;
    g.lathe(deckProfile, 6, arcStart, arcLen);

    const capCenter0 = new V(sin(arcStart) * cR, cY, cos(arcStart) * cR);
    const capCenter1 = new V(sin(arcEnd) * cR, cY, cos(arcEnd) * cR);
    for (let p = 1; p < deckProfile.length; p++) {
      const [r0, y0] = deckProfile[p - 1];
      const [r1, y1] = deckProfile[p];
      const a0 = new V(sin(arcStart) * r0, y0, cos(arcStart) * r0);
      const a1 = new V(sin(arcStart) * r1, y1, cos(arcStart) * r1);
      g.face([capCenter0, a1, a0], MAT_GRAPHITE, 0.58);

      const b0 = new V(sin(arcEnd) * r0, y0, cos(arcEnd) * r0);
      const b1 = new V(sin(arcEnd) * r1, y1, cos(arcEnd) * r1);
      g.face([capCenter1, b0, b1], MAT_GRAPHITE, 0.58);
    }
  }

  // 圣坛顶部精细光学分度刻线（跳过开槽区）
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const mod = ((a % wedgePitch) + wedgePitch) % wedgePitch;
    if (mod < slotHalf + 0.02 || mod > wedgePitch - slotHalf - 0.02) continue;
    const major = i % 6 === 0;
    const r0 = 0.36;
    const r1 = major ? 0.44 : 0.40;
    g.rail(
      new V(sin(a) * r0, -0.013, cos(a) * r0),
      new V(sin(a) * r1, -0.013, cos(a) * r1),
      major ? 0.011 : 0.006,
      0.007,
      major ? MAT_BRONZE : MAT_IRIDIUM,
      UP,
      0.92,
    );
  }

  // 3. 18 座双耳精密铰链支座 (拉丝钛双耳 + 抛光银钛主销)
  for (const spec of LOTUS_TIERS) {
    for (let k = 0; k < spec.count; k++) {
      const th = spec.azimuthOffset + (k / spec.count) * TAU;
      const radial = new V(sin(th), 0, cos(th));
      const tang = new V(cos(th), 0, -sin(th));
      const center = radial.clone().multiplyScalar(spec.hingeR).setY(spec.hingeY);

      const earSpacing = spec.tier === 0 ? 0.088 : spec.tier === 1 ? 0.072 : 0.056;
      for (const s of [-1, 1]) {
        const earBase = center
          .clone()
          .addScaledVector(tang, s * earSpacing)
          .addScaledVector(radial, -0.065)
          .add(new V(0, -0.075, 0));
        const earTop = center.clone().addScaledVector(tang, s * earSpacing).add(new V(0, 0.018, 0));
        g.rail(earBase, earTop, 0.026, 0.058, MAT_IRIDIUM, radial, 0.94);
      }
      g.rail(
        center.clone().addScaledVector(tang, -earSpacing * 1.24),
        center.clone().addScaledVector(tang, earSpacing * 1.24),
        0.022,
        0.022,
        MAT_CERAMIC,
        UP,
        1.0,
      );
    }
  }

  // 4. 航天级流线镂空萼壳 (Monolithic Calyx Shroud, y = -0.56..-1.44)：
  //    使用平滑样条插值 + THREE.LatheGeometry 平滑法线（彻底消除横纵多边形折面带！），
  //    在 15°+60k° 仅留出 6 道窄长嵌入式观察狭缝，将下部传动优雅收入暗腔退居幕后
  const shroudCurve2D = new THREE.SplineCurve([
    new THREE.Vector2(1.13, -0.56),
    new THREE.Vector2(1.15, -0.74),
    new THREE.Vector2(1.06, -0.98),
    new THREE.Vector2(0.88, -1.24),
    new THREE.Vector2(0.66, -1.42),
  ]);
  const outerPts2D = shroudCurve2D.getPoints(16);
  const wallT = 0.055;
  const innerPts2D = outerPts2D.map((p) => new THREE.Vector2(Math.max(p.x - wallT, 0.2), p.y)).reverse();
  const shroudClosed2D = [...outerPts2D, ...innerPts2D, outerPts2D[0].clone()];
  const sCR = 0.94;
  const sCY = -0.98;
  const slitHalf = 0.095; // 窄长精密狭缝半角 (~5.4°)

  for (let k = 0; k < 6; k++) {
    const slitCenter = (k / 6) * TAU + PI / 12; // 15°, 75°, 135°... 对准内部丝杠轴位
    const arcStart = slitCenter + slitHalf;
    const arcLen = PI / 3 - slitHalf * 2;
    const arcEnd = arcStart + arcLen;

    // 外壳与内腔分别以 LatheGeometry 生成平滑连续法线（注意 LatheGeometry 角度 0 为 +X，与 RelicYard +Z 相差 +PI/2）
    const outerLobe = new THREE.LatheGeometry(outerPts2D, 20, arcStart, arcLen);
    parts.push(withFinish(outerLobe, MAT_BASALT, 0.94));

    const innerLobe = new THREE.LatheGeometry(innerPts2D, 20, arcStart, arcLen);
    parts.push(withFinish(innerLobe, MAT_GRAPHITE, 0.56));

    // 狭缝两侧钛金倒角封壁（与 LatheGeometry 同坐标系：sin(a)*r, y, cos(a)*r）
    const sc0 = new V(sin(arcStart) * sCR, sCY, cos(arcStart) * sCR);
    const sc1 = new V(sin(arcEnd) * sCR, sCY, cos(arcEnd) * sCR);
    for (let p = 1; p < shroudClosed2D.length; p++) {
      const p0 = shroudClosed2D[p - 1];
      const p1 = shroudClosed2D[p];
      const a0 = new V(sin(arcStart) * p0.x, p0.y, cos(arcStart) * p0.x);
      const a1 = new V(sin(arcStart) * p1.x, p1.y, cos(arcStart) * p1.x);
      g.face([sc0, a1, a0], MAT_IRIDIUM, 0.86);

      const b0 = new V(sin(arcEnd) * p0.x, p0.y, cos(arcEnd) * p0.x);
      const b1 = new V(sin(arcEnd) * p1.x, p1.y, cos(arcEnd) * p1.x);
      g.face([sc1, b0, b1], MAT_IRIDIUM, 0.86);
    }

    // 6 道流线曲面钛金加强筋（取代粗重方棍飞扶壁！沿护甲正中 45°+60k° 顺滑收束至尖碑）
    const ribAz = slitCenter + PI / 6;
    const ribPts = [
      new V(sin(ribAz) * 1.17, -0.44, cos(ribAz) * 1.17),
      new V(sin(ribAz) * 1.19, -0.76, cos(ribAz) * 1.19),
      new V(sin(ribAz) * 1.07, -1.04, cos(ribAz) * 1.07),
      new V(sin(ribAz) * 0.86, -1.32, cos(ribAz) * 0.86),
      new V(sin(ribAz) * 0.56, -1.68, cos(ribAz) * 0.56),
      new V(sin(ribAz) * 0.24, -2.14, cos(ribAz) * 0.24),
    ];
    const ribCurve = new THREE.CatmullRomCurve3(ribPts);
    parts.push(withFinish(new THREE.TubeGeometry(ribCurve, 32, 0.026, 8, false), MAT_IRIDIUM, 0.96));
  }

  // 5. 行星齿轮座底盘环 (y = -1.26..-1.40) + 航天流线深色尖碑 (y <= -1.42，淘汰橙色大锥顶)
  g.lathe(
    [
      [0.12, -1.36, MAT_GRAPHITE, 0.72],
      [0.56, -1.36, MAT_GRAPHITE, 0.74],
      [0.56, -1.25, MAT_GRAPHITE, 0.78],
      [0.62, -1.25, MAT_IRIDIUM, 0.88],
      [0.62, -1.35, MAT_BASALT, 0.90],
      [0.66, -1.42, MAT_IRIDIUM, 0.94],
      [0.50, -1.68, MAT_BASALT, 0.92],
      [0.34, -1.96, MAT_BASALT, 0.90],
      [0.35, -2.01, MAT_IRIDIUM, 0.95],
      [0.18, -2.28, MAT_BASALT, 0.92],
      [0.055, -2.46, MAT_IRIDIUM, 0.96],
      [0.002, -2.54, MAT_CERAMIC, 1.0],
    ],
    72,
  );

  // 6. 中央精密导向轴柱 (r = 0.12, y = -0.52..-1.40)
  g.lathe(
    [
      [0.12, -0.52, MAT_GRAPHITE, 0.76],
      [0.12, -1.38, MAT_GRAPHITE, 0.80],
      [0.01, -1.40, MAT_BASALT, 0.80],
    ],
    36,
  );

  parts.push(g.finishNonIndexed());
  return mergeChecked(parts);
}

/* ============================================================================
 * 子系统 B：轴向滑动主驱动环 (Actuator Collar) —— 暗化阳极枪灰 + 3 座丝杠螺母凸台
 * ============================================================================ */
export function buildActuatorCollarGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const g = new RelicYard();

  g.lathe(
    [
      [0.128, -0.065, MAT_GRAPHITE, 0.70],
      [0.76, -0.065, MAT_GRAPHITE, 0.76],
      [0.79, -0.030, MAT_IRIDIUM, 0.88],
      [0.79, 0.030, MAT_IRIDIUM, 0.88],
      [0.76, 0.065, MAT_GRAPHITE, 0.78],
      [0.128, 0.065, MAT_GRAPHITE, 0.70],
    ],
    48,
  );

  // 18 座下连杆铰接耳叉（收窄至精密航天尺度）
  for (const spec of LOTUS_TIERS) {
    for (let k = 0; k < spec.count; k++) {
      const th = spec.azimuthOffset + (k / spec.count) * TAU;
      const rad = new V(sin(th), 0, cos(th));
      const p0 = rad.clone().multiplyScalar(spec.collarR - 0.035).setY(0.02);
      const p1 = rad.clone().multiplyScalar(spec.collarR + 0.028).setY(0.064);
      g.rail(p0, p1, 0.028, 0.034, MAT_IRIDIUM, UP, 0.92);
    }
  }
  parts.push(g.finishNonIndexed());

  // 3 座丝杠滚珠螺母凸台 (15°, 135°, 255°, r = 0.36；高 0.13 确保满行程上下轴承均具正净空零干涉)
  for (const phi of PLANET_AZIMUTHS) {
    const nut = new THREE.CylinderGeometry(0.042, 0.042, 0.13, 16);
    nut.translate(sin(phi) * GEAR_ORBIT_R, 0.0, cos(phi) * GEAR_ORBIT_R);
    parts.push(withFinish(nut, MAT_IRIDIUM, 0.92));

    const cap = new THREE.CylinderGeometry(0.048, 0.048, 0.020, 16);
    cap.translate(sin(phi) * GEAR_ORBIT_R, -0.055, cos(phi) * GEAR_ORBIT_R);
    parts.push(withFinish(cap, MAT_BRONZE, 0.92));
  }

  return mergeChecked(parts);
}

/* ============================================================================
 * 子系统 M：真实机械传动几何体（渐开线行星齿轮组、螺旋丝杠、两段式液压杆、擒纵机构、万向节）
 * ============================================================================ */

/** 压力角 20° 的真实渐开线直齿轮（齿顶中心位于 2D 角度 θ = 0，绕 +Y 轴居中挤出） */
export function buildSpurGear(
  z: number,
  m: number,
  thick: number,
  holeR: number,
  mat: number,
  tone = 1.0,
): THREE.BufferGeometry {
  const alpha = (20 * PI) / 180;
  const invAlpha = tan(alpha) - alpha;
  const rp = (m * z) / 2;
  const rb = rp * cos(alpha);
  const ra = rp + m;
  const rf = Math.max(rp - 1.25 * m, holeR + 0.012);
  const psiB = PI / (2 * z) + invAlpha;
  const pitch = TAU / z;
  const invAt = (r: number) => {
    const t = Math.acos(Math.min(Math.max(rb / Math.max(r, rb), 0), 1));
    return tan(t) - t;
  };
  const rStart = Math.max(rb, rf);

  const shape = new THREE.Shape();
  const SAMPLES = 8;

  for (let i = 0; i < z; i++) {
    const center = i * pitch;
    const flankHalfStart = psiB - invAt(rStart);
    const flankHalfTip = psiB - invAt(ra);
    const rootAngleStart = center - Math.min(pitch * 0.44, flankHalfStart + 0.015);
    const rootAngleEnd = center + Math.min(pitch * 0.44, flankHalfStart + 0.015);

    // 齿根圆起点
    const rx0 = cos(rootAngleStart) * rf;
    const ry0 = sin(rootAngleStart) * rf;
    if (i === 0) shape.moveTo(rx0, ry0);
    else shape.lineTo(rx0, ry0);

    // 上升渐开线齿廓（-θ 侧）
    for (let s = 0; s <= SAMPLES; s++) {
      const r = rStart + ((ra - rStart) * s) / SAMPLES;
      const a = center - (psiB - invAt(r));
      shape.lineTo(cos(a) * r, sin(a) * r);
    }

    // 齿顶圆弧
    const tipMid = center;
    shape.lineTo(cos(tipMid) * ra, sin(tipMid) * ra);
    shape.lineTo(cos(center + flankHalfTip) * ra, sin(center + flankHalfTip) * ra);

    // 下降渐开线齿廓（+θ 侧）
    for (let s = SAMPLES; s >= 0; s--) {
      const r = rStart + ((ra - rStart) * s) / SAMPLES;
      const a = center + (psiB - invAt(r));
      shape.lineTo(cos(a) * r, sin(a) * r);
    }

    // 齿根圆弧收尾
    shape.lineTo(cos(rootAngleEnd) * rf, sin(rootAngleEnd) * rf);
  }
  shape.closePath();

  if (holeR > 0.002) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, holeR, 0, TAU, true);
    shape.holes.push(hole);
  }

  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(thick - 0.008, 0.008),
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 4,
  });
  raw.translate(0, 0, -(Math.max(thick - 0.008, 0.008)) * 0.5);
  raw.rotateX(-PI / 2);
  return withFinish(raw, mat, tone);
}

/** 压力角 20° 的内啮合齿圈（内向齿尖中心位于 θ = 0，绕 +Y 轴居中挤出） */
export function buildRingGear(
  z: number,
  m: number,
  thick: number,
  outerR: number,
  mat: number,
  tone = 1.0,
): THREE.BufferGeometry {
  const alpha = (20 * PI) / 180;
  const invAlpha = tan(alpha) - alpha;
  const rp = (m * z) / 2;
  const rb = rp * cos(alpha);
  const raHole = rp - m;        // 内齿齿顶圆（更小）
  const rfHole = rp + 1.25 * m; // 内齿齿根圆（更大）
  const rStart = Math.max(rb, raHole);
  const pitch = TAU / z;
  const invAt = (r: number) => {
    const t = acos(Math.min(Math.max(rb / Math.max(r, rb), 0), 1));
    return tan(t) - t;
  };
  // 内齿与外齿互补：半径越大齿越宽
  const halfTooth = (r: number) => PI / (2 * z) + (invAt(r) - invAlpha);

  const outer = new THREE.Shape();
  outer.absarc(0, 0, outerR, 0, TAU, false);

  const inner = new THREE.Path();
  const SAMPLES = 6;
  for (let i = 0; i < z; i++) {
    const center = i * pitch;
    const hRoot = Math.min(pitch * 0.44, halfTooth(rfHole) + 0.01);
    const hTip = Math.max(0.002, halfTooth(raHole));

    const rx0 = cos(center - hRoot) * rfHole;
    const ry0 = sin(center - hRoot) * rfHole;
    if (i === 0) inner.moveTo(rx0, ry0);
    else inner.lineTo(rx0, ry0);

    // 从齿根向内齿顶过渡（-θ 侧）
    for (let s = 0; s <= SAMPLES; s++) {
      const r = rfHole - ((rfHole - rStart) * s) / SAMPLES;
      const a = center - Math.max(0.002, halfTooth(r));
      inner.lineTo(cos(a) * r, sin(a) * r);
    }

    // 内齿齿顶
    inner.lineTo(cos(center - hTip) * raHole, sin(center - hTip) * raHole);
    inner.lineTo(cos(center) * raHole, sin(center) * raHole);
    inner.lineTo(cos(center + hTip) * raHole, sin(center + hTip) * raHole);

    // 从内齿顶退回齿根（+θ 侧）
    for (let s = SAMPLES; s >= 0; s--) {
      const r = rfHole - ((rfHole - rStart) * s) / SAMPLES;
      const a = center + Math.max(0.002, halfTooth(r));
      inner.lineTo(cos(a) * r, sin(a) * r);
    }

    inner.lineTo(cos(center + hRoot) * rfHole, sin(center + hRoot) * rfHole);
  }
  inner.closePath();
  outer.holes.push(inner);

  const raw = new THREE.ExtrudeGeometry(outer, {
    depth: Math.max(thick - 0.008, 0.008),
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 4,
  });
  raw.translate(0, 0, -(Math.max(thick - 0.008, 0.008)) * 0.5);
  raw.rotateX(-PI / 2);
  return withFinish(raw, mat, tone);
}

/** 螺旋传动丝杠（原点位于底端，沿 +Y 轴向上延伸 length） */
export function buildLeadScrew(length = LEAD_SCREW_LENGTH, lead = LEAD_SCREW_LEAD): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const core = new THREE.CylinderGeometry(0.018, 0.018, length, 16);
  core.translate(0, length * 0.5, 0);
  parts.push(withFinish(core, MAT_IRIDIUM, 0.94));

  const turns = length / lead;
  const pts: Vec[] = [];
  const totalPts = Math.ceil(turns * 16);
  for (let i = 0; i <= totalPts; i++) {
    const t = i / totalPts;
    const th = t * turns * TAU;
    const y = Math.min(Math.max(t * length, 0.02), length - 0.02);
    pts.push(new V(cos(th) * 0.022, y, sin(th) * 0.022));
  }
  const helixCurve = new THREE.CatmullRomCurve3(pts);
  const thread = new THREE.TubeGeometry(helixCurve, Math.round(turns * 24), 0.0055, 6, false);
  parts.push(withFinish(thread, MAT_IRIDIUM, 0.94));

  // 两端精密轴承轴环
  for (const y of [0.015, length - 0.015]) {
    const collar = new THREE.CylinderGeometry(0.036, 0.036, 0.026, 18);
    collar.translate(0, y, 0);
    parts.push(withFinish(collar, MAT_GRAPHITE, 0.92));
  }

  return mergeChecked(parts);
}

/** 纤细航天级两段式不缩放液压套筒 + 活塞芯杆（外缸从 y=0 沿 +Y 伸至 cylLen；活塞从 y=0 沿 -Y 伸至 -pistonLen） */
export function buildHydraulicCylinderGeos(
  cylLen: number,
  pistonLen: number,
): { outerGeo: THREE.BufferGeometry; pistonGeo: THREE.BufferGeometry } {
  const rOut = 0.022;
  const rIn = 0.013;
  const barrelProfile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(rOut * 0.92, 0),
    new THREE.Vector2(rOut, 0.016),
    new THREE.Vector2(rOut, Math.max(0.05, cylLen - 0.036)),
    new THREE.Vector2(rIn, Math.max(0.05, cylLen - 0.036)),
    new THREE.Vector2(rIn, 0.024),
    new THREE.Vector2(0.001, 0.024),
  ];
  const outerParts: THREE.BufferGeometry[] = [
    withFinish(new THREE.LatheGeometry(barrelProfile, 16), MAT_GRAPHITE, 0.86),
  ];

  // 顶部拉丝钛合金密封锁紧箍
  const gland = new THREE.LatheGeometry(
    [
      new THREE.Vector2(rIn - 0.001, Math.max(0.036, cylLen - 0.048)),
      new THREE.Vector2(rOut + 0.004, Math.max(0.036, cylLen - 0.048)),
      new THREE.Vector2(rOut + 0.004, cylLen),
      new THREE.Vector2(rIn - 0.001, cylLen),
      new THREE.Vector2(rIn - 0.001, Math.max(0.036, cylLen - 0.048)),
    ],
    16,
  );
  outerParts.push(withFinish(gland, MAT_IRIDIUM, 0.98));

  const baseEye = new THREE.CylinderGeometry(0.019, 0.019, 0.038, 12);
  baseEye.rotateZ(PI / 2);
  outerParts.push(withFinish(baseEye, MAT_IRIDIUM, 0.94));

  const pistonParts: THREE.BufferGeometry[] = [];
  const rod = new THREE.CylinderGeometry(0.011, 0.011, pistonLen, 14);
  rod.translate(0, -pistonLen * 0.5, 0);
  pistonParts.push(withFinish(rod, MAT_CERAMIC, 1.0));

  const eyeRing = new THREE.CylinderGeometry(0.019, 0.019, 0.034, 12);
  eyeRing.rotateZ(PI / 2);
  pistonParts.push(withFinish(eyeRing, MAT_IRIDIUM, 0.96));

  return {
    outerGeo: mergeChecked(outerParts),
    pistonGeo: mergeChecked(pistonParts),
  };
}

/** 万向节 U 形承托叉架（局部原点在球心 y=0.80；立柱底端 y=-0.94 锚入圣坛井底 y=-0.14） */
export function buildGimbalYoke(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crossY = -0.44; // world y = 0.36，避让外环倾斜摆动
  const colBotY = -0.94; // world y = -0.14，无缝落座圣坛井底

  // 中央承托立柱
  const colLen = crossY - colBotY;
  const col = new THREE.CylinderGeometry(0.068, 0.076, colLen, 20);
  col.translate(0, colBotY + colLen * 0.5, 0);
  parts.push(withFinish(col, MAT_IRIDIUM, 0.95));

  // 底端青铜法兰基座
  const flange = new THREE.CylinderGeometry(0.115, 0.125, 0.048, 24);
  flange.translate(0, colBotY + 0.024, 0);
  parts.push(withFinish(flange, MAT_BRONZE, 1.0));

  // 水平横梁 (±0.42) + 两侧竖臂 (0.04×0.06) + X 轴轴承毂
  const yard = new RelicYard();
  yard.rail(new V(-0.42, crossY, 0), new V(0.42, crossY, 0), 0.056, 0.062, MAT_IRIDIUM, UP, 0.96);
  for (const s of [-1, 1]) {
    yard.rail(new V(s * 0.42, crossY - 0.02, 0), new V(s * 0.42, 0.02, 0), 0.04, 0.06, MAT_IRIDIUM, new V(s, 0, 0), 0.96);
    yard.rail(new V(s * 0.42, crossY + 0.02, 0), new V(s * 0.30, crossY - 0.05, 0), 0.024, 0.032, MAT_BRONZE, UP, 0.95);
  }
  parts.push(yard.finishNonIndexed());

  for (const s of [-1, 1]) {
    const hub = new THREE.CylinderGeometry(0.035, 0.035, 0.072, 18);
    hub.rotateZ(PI / 2);
    hub.translate(s * 0.42, 0, 0);
    parts.push(withFinish(hub, MAT_BRONZE, 1.04));

    // X 轴实体枢轴销，物理连接支架与外环 (±0.42 -> ±0.36)
    const pin = new THREE.CylinderGeometry(0.016, 0.016, 0.09, 14);
    pin.rotateZ(PI / 2);
    pin.translate(s * 0.388, 0, 0);
    parts.push(withFinish(pin, MAT_IRIDIUM, 1.02));
  }

  return mergeChecked(parts);
}

/** 光滑矩形截面万向节环（默认置于 XZ 平面，截面 0.03×0.04） */
export function buildGimbalRing(
  r: number,
  options: { isOuter: boolean },
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfW = 0.015; // 径向宽 0.03
  const halfH = 0.020; // 轴向厚 0.04
  const profile = [
    new THREE.Vector2(r - halfW, -halfH),
    new THREE.Vector2(r + halfW, -halfH),
    new THREE.Vector2(r + halfW, halfH),
    new THREE.Vector2(r - halfW, halfH),
    new THREE.Vector2(r - halfW, -halfH),
  ];
  const ring = new THREE.LatheGeometry(profile, 72);
  parts.push(withFinish(ring, options.isOuter ? MAT_IRIDIUM : MAT_BRONZE, 0.98));

  const yard = new RelicYard();
  if (options.isOuter) {
    // 外环 ≤48 枚内凹分度刻线（点缀而非浮夸齿轮外齿）
    for (let i = 0; i < 48; i++) {
      if (i % 12 === 0) continue; // 预留 X/Z 轴承位
      const a = (i / 48) * TAU;
      const major = i % 4 === 0;
      const p0 = new V(sin(a) * (r + 0.011), halfH + 0.002, cos(a) * (r + 0.011));
      const p1 = new V(sin(a) * (r - (major ? 0.013 : 0.007)), halfH + 0.002, cos(a) * (r - (major ? 0.013 : 0.007)));
      yard.rail(p0, p1, major ? 0.007 : 0.004, 0.004, major ? MAT_GOLD : MAT_BRONZE, UP, 0.95);
    }
    parts.push(yard.finishNonIndexed());

    // Z 轴向内轴承毂与连接内环的物理轴销 (±0.36 -> ±0.29)
    for (const s of [-1, 1]) {
      const hub = new THREE.CylinderGeometry(0.026, 0.026, 0.056, 16);
      hub.rotateX(PI / 2);
      hub.translate(0, 0, s * r);
      parts.push(withFinish(hub, MAT_BRONZE, 1.04));

      const pin = new THREE.CylinderGeometry(0.013, 0.013, 0.088, 12);
      pin.rotateX(PI / 2);
      pin.translate(0, 0, s * ((GIMBAL_OUTER_R + GIMBAL_INNER_R) * 0.5));
      parts.push(withFinish(pin, MAT_IRIDIUM, 1.0));
    }
  } else {
    // 内环置于 YZ 平面（与外环的 Z 轴枢销垂直正交！），携带 Y 轴向内枢轴销连接圣核两极
    const innerRing = parts.pop()!;
    innerRing.rotateZ(PI / 2);
    parts.push(innerRing);

    for (const s of [-1, 1]) {
      // Z 轴外耳轴承毂（接收来自外环的 Z 轴销）
      const zHub = new THREE.CylinderGeometry(0.024, 0.024, 0.048, 14);
      zHub.rotateX(PI / 2);
      zHub.translate(0, 0, s * r);
      parts.push(withFinish(zHub, MAT_IRIDIUM, 1.0));

      // Y 轴内销（连接内环顶部/底部 ±0.29 与圣核极尖 ±0.258）
      const yHub = new THREE.CylinderGeometry(0.022, 0.022, 0.044, 14);
      yHub.translate(0, s * r, 0);
      parts.push(withFinish(yHub, MAT_IRIDIUM, 1.0));

      const yPin = new THREE.CylinderGeometry(0.010, 0.010, 0.052, 12);
      yPin.translate(0, s * (r - 0.022), 0);
      parts.push(withFinish(yPin, MAT_GOLD, 1.05));
    }
  }

  return mergeChecked(parts);
}

/* ============================================================================
 * 子系统 C/D/E：外、中、内三层共 18 枚“一体成型曲面装甲 + 连续折光冰晶”复合花瓣
 * 彻底移除积木式 plate() 与折线分段 rail() 龙骨/边框！
 * ============================================================================ */

interface PetalStation {
  s: number;
  y: number;
  zCenter: number;
  rAxis: number;
  halfW: number;
  armorThick: number;
  crystalThick: number;
}

function computePetalSpine(spec: LotusTierSpec, rows: number): PetalStation[] {
  const out: PetalStation[] = [];
  const L = spec.length;
  const Rh = spec.hingeR;
  const tan30 = Math.tan(PI / 6); // 0.57735

  for (let i = 0; i < rows; i++) {
    const s = i / (rows - 1);
    const y = s * L;

    // 闭合拱形曲线：下段微向外鼓出饱满腹腔，上段优雅内收于顶点汇聚成哥特尖拱 (rAxis -> 0.03)
    const belly = sin(Math.pow(s, 0.75) * PI) * (spec.tier === 0 ? 0.25 : spec.tier === 1 ? 0.19 : 0.13);
    const converge = Math.pow(s, 1.52) * (Rh - 0.032);
    const zCenter = belly - converge;
    const rAxis = Math.max(Rh + zCenter, 0.032);

    // 闭合态六瓣严丝合缝宽度包络（外层留 1.6% 极细呼吸光缝，中内层略窄以保证层间零穿插）
    const widthScale = spec.tier === 0 ? 0.984 : spec.tier === 1 ? 0.88 : 0.76;
    const baseTaper = smoothstep(0.0, 0.09, s + 0.025);
    const tipTaper = 1.0 - 0.65 * Math.pow(smoothstep(0.86, 1.0, s), 1.6);
    const halfW = rAxis * tan30 * widthScale * baseTaper * tipTaper;

    const env = sin(Math.pow(s, 0.7) * PI) * 0.75 + 0.25 * (1.0 - s);
    const armorThick = (spec.tier === 0 ? 0.072 : spec.tier === 1 ? 0.046 : 0.030) * env;
    const crystalThick = (spec.tier === 0 ? 0.064 : spec.tier === 1 ? 0.056 : 0.048) * env;

    out.push({ s, y, zCenter, rAxis, halfW, armorThick, crystalThick });
  }
  return out;
}

/** 计算花瓣横截面上归一化横坐标 u ∈ [-1, +1] 处的三维点（随圆周曲率自然内弯成拱瓦状） */
function evalPetalSurface(st: PetalStation, u: number, zOffset: number): Vec {
  const x = u * st.halfW;
  const archDrop = st.rAxis * (1.0 - Math.cos(u * (PI / 6) * 0.92));
  const z = st.zCenter - archDrop + zOffset;
  return new V(x, st.y, z);
}

/** 一体成型平滑闭合壳体构建器（焊接顶点 -> 平滑法线 -> 拆分为独立三角面 -> 按面赋予常量材质 ID，绝不跨三角插值 ID！） */
function buildTier0MonocoqueShell(spec: LotusTierSpec): THREE.BufferGeometry {
  const ROWS = 64;
  const COLS = 40;
  const LIP_SEGS = 6;
  const spine = computePetalSpine(spec, ROWS);

  // 截面环参数化点数：outer (COLS+1) + right lip (LIP_SEGS-1) + inner (COLS+1) + left lip (LIP_SEGS-1)
  const outerCount = COLS + 1;
  const lipMidCount = LIP_SEGS - 1;
  const ringCount = outerCount + lipMidCount + outerCount + lipMidCount;

  const positions: number[] = [];
  const indices: number[] = [];
  const metaRegion: number[] = []; // 0=outer, 1=spine, 2=lip, 3=inner
  const metaRow: number[] = [];
  const metaAbsU: number[] = [];

  const outerZOff = (st: PetalStation, u: number) =>
    st.armorThick * (1.0 - 0.35 * u * u)
    + 0.030 * (1.0 - 0.6 * st.s) * Math.exp(-Math.pow(u / 0.10, 2))
    - 0.010 * Math.exp(-Math.pow((Math.abs(u) - 0.22) / 0.06, 2));

  for (let r = 0; r < ROWS; r++) {
    const st = spine[r];
    const zInConst = -0.35 * st.crystalThick;

    // 1) 外甲曲面 u: -1 -> +1
    for (let c = 0; c <= COLS; c++) {
      const u = -1 + (2 * c) / COLS;
      const p = evalPetalSurface(st, u, outerZOff(st, u));
      positions.push(p.x, p.y, p.z);
      metaRegion.push(Math.abs(u) < 0.06 ? 1 : 0);
      metaRow.push(r);
      metaAbsU.push(Math.abs(u));
    }

    // 2) 右侧圆弧卷边倒角 (u = +1, 半圆从外沿绕至内沿)
    const zOutR = outerZOff(st, 1.0);
    const zMidR = 0.5 * (zOutR + zInConst);
    const radR = Math.max(0.5 * (zOutR - zInConst), 0.004);
    for (let l = 1; l < LIP_SEGS; l++) {
      const ang = (l / LIP_SEGS) * PI; // 0(外) -> PI(内)
      const p = evalPetalSurface(st, 1.0, zMidR + cos(ang) * radR);
      p.x += sin(ang) * radR * 0.85;
      positions.push(p.x, p.y, p.z);
      metaRegion.push(2);
      metaRow.push(r);
      metaAbsU.push(1.0);
    }

    // 3) 内壁曲面 u: +1 -> -1
    for (let c = COLS; c >= 0; c--) {
      const u = -1 + (2 * c) / COLS;
      const p = evalPetalSurface(st, u, zInConst);
      positions.push(p.x, p.y, p.z);
      metaRegion.push(3);
      metaRow.push(r);
      metaAbsU.push(Math.abs(u));
    }

    // 4) 左侧圆弧卷边倒角 (u = -1, 半圆从内沿绕至外沿)
    const zOutL = outerZOff(st, -1.0);
    const zMidL = 0.5 * (zOutL + zInConst);
    const radL = Math.max(0.5 * (zOutL - zInConst), 0.004);
    for (let l = 1; l < LIP_SEGS; l++) {
      const ang = PI + (l / LIP_SEGS) * PI; // PI(内) -> 2*PI(外)
      const p = evalPetalSurface(st, -1.0, zMidL + cos(ang) * radL);
      p.x += sin(ang) * radL * 0.85;
      positions.push(p.x, p.y, p.z);
      metaRegion.push(2);
      metaRow.push(r);
      metaAbsU.push(1.0);
    }
  }

  for (let r = 0; r < ROWS - 1; r++) {
    const base0 = r * ringCount;
    const base1 = (r + 1) * ringCount;
    for (let j = 0; j < ringCount; j++) {
      const jNext = (j + 1) % ringCount;
      const a = base0 + j;
      const b = base0 + jNext;
      const c = base1 + jNext;
      const d = base1 + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // 水密封闭底端 (r = 0) 与顶端 (r = ROWS - 1)
  const addEndCap = (rowIdx: number, isTop: boolean) => {
    const base = rowIdx * ringCount;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < ringCount; j++) {
      cx += positions[(base + j) * 3];
      cy += positions[(base + j) * 3 + 1];
      cz += positions[(base + j) * 3 + 2];
    }
    cx /= ringCount;
    cy /= ringCount;
    cz /= ringCount;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    metaRegion.push(2);
    metaRow.push(rowIdx);
    metaAbsU.push(0);

    for (let j = 0; j < ringCount; j++) {
      const jNext = (j + 1) % ringCount;
      if (isTop) indices.push(centerIdx, base + j, base + jNext);
      else indices.push(centerIdx, base + jNext, base + j);
    }
  };
  addEndCap(0, false);
  addEndCap(ROWS - 1, true);

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setIndex(indices);
  indexed.computeVertexNormals();

  // 拆分为独立三角面，按面赋常量材质 ID（杜绝三角形内部插值出错误材质编号）
  const idxArr = indexed.getIndex()!;
  const posAttr = indexed.getAttribute('position');
  const normAttr = indexed.getAttribute('normal');
  const triCount = idxArr.count / 3;
  const outPos = new Float32Array(idxArr.count * 3);
  const outNorm = new Float32Array(idxArr.count * 3);
  const outFinish = new Float32Array(idxArr.count * 2);

  const seamRow1 = Math.round(0.33 * (ROWS - 1));
  const seamRow2 = Math.round(0.66 * (ROWS - 1));

  for (let t = 0; t < triCount; t++) {
    const i0 = idxArr.getX(t * 3);
    const i1 = idxArr.getX(t * 3 + 1);
    const i2 = idxArr.getX(t * 3 + 2);

    const r0 = metaRegion[i0];
    const r1 = metaRegion[i1];
    const r2 = metaRegion[i2];
    const avgRow = (metaRow[i0] + metaRow[i1] + metaRow[i2]) / 3;
    const avgAbsU = (metaAbsU[i0] + metaAbsU[i1] + metaAbsU[i2]) / 3;

    let mat = MAT_BASALT;
    let tone = 0.95;

    if (r0 === 3 && r1 === 3 && r2 === 3) {
      mat = MAT_GRAPHITE;
      tone = 0.60;
    } else if (r0 === 2 || r1 === 2 || r2 === 2) {
      mat = MAT_IRIDIUM;
      tone = 1.0;
    } else if (
      (Math.abs(avgRow - seamRow1) < 0.7 || Math.abs(avgRow - seamRow2) < 0.7) &&
      (r0 === 0 || r1 === 0 || r2 === 0 || r0 === 1 || r1 === 1 || r2 === 1)
    ) {
      // 齐平工艺分型暗缝（仅 1 行三角面，不凸起不阶梯）
      mat = MAT_GRAPHITE;
      tone = 0.45;
    } else if (avgAbsU < 0.06) {
      mat = MAT_IRIDIUM;
      tone = 1.02;
    }

    const triIds = [i0, i1, i2];
    for (let k = 0; k < 3; k++) {
      const src = triIds[k];
      const dst = t * 3 + k;
      outPos[dst * 3] = posAttr.getX(src);
      outPos[dst * 3 + 1] = posAttr.getY(src);
      outPos[dst * 3 + 2] = posAttr.getZ(src);
      outNorm[dst * 3] = normAttr.getX(src);
      outNorm[dst * 3 + 1] = normAttr.getY(src);
      outNorm[dst * 3 + 2] = normAttr.getZ(src);
      outFinish[dst * 2] = mat;
      outFinish[dst * 2 + 1] = tone;
    }
  }

  indexed.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  out.setAttribute('finish', new THREE.BufferAttribute(outFinish, 2));
  return out;
}

/** 连续光滑的 Tier 2 底部青铜包覆萼托 (s ∈ [0, 0.28]) */
function buildTier2CalyxShell(spec: LotusTierSpec): THREE.BufferGeometry {
  const ROWS = 18;
  const COLS = 20;
  const fullSpine = computePetalSpine(spec, 64);
  const subSpine: PetalStation[] = [];
  for (let i = 0; i < ROWS; i++) {
    const idx = Math.round((i / (ROWS - 1)) * 18); // ~0.28 * 63 = 18
    subSpine.push(fullSpine[idx]);
  }

  const pos: number[] = [];
  const idx: number[] = [];
  const stride = COLS + 1;

  for (let r = 0; r < ROWS; r++) {
    const st = subSpine[r];
    for (let c = 0; c <= COLS; c++) {
      const u = -0.94 + (1.88 * c) / COLS;
      const pOut = evalPetalSurface(st, u, st.armorThick * 0.68);
      pos.push(pOut.x, pOut.y, pOut.z);
    }
  }
  const innerOffset = pos.length / 3;
  for (let r = 0; r < ROWS; r++) {
    const st = subSpine[r];
    for (let c = 0; c <= COLS; c++) {
      const u = -0.94 + (1.88 * c) / COLS;
      const pIn = evalPetalSurface(st, u, -st.crystalThick * 0.28);
      pos.push(pIn.x, pIn.y, pIn.z);
    }
  }

  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      idx.push(a, b, e, a, e, d);

      const ia = innerOffset + a;
      const ib = innerOffset + b;
      const id = innerOffset + d;
      const ie = innerOffset + e;
      idx.push(ib, ia, id, ib, id, ie);
    }
  }
  // 封闭上沿与左右边
  for (let c = 0; c < COLS; c++) {
    const topO0 = (ROWS - 1) * stride + c;
    const topO1 = topO0 + 1;
    const topI0 = innerOffset + topO0;
    const topI1 = innerOffset + topO1;
    idx.push(topO0, topO1, topI1, topO0, topI1, topI0);
  }
  for (let r = 0; r < ROWS - 1; r++) {
    const lO0 = r * stride;
    const lO1 = (r + 1) * stride;
    const lI0 = innerOffset + lO0;
    const lI1 = innerOffset + lO1;
    idx.push(lI0, lO0, lO1, lI0, lO1, lI1);

    const rO0 = r * stride + COLS;
    const rO1 = (r + 1) * stride + COLS;
    const rI0 = innerOffset + rO0;
    const rI1 = innerOffset + rO1;
    idx.push(rO0, rI0, rI1, rO0, rI1, rO1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return withFinish(g, MAT_IRIDIUM, 0.96);
}

export function buildPetalTierGeometries(tier: 0 | 1 | 2): {
  armorGeo: THREE.BufferGeometry;
  crystalGeo: THREE.BufferGeometry;
} {
  const spec = LOTUS_TIERS[tier];
  const armorParts: THREE.BufferGeometry[] = [];

  /* ---------------- 1. 一体成型硬表面装甲 / 连续曲面管框 + 鹅颈连杆耳座 ---------------- */
  if (tier === 0) {
    armorParts.push(buildTier0MonocoqueShell(spec));
    // 在两条齐平工艺分型线沿线嵌入航天级齐平沉头银钛紧固件（中观尺度工程细节）
    const rivetSpine = computePetalSpine(spec, 64);
    const qRiv = new THREE.Quaternion();
    const zAxis = new V(0, 0, 1);
    for (const sFrac of [0.33, 0.66]) {
      const idx = Math.round(sFrac * (rivetSpine.length - 1));
      const st = rivetSpine[idx];
      const stNext = rivetSpine[Math.min(idx + 1, rivetSpine.length - 1)];
      for (const u of [-0.62, -0.34, 0.34, 0.62]) {
        const zOff = st.armorThick * (1.0 - 0.35 * u * u) - 0.010 * Math.exp(-Math.pow((Math.abs(u) - 0.22) / 0.06, 2));
        const p = evalPetalSurface(st, u, zOff + 0.002);
        const pU = evalPetalSurface(st, u + 0.04, zOff + 0.002).sub(p);
        const pV = evalPetalSurface(stNext, u, zOff + 0.002).sub(p);
        const nSurf = pU.cross(pV).normalize();
        const stud = new THREE.CylinderGeometry(0.012, 0.014, 0.008, 10);
        qRiv.setFromUnitVectors(UP, nSurf.lengthSq() > 0.1 ? nSurf : zAxis);
        stud.applyQuaternion(qRiv);
        stud.translate(p.x, p.y, p.z);
        armorParts.push(withFinish(stud, MAT_CERAMIC, 0.96));
      }
    }
  } else if (tier === 1) {
    const spine = computePetalSpine(spec, 48);
    // 左右连续 CatmullRom 拉丝钛合金弧形框架管
    for (const s of [-1, 1]) {
      const framePts = spine.map((st) => evalPetalSurface(st, s * 0.94, st.armorThick * 0.35));
      const frameCurve = new THREE.CatmullRomCurve3(framePts);
      armorParts.push(withFinish(new THREE.TubeGeometry(frameCurve, 96, 0.018, 8, false), MAT_IRIDIUM, 0.98));
    }

    // 3 道极细香槟金人字形弧撑
    for (const frac of [0.25, 0.50, 0.75]) {
      const r0 = Math.round(frac * (spine.length - 1));
      const rApex = Math.min(r0 + 3, spine.length - 1);
      const pL = evalPetalSurface(spine[r0], -0.92, spine[r0].armorThick * 0.35);
      const pMid = evalPetalSurface(spine[rApex], 0, spine[rApex].armorThick * 0.65);
      const pR = evalPetalSurface(spine[r0], 0.92, spine[r0].armorThick * 0.35);
      const chevCurve = new THREE.CatmullRomCurve3([pL, pMid, pR]);
      armorParts.push(withFinish(new THREE.TubeGeometry(chevCurve, 32, 0.009, 8, false), MAT_BRONZE, 0.96));
    }

    // 下 70% 背脊连续钛金导力脊管
    const dorsalCount = Math.floor(spine.length * 0.70);
    const dorsalPts = spine.slice(0, dorsalCount).map((st) => evalPetalSurface(st, 0, st.armorThick * 0.88));
    armorParts.push(
      withFinish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(dorsalPts), 48, 0.017, 8, false), MAT_IRIDIUM, 0.96),
    );
  } else {
    const spine = computePetalSpine(spec, 48);
    // 左右纤细连续拉丝钛金翼轨
    for (const s of [-1, 1]) {
      const edgePts = spine.map((st) => evalPetalSurface(st, s * 0.95, 0));
      armorParts.push(
        withFinish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts), 84, 0.012, 8, false), MAT_IRIDIUM, 0.98),
      );
    }
    // 底部连续光滑钛金萼托
    armorParts.push(buildTier2CalyxShell(spec));

    // 瓣尖细锐香槟金谐振锥针（对齐尖端切向）
    const tipBase = evalPetalSurface(spine[spine.length - 1], 0, 0);
    const tipPrev = evalPetalSurface(spine[spine.length - 3], 0, 0);
    const tipDir = tipBase.clone().sub(tipPrev).normalize();
    const cone = new THREE.ConeGeometry(0.009, 0.36, 8);
    const qTip = new THREE.Quaternion().setFromUnitVectors(UP, tipDir);
    cone.translate(0, 0.18, 0);
    cone.applyQuaternion(qTip);
    cone.translate(tipBase.x, tipBase.y, tipBase.z);
    armorParts.push(withFinish(cone, MAT_BRONZE, 1.04));
  }

  // 三层花瓣共有精密铰链套筒 + 鹅颈弧臂 + 推杆耳座主销
  const earW = tier === 0 ? 0.068 : tier === 1 ? 0.054 : 0.042;
  const barrel = new THREE.CylinderGeometry(0.045, 0.045, 2 * earW, 20);
  barrel.rotateZ(PI / 2);
  armorParts.push(withFinish(barrel, MAT_BRONZE, 1.0));

  const lugPos = new V(spec.lugLocal[0], spec.lugLocal[1], spec.lugLocal[2]);
  const gooseneckCurve = new THREE.QuadraticBezierCurve3(
    new V(0, 0, 0),
    new V(0, lugPos.y * 0.4, lugPos.z + 0.05),
    lugPos,
  );
  armorParts.push(withFinish(new THREE.TubeGeometry(gooseneckCurve, 24, 0.028, 10, false), MAT_IRIDIUM, 0.98));

  const lugPin = new THREE.CylinderGeometry(0.02, 0.02, 0.072, 12);
  lugPin.rotateZ(PI / 2);
  lugPin.translate(lugPos.x, lugPos.y, lugPos.z);
  armorParts.push(withFinish(lugPin, MAT_BRONZE, 1.05));

  const armorGeo = mergeChecked(armorParts);

  /* ---------------- 2. 高密度平滑曲面磨砂冰青矿晶内衬 / 透光晶瓣 ---------------- */
  const cRows = tier === 0 ? 56 : tier === 1 ? 52 : 48;
  const cCols = 32;
  const cSpine = computePetalSpine(spec, cRows);

  const cPositions: number[] = [];
  const cUvs: number[] = [];
  const cThick: number[] = [];
  const cVein: number[] = [];
  const cIndices: number[] = [];

  const widthTrim = tier === 0 ? 0.90 : tier === 1 ? 0.88 : 0.92;

  const addCrystalGrid = (isInnerFace: boolean) => {
    const baseVert = cPositions.length / 3;
    for (let r = 0; r < cRows; r++) {
      const st = cSpine[r];
      for (let c = 0; c <= cCols; c++) {
        const uNorm = (c / cCols) * 2 - 1;
        const u = uNorm * widthTrim;
        const absU = Math.abs(uNorm);

        // 黄金微流控光子叶脉掩码（同时作为温和凹槽浮雕权重，移除阶梯式 Fresnel 折线）
        const midRib = Math.exp(-Math.pow(absU / 0.055, 2)) * (1.0 - smoothstep(0.88, 0.99, st.s));
        const branchCoord = (st.s * 5.2 - absU * 1.65) % 1.0;
        const branchDist = Math.abs(branchCoord - 0.5);
        const sideVein =
          absU > 0.04 && absU < 0.84 && st.s > 0.12 && st.s < 0.90
            ? Math.exp(-Math.pow(branchDist / 0.058, 2)) * (1.0 - absU * 0.45)
            : 0.0;
        const vein = Math.min(1.0, Math.max(midRib, sideVein * 0.85));

        const smoothCurve = 0.008 * Math.cos(absU * PI * 0.5);
        const zOff = isInnerFace
          ? -(st.crystalThick * (1.0 - 0.55 * absU * absU) + smoothCurve) + 0.006 * vein
          : tier === 0
            ? st.armorThick * 0.15
            : st.crystalThick * 0.45 * (1.0 - 0.6 * absU * absU);

        const pt = evalPetalSurface(st, u, zOff);
        cPositions.push(pt.x, pt.y, pt.z);
        cUvs.push(c / cCols, st.s);

        const thk = (1.0 - 0.68 * Math.pow(st.s, 0.9)) * (1.0 - 0.62 * Math.pow(absU, 1.4));
        cThick.push(Math.min(Math.max(thk, 0.06), 1.0));
        cVein.push(vein);
      }
    }

    const stride = cCols + 1;
    for (let r = 0; r < cRows - 1; r++) {
      for (let c = 0; c < cCols; c++) {
        const a = baseVert + r * stride + c;
        const b = a + 1;
        const d = a + stride;
        const e = d + 1;
        if (isInnerFace) {
          cIndices.push(b, a, d, b, d, e);
        } else {
          cIndices.push(a, b, e, a, e, d);
        }
      }
    }
    return baseVert;
  };

  const innerBase = addCrystalGrid(true);
  const outerBase = addCrystalGrid(false);

  const stride = cCols + 1;
  for (let r = 0; r < cRows - 1; r++) {
    const iL0 = innerBase + r * stride;
    const iL1 = innerBase + (r + 1) * stride;
    const oL0 = outerBase + r * stride;
    const oL1 = outerBase + (r + 1) * stride;
    cIndices.push(iL0, oL0, oL1, iL0, oL1, iL1);

    const iR0 = innerBase + r * stride + cCols;
    const iR1 = innerBase + (r + 1) * stride + cCols;
    const oR0 = outerBase + r * stride + cCols;
    const oR1 = outerBase + (r + 1) * stride + cCols;
    cIndices.push(oR0, iR0, iR1, oR0, iR1, oR1);
  }

  const crystalGeo = new THREE.BufferGeometry();
  crystalGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPositions, 3));
  crystalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
  crystalGeo.setAttribute('aThickness', new THREE.Float32BufferAttribute(cThick, 1));
  crystalGeo.setAttribute('aVein', new THREE.Float32BufferAttribute(cVein, 1));
  crystalGeo.setIndex(cIndices);
  crystalGeo.computeVertexNormals();

  return { armorGeo, crystalGeo };
}

/* ============================================================================
 * 子系统 F：14 切面双锥体全息智慧圣核（安装于机械万向节中心，移除悬浮圣冠环）
 * ============================================================================ */
export function buildSentientSeedGeometry(): {
  seedCrystalGeo: THREE.BufferGeometry;
  seedGirdleGeo: THREE.BufferGeometry;
} {
  const N = 14;
  const R = 0.34;
  const H = 0.68;
  const girdleH = 0.055;

  const positions: number[] = [];
  const indices: number[] = [];

  const pushTri = (a: Vec, b: Vec, c: Vec) => {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    indices.push(base, base + 1, base + 2);
  };

  const topApex = new V(0, H, 0);
  const botApex = new V(0, -H, 0);

  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU;
    const a1 = ((i + 1) / N) * TAU;
    const am = ((i + 0.5) / N) * TAU;

    const u0 = new V(sin(a0) * R, girdleH, cos(a0) * R);
    const u1 = new V(sin(a1) * R, girdleH, cos(a1) * R);
    const l0 = new V(sin(a0) * R, -girdleH, cos(a0) * R);
    const l1 = new V(sin(a1) * R, -girdleH, cos(a1) * R);

    const mU = new V(sin(am) * R * 0.64, H * 0.44, cos(am) * R * 0.64);
    const mUNext = new V(sin(am + TAU / N) * R * 0.64, H * 0.44, cos(am + TAU / N) * R * 0.64);
    const mL = new V(sin(am) * R * 0.64, -H * 0.44, cos(am) * R * 0.64);
    const mLNext = new V(sin(am + TAU / N) * R * 0.64, -H * 0.44, cos(am + TAU / N) * R * 0.64);

    pushTri(l0, l1, u1);
    pushTri(l0, u1, u0);

    pushTri(u0, u1, mU);
    pushTri(u1, mUNext, mU);
    pushTri(mU, mUNext, topApex);

    pushTri(l1, l0, mL);
    pushTri(l1, mL, mLNext);
    pushTri(mLNext, mL, botApex);
  }

  const seedCrystalGeo = new THREE.BufferGeometry();
  seedCrystalGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  seedCrystalGeo.setIndex(indices);
  seedCrystalGeo.computeVertexNormals();

  const girdleYard = new RelicYard();
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU;
    const a1 = ((i + 1) / N) * TAU;
    const p0 = new V(sin(a0) * (R + 0.012), 0, cos(a0) * (R + 0.012));
    const p1 = new V(sin(a1) * (R + 0.012), 0, cos(a1) * (R + 0.012));
    girdleYard.rail(p0, p1, 0.018, 0.028, i % 2 === 0 ? MAT_BRONZE : MAT_GOLD, UP, 1.0);
  }

  return { seedCrystalGeo, seedGirdleGeo: girdleYard.finish() };
}

/* ============================================================================
 * 子系统 G：4,200 颗粒子几何体（复用于果冻 Hello → 真实机械花表面塑形 → 外围轻盈星尘）
 * - aTextPos：圆润可爱 Hello 三维坐标
 * - aFlowerPos：直接按 18 瓣真实曲率方程 + 铰链矩阵 + 圣核 + 基座轮廓采样的 4,200 个机械花真实表面坐标
 * - aJellyOffset：动态欠阻尼果冻弹簧位移缓冲（DynamicDrawUsage，零新增 Draw Call）
 * ============================================================================ */
export function sampleMechanicalFlowerSurface(count = 4200, openness = 0.86): Float32Array {
  const rnd = mulberry32(20260818);
  const out = new Float32Array(count * 3);

  // 预计算三层花瓣脊线（与 buildPetalTierGeometries 100% 共享唯一真源）
  const spines = LOTUS_TIERS.map((spec) => computePetalSpine(spec, 48));

  // 粒子分配：78% 覆盖 18 瓣花冠真实曲面（外层 32%、中层 26%、内层 20%），12% 勾勒中央圣核与万向节，10% 勾勒底座与行星舱轮廓
  const tierBudgets = [
    Math.floor(count * 0.32),
    Math.floor(count * 0.26),
    Math.floor(count * 0.20),
  ];
  const coreBudget = Math.floor(count * 0.12);

  const matRotY = new THREE.Matrix4();
  const matTransHinge = new THREE.Matrix4();
  const matRotTilt = new THREE.Matrix4();
  const matPetal = new THREE.Matrix4();

  let cursor = 0;

  for (let tIdx = 0; tIdx < 3; tIdx++) {
    const spec = LOTUS_TIERS[tIdx];
    const spine = spines[tIdx];
    const budget = tierBudgets[tIdx];
    const perPetal = Math.floor(budget / spec.count);

    const tierOpen =
      tIdx === 0
        ? Math.min(1, Math.max(0, openness * 1.16))
        : tIdx === 1
          ? Math.min(1, Math.max(0, (openness - 0.14) / 0.86))
          : Math.min(1, Math.max(0, (openness - 0.28) / 0.72));

    const tilt = spec.closedAngle + (spec.openAngle - spec.closedAngle) * tierOpen;

    for (let slot = 0; slot < spec.count; slot++) {
      const az = spec.azimuthOffset + (slot / spec.count) * TAU;
      matRotY.makeRotationY(az);
      matTransHinge.makeTranslation(0, spec.hingeY, spec.hingeR);
      matRotTilt.makeRotationX(tilt);
      matPetal.copy(matRotY).multiply(matTransHinge).multiply(matRotTilt);

      const nPts = slot === spec.count - 1 ? budget - perPetal * (spec.count - 1) : perPetal;
      for (let k = 0; k < nPts && cursor < count; k++) {
        // 35% 强化花瓣轮廓边缘与中脉（让粒子莲花剪影在纯黑空间极具立体雕塑感），65% 均匀铺满瓣面
        const sIdx = Math.min(spine.length - 1, Math.floor(Math.pow(rnd(), 0.85) * spine.length));
        const st = spine[sIdx];
        const rChoice = rnd();
        let u: number;
        if (rChoice < 0.24) {
          u = (rnd() < 0.5 ? -1 : 1) * (0.90 + rnd() * 0.10);
        } else if (rChoice < 0.35) {
          u = (rnd() - 0.5) * 0.12;
        } else {
          u = (rnd() * 2 - 1) * 0.94;
        }
        const zOff = (rnd() < 0.5 ? st.armorThick * 0.65 : -st.crystalThick * 0.35) + (rnd() - 0.5) * 0.015;
        const pt = evalPetalSurface(st, u, zOff).applyMatrix4(matPetal);

        out[cursor * 3] = pt.x;
        out[cursor * 3 + 1] = pt.y;
        out[cursor * 3 + 2] = pt.z;
        cursor++;
      }
    }
  }

  // 中央双锥圣核 + 三轴万向节环表面采样
  for (let i = 0; i < coreBudget && cursor < count; i++) {
    const ang = rnd() * TAU;
    if (i % 3 === 0) {
      // 万向节外环
      const r = GIMBAL_OUTER_R + (rnd() - 0.5) * 0.03;
      out[cursor * 3] = sin(ang) * r;
      out[cursor * 3 + 1] = GIMBAL_CENTER_Y + (rnd() - 0.5) * 0.04;
      out[cursor * 3 + 2] = cos(ang) * r;
    } else if (i % 3 === 1) {
      // 万向节内环 (YZ 平面)
      const r = GIMBAL_INNER_R + (rnd() - 0.5) * 0.025;
      out[cursor * 3] = (rnd() - 0.5) * 0.035;
      out[cursor * 3 + 1] = GIMBAL_CENTER_Y + sin(ang) * r;
      out[cursor * 3 + 2] = cos(ang) * r;
    } else {
      // 14 切面双锥圣核表面
      const u = rnd() * 2 - 1;
      const h = u * 0.68 * GIMBAL_SEED_SCALE;
      const r = (1 - Math.abs(u)) * 0.34 * GIMBAL_SEED_SCALE;
      out[cursor * 3] = sin(ang) * r;
      out[cursor * 3 + 1] = GIMBAL_CENTER_Y + h;
      out[cursor * 3 + 2] = cos(ang) * r;
    }
    cursor++;
  }

  // 剩余粒子勾勒下部基座镂空萼壳与行星齿轮舱轮廓
  while (cursor < count) {
    const ang = rnd() * TAU;
    const t = rnd();
    const y = -0.36 - t * 1.15;
    const r = (1.06 * (1 - t * 0.56) + 0.06 * sin(t * PI)) * (0.94 + rnd() * 0.08);
    out[cursor * 3] = sin(ang) * r;
    out[cursor * 3 + 1] = y;
    out[cursor * 3 + 2] = cos(ang) * r;
    cursor++;
  }

  return out;
}

export function buildPollenGeometry(count = 4200): THREE.BufferGeometry {
  const rnd = mulberry32(505);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const orbit = new Float32Array(count);
  const band = new Float32Array(count);
  const warmth = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    seed[i] = rnd();
    orbit[i] = rnd() * TAU;
    band[i] = (i % 6) / 6 + (rnd() - 0.5) * 0.08;
    warmth[i] = Math.pow(rnd(), 1.25);
  }

  const wordData = buildBlossomWordData(count, { centerY: 0.14, scale: 1.02, depthZ: 0.32 });
  const flowerPos = sampleMechanicalFlowerSurface(count, 0.86);
  const jellyOffset = new Float32Array(count * 3);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 1));
  g.setAttribute('aBand', new THREE.BufferAttribute(band, 1));
  g.setAttribute('aWarmth', new THREE.BufferAttribute(warmth, 1));
  g.setAttribute('aTextPos', new THREE.BufferAttribute(wordData.positions, 3));
  g.setAttribute('aStrokeProgress', new THREE.BufferAttribute(wordData.strokeProgress, 1));
  g.setAttribute('aFlowerPos', new THREE.BufferAttribute(flowerPos, 3));
  const jellyAttr = new THREE.BufferAttribute(jellyOffset, 3);
  jellyAttr.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aJellyOffset', jellyAttr);
  return g;
}


/* ============================================================================
 * 子系统 H：3 组 15 齿精密钟表擒纵机构、擒纵叉与游丝摆轮（独立机械心跳）
 * 安装于 75° / 195° / 315° 三扇观察狭缝正中 (r = 0.895, y = -0.92)，
 * 缩尺至总宽 0.122 (< 狭缝净宽 0.170，双侧各留 >24mm 净空零擦碰)，全部采用物理受光 PBR 金属 ID (<=4)。
 * ============================================================================ */
export const ESCAPEMENT_AZIMUTHS = [(5 * PI) / 12, (13 * PI) / 12, (21 * PI) / 12] as const;
export const ESCAPEMENT_RAD = 0.895;
export const ESCAPEMENT_Y = -0.92;

export function buildEscapementGeometries(): {
  escapeWheelGeo: THREE.BufferGeometry;
  palletForkGeo: THREE.BufferGeometry;
  balanceWheelGeo: THREE.BufferGeometry;
  escapeBridgeGeo: THREE.BufferGeometry;
} {
  // 1. 15 齿瑞士斜齿擒纵轮（物理受光古铍青铜 MAT_BRONZE=4，绝不用无光影自发光 ID 5）
  const TEETH = 15;
  const rOuter = 0.054;
  const rRoot = 0.037;
  const rRimIn = 0.029;
  const rHub = 0.012;

  const wheelShape = new THREE.Shape();
  for (let i = 0; i < TEETH; i++) {
    const a0 = (i / TEETH) * TAU;
    const aLead = a0 + (0.20 / TEETH) * TAU;
    const aTip = a0 + (0.30 / TEETH) * TAU;
    const aBack = a0 + (0.82 / TEETH) * TAU;

    const p0x = cos(a0) * rRoot;
    const p0y = sin(a0) * rRoot;
    if (i === 0) wheelShape.moveTo(p0x, p0y);
    else wheelShape.lineTo(p0x, p0y);

    wheelShape.lineTo(cos(aLead) * rOuter, sin(aLead) * rOuter);
    wheelShape.lineTo(cos(aTip) * rOuter * 0.985, sin(aTip) * rOuter * 0.985);
    wheelShape.lineTo(cos(aBack) * rRoot, sin(aBack) * rRoot);
  }
  wheelShape.closePath();

  for (let s = 0; s < 3; s++) {
    const sa0 = (s / 3) * TAU + 0.16;
    const sa1 = ((s + 1) / 3) * TAU - 0.16;
    const hole = new THREE.Path();
    hole.moveTo(cos(sa0) * (rHub + 0.004), sin(sa0) * (rHub + 0.004));
    for (let k = 0; k <= 8; k++) {
      const a = sa0 + ((sa1 - sa0) * k) / 8;
      hole.lineTo(cos(a) * rRimIn, sin(a) * rRimIn);
    }
    for (let k = 8; k >= 0; k--) {
      const a = sa0 + ((sa1 - sa0) * k) / 8;
      hole.lineTo(cos(a) * (rHub + 0.004), sin(a) * (rHub + 0.004));
    }
    hole.closePath();
    wheelShape.holes.push(hole);
  }

  const rawEscape = new THREE.ExtrudeGeometry(wheelShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.0016,
    bevelSize: 0.0014,
    bevelSegments: 2,
    curveSegments: 3,
  });
  rawEscape.translate(0, 0, -0.004);
  const escapeParts: THREE.BufferGeometry[] = [withFinish(rawEscape, MAT_BRONZE, 0.98)];

  const escapeAxle = new THREE.CylinderGeometry(0.0065, 0.0065, 0.028, 12);
  escapeAxle.rotateX(PI / 2);
  escapeParts.push(withFinish(escapeAxle, MAT_CERAMIC, 1.02));
  const escapeWheelGeo = mergeChecked(escapeParts);

  // 2. 瑞士杠杆式擒纵叉（Pallet Fork，枢轴位于 y=0，上端双瓦锁接擒纵轮齿，下端叉口拨动摆轮圆盘钉）
  const forkParts: THREE.BufferGeometry[] = [];
  const fy = new RelicYard();
  // 左右锁齿锚臂
  fy.rail(new V(0, 0, 0.004), new V(-0.028, 0.036, 0.004), 0.006, 0.006, MAT_CERAMIC, new V(0, 0, 1), 1.0);
  fy.rail(new V(0, 0, 0.004), new V(0.028, 0.036, 0.004), 0.006, 0.006, MAT_CERAMIC, new V(0, 0, 1), 1.0);
  // 进出瓦宝石锁爪
  fy.rail(new V(-0.028, 0.034, 0.004), new V(-0.024, 0.048, 0.004), 0.0045, 0.007, MAT_BRONZE, new V(0, 0, 1), 1.05);
  fy.rail(new V(0.028, 0.034, 0.004), new V(0.024, 0.048, 0.004), 0.0045, 0.007, MAT_BRONZE, new V(0, 0, 1), 1.05);
  // 向下延伸至摆轮轴心的叉身杆
  fy.rail(new V(0, 0, 0.005), new V(0, -0.056, 0.008), 0.0055, 0.0055, MAT_IRIDIUM, new V(0, 0, 1), 0.96);
  forkParts.push(fy.finishNonIndexed());
  const forkPivot = new THREE.CylinderGeometry(0.006, 0.006, 0.024, 10);
  forkPivot.rotateX(PI / 2);
  forkParts.push(withFinish(forkPivot, MAT_BRONZE, 0.98));
  const palletForkGeo = mergeChecked(forkParts);

  // 3. 配重螺钉物理受光镀金游丝摆轮（MAT_BRONZE=4 真实金属 PBR 反射高光，总外径 0.122 严守狭缝净空）
  const balParts: THREE.BufferGeometry[] = [];
  const balRim = new THREE.TorusGeometry(0.054, 0.0052, 12, 48);
  balParts.push(withFinish(balRim, MAT_BRONZE, 1.02));

  const balYard = new RelicYard();
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * TAU;
    balYard.rail(
      new V(0, 0, 0),
      new V(cos(a) * 0.051, sin(a) * 0.051, 0),
      0.0055,
      0.005,
      MAT_IRIDIUM,
      new V(0, 0, 1),
      0.96,
    );
  }
  balParts.push(balYard.finishNonIndexed());

  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + PI / 8;
    const screw = new THREE.CylinderGeometry(0.0032, 0.0032, 0.009, 8);
    screw.rotateZ(a - PI / 2);
    screw.translate(cos(a) * 0.059, sin(a) * 0.059, 0);
    balParts.push(withFinish(screw, MAT_CERAMIC, 1.04));
  }
  const balHub = new THREE.CylinderGeometry(0.010, 0.010, 0.022, 14);
  balHub.rotateX(PI / 2);
  balParts.push(withFinish(balHub, MAT_CERAMIC, 1.02));
  const balanceWheelGeo = mergeChecked(balParts);

  // 4. 钛金钟表夹板桥架（底端刚性锚入 y = -1.25 齿轮座底盘环，三轴宝石轴承全部物理对位）
  const bridgeParts: THREE.BufferGeometry[] = [];
  const by = new RelicYard();
  by.rail(new V(0, -0.33, -0.29), new V(0, -0.31, -0.018), 0.036, 0.024, MAT_GRAPHITE, UP, 0.86);
  by.rail(new V(0, -0.31, -0.016), new V(0, 0.105, -0.016), 0.038, 0.012, MAT_IRIDIUM, new V(0, 0, 1), 0.92);
  for (const side of [-1, 1]) {
    by.rail(
      new V(side * 0.044, -0.088, -0.014),
      new V(0, 0.068, -0.014),
      0.012,
      0.008,
      MAT_GRAPHITE,
      new V(0, 0, 1),
      0.88,
    );
  }
  bridgeParts.push(by.finishNonIndexed());

  for (const yOff of [0.068, 0.0, -0.088]) {
    const jewelCup = new THREE.CylinderGeometry(0.012, 0.014, 0.010, 14);
    jewelCup.rotateX(PI / 2);
    jewelCup.translate(0, yOff, -0.012);
    bridgeParts.push(withFinish(jewelCup, MAT_BRONZE, 0.98));
  }
  const escapeBridgeGeo = mergeChecked(bridgeParts);

  return { escapeWheelGeo, palletForkGeo, balanceWheelGeo, escapeBridgeGeo };
}
