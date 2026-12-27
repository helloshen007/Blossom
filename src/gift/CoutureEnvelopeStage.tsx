import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { GiftConfigV1 } from './giftConfig';
import {
  createEnvelopeTextureBundle,
  createXuanLetterFrontTexture,
  type EnvelopeTextureBundle,
} from './envelopeTextures';
import { envelopeFoley } from './envelopeAudio';
import { liveTelemetry, type GiftCardStage } from '../store/useBlossomStore';
import { ensureXingkaiFontLoaded } from './giftFontLoader';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

const ENV_W = 3.36;
const ENV_H = 2.16;
const HALF_W = ENV_W * 0.5; // 1.68
const HALF_H = ENV_H * 0.5; // 1.08

const FLAP_HINGE_Y = HALF_H - 0.01; // 1.07
const FLAP_HINGE_Z = 0.035;
const FLAP_LEN = 1.24; // 闭合尖端抵达 y = -0.17
const FLAP_THICK = 0.01;

const SEAL_CENTER_Y = -0.155;
const SEAL_BASE_Z = 0.042;
const SEAL_RADIUS = 0.285;

const LETTER_BASE_W = 2.66;
const LETTER_BASE_H = 2.40; // 对折后半页高 1.20 -> 袋内收纳 [-1.00, +0.20] (< 袋口最低处 +0.42，100% 深度遮挡零露头、零穿袋)
const LETTER_HALF_H = LETTER_BASE_H * 0.5;

export interface MeasuredLetterRect {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  viewportW: number;
  viewportH: number;
}

export interface CoutureEnvelopeStageProps {
  gift: GiftConfigV1;
  stage: GiftCardStage;
  measuredLetterRect: MeasuredLetterRect | null;
  domLetterEl: HTMLElement | null;
  onStageMilestone: (next: GiftCardStage) => void;
  onHandoffBlend: (opacity: number) => void;
  onHandoffComplete: () => void;
}

interface EnvelopeDebugApi {
  timelineSec: number;
  isUnsealing: boolean;
  paused: boolean;
  flapAngleDeg: number;
  letterExtractProgress: number;
  letterUnfoldDeg: number;
  sealCrackProgress: number;
  handoffOpacity: number;
  geometries: number;
  textures: number;
  drawCalls: number;
  triggerBreakSeal: () => void;
  setScrubTime: (sec: number | null) => void;
  setForcedTilt: (yawDeg: number | null, pitchDeg?: number | null) => void;
}

declare global {
  interface Window {
    __blossomEnvelopeDebug?: EnvelopeDebugApi;
  }
}

/**
 * 为 ExtrudeGeometry 生成与信封正面严格对齐的平面投影 UV (u ∈ [0..1], v ∈ [0..1])
 */
function applyPlanarEnvelopeUV(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv[i * 2] = (x + HALF_W) / ENV_W;
    uv[i * 2 + 1] = (y + HALF_H) / ENV_H;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw * 0.25, hh * 0.25);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

/**
 * 构建三层真实叠合的前袋物理网格（左折耳 + 右折耳 + 底部梯形圆拱兜 + 侧边封边壁）
 */
function buildEnvelopeBodyGeometries() {
  // 1. 后壁
  const backShape = createRoundedRectShape(ENV_W, ENV_H, 0.045);
  const backGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: 0.015,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 8,
  });
  backGeo.translate(0, 0, -0.055);
  applyPlanarEnvelopeUV(backGeo);

  // 2. 后壁内侧暗金丝绸内衬
  const liningGeo = new THREE.PlaneGeometry(ENV_W - 0.09, ENV_H - 0.09, 1, 1);
  liningGeo.translate(0, 0, -0.034);

  // 3. 左右与底部封闭纸厚内框条（防止斜视时侧面漏光，赋予真实信封腔体厚度）
  const rimShape = createRoundedRectShape(ENV_W - 0.01, ENV_H - 0.01, 0.04);
  const innerCut = new THREE.Path();
  const iw = HALF_W - 0.08;
  const ihBottom = -HALF_H + 0.08;
  const ihTop = HALF_H - 0.02;
  innerCut.moveTo(-iw, ihBottom);
  innerCut.lineTo(iw, ihBottom);
  innerCut.lineTo(iw, ihTop);
  innerCut.lineTo(-iw, ihTop);
  innerCut.closePath();
  rimShape.holes.push(innerCut);
  const cavityRimGeo = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.052,
    bevelEnabled: false,
    curveSegments: 6,
  });
  cavityRimGeo.translate(0, 0, -0.038);
  applyPlanarEnvelopeUV(cavityRimGeo);

  // 4. 前袋左折耳 (z ∈ [0.013, 0.019])
  const leftWing = new THREE.Shape();
  leftWing.moveTo(-HALF_W + 0.008, HALF_H - 0.025);
  leftWing.lineTo(-0.36, 0.425);
  leftWing.quadraticCurveTo(-0.18, 0.12, -0.14, -0.24);
  leftWing.lineTo(-HALF_W + 0.008, -HALF_H + 0.025);
  leftWing.closePath();
  const leftWingGeo = new THREE.ExtrudeGeometry(leftWing, {
    depth: 0.0055,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  leftWingGeo.translate(0, 0, 0.013);
  applyPlanarEnvelopeUV(leftWingGeo);

  // 5. 前袋右折耳 (z ∈ [0.016, 0.022]，与左折耳有真实 3mm 量级叠层落差)
  const rightWing = new THREE.Shape();
  rightWing.moveTo(HALF_W - 0.008, HALF_H - 0.025);
  rightWing.lineTo(HALF_W - 0.008, -HALF_H + 0.025);
  rightWing.lineTo(0.14, -0.24);
  rightWing.quadraticCurveTo(0.18, 0.12, 0.36, 0.425);
  rightWing.closePath();
  const rightWingGeo = new THREE.ExtrudeGeometry(rightWing, {
    depth: 0.0055,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
  });
  rightWingGeo.translate(0, 0, 0.016);
  applyPlanarEnvelopeUV(rightWingGeo);

  // 6. 前袋底部梯形拱兜 (z ∈ [0.021, 0.028]，压在左右折耳之上，袋口最低点 y = +0.42 > 折叠信纸顶 +0.32)
  const gusset = new THREE.Shape();
  gusset.moveTo(-HALF_W + 0.01, -HALF_H + 0.008);
  gusset.lineTo(HALF_W - 0.01, -HALF_H + 0.008);
  gusset.lineTo(HALF_W - 0.01, -HALF_H + 0.055);
  gusset.lineTo(0.40, 0.405);
  gusset.quadraticCurveTo(0, 0.468, -0.40, 0.405);
  gusset.lineTo(-HALF_W + 0.01, -HALF_H + 0.055);
  gusset.closePath();
  const gussetGeo = new THREE.ExtrudeGeometry(gusset, {
    depth: 0.0065,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
    curveSegments: 14,
  });
  gussetGeo.translate(0, 0, 0.021);
  applyPlanarEnvelopeUV(gussetGeo);

  return {
    backGeo,
    liningGeo,
    cavityRimGeo,
    leftWingGeo,
    rightWingGeo,
    gussetGeo,
  };
}

/**
 * 构建带真实纸张厚度、高细分可弯曲双面 V 型上盖（Group 0: 外表面棉纸+烫金+侧边纸厚；Group 1: 内表面暗金丝绸内衬）
 * 彻底杜绝 90° 过折闪烁、Z-fighting 或双面贴图跳变！
 */
interface DeformableFlapData {
  geometry: THREE.BufferGeometry;
  gridCols: number;
  gridRows: number;
  baseSamples: Float32Array; // 每个网格点 (xLocal, distS, uNorm)
  updateDeformation: (openRad: number, flexBend: number) => void;
}

function buildDeformableVFlap(gridCols = 32, gridRows = 20): DeformableFlapData {
  const ptsPerLayer = (gridCols + 1) * (gridRows + 1);
  const baseSamples = new Float32Array(ptsPerLayer * 3);

  // V 型上盖轮廓：vNorm = 0 在顶部折痕 (宽 ENV_W - 0.02)，vNorm = 1 收敛至圆润 V 尖角
  const halfSpanTop = HALF_W - 0.014;
  const tipRoundW = 0.065;

  const uvs = new Float32Array(ptsPerLayer * 2 * 2);
  const positions = new Float32Array(ptsPerLayer * 2 * 3);
  const normals = new Float32Array(ptsPerLayer * 2 * 3);

  let idx = 0;
  for (let r = 0; r <= gridRows; r++) {
    const vNorm = r / gridRows; // 0 (hinge) .. 1 (apex)
    // 圆润收尖包络
    const halfWidthAtRow = lerp(halfSpanTop, tipRoundW, Math.pow(vNorm, 0.96)) * (vNorm > 0.94 ? Math.cos(((vNorm - 0.94) / 0.06) * Math.PI * 0.42) : 1);
    const sDist = vNorm * FLAP_LEN;

    for (let c = 0; c <= gridCols; c++) {
      const cNorm = (c / gridCols) * 2 - 1; // -1 .. +1
      const xLocal = cNorm * halfWidthAtRow;

      baseSamples[idx * 3] = xLocal;
      baseSamples[idx * 3 + 1] = sDist;
      baseSamples[idx * 3 + 2] = vNorm;

      // 外表面棉纸 UV（与 flapAlbedo V 型烫金线精确匹配：u = (x + halfSpanTop)/(2*halfSpanTop), v = 1 - vNorm）
      const uTex = clamp((xLocal + halfSpanTop) / (2 * halfSpanTop), 0, 1);
      const vTex = 1 - vNorm;
      uvs[idx * 2] = uTex;
      uvs[idx * 2 + 1] = vTex;

      // 内表面丝绸内衬 UV
      const backIdx = ptsPerLayer + idx;
      uvs[backIdx * 2] = uTex * 1.4;
      uvs[backIdx * 2 + 1] = vNorm * 1.1;

      idx++;
    }
  }

  const outerIndices: number[] = [];
  const innerIndices: number[] = [];
  const rimIndices: number[] = [];

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const a = r * (gridCols + 1) + c;
      const b = a + 1;
      const d = (r + 1) * (gridCols + 1) + c;
      const e = d + 1;

      // 外表面 (+Z 朝外，逆时针)
      outerIndices.push(a, d, b, b, d, e);

      // 内表面丝绸 (-Z 朝内，反向绕序使其外法线指向内衬侧)
      const ia = ptsPerLayer + a;
      const ib = ptsPerLayer + b;
      const id = ptsPerLayer + d;
      const ie = ptsPerLayer + e;
      innerIndices.push(ia, ib, id, ib, ie, id);
    }
  }

  // 缝合左斜边、右斜边与底尖角的实体纸张厚度侧壁（90° 侧视过折时呈现真实厚卡纸切边！）
  const addQuadRim = (o0: number, o1: number) => {
    const i0 = ptsPerLayer + o0;
    const i1 = ptsPerLayer + o1;
    rimIndices.push(o0, i0, o1, o1, i0, i1);
  };
  // 左边缘 (c = 0, r: 0 -> gridRows)
  for (let r = 0; r < gridRows; r++) {
    addQuadRim(r * (gridCols + 1), (r + 1) * (gridCols + 1));
  }
  // 底尖端 (r = gridRows, c: 0 -> gridCols)
  for (let c = 0; c < gridCols; c++) {
    addQuadRim(gridRows * (gridCols + 1) + c, gridRows * (gridCols + 1) + c + 1);
  }
  // 右边缘 (c = gridCols, r: gridRows -> 0)
  for (let r = gridRows; r > 0; r--) {
    addQuadRim(r * (gridCols + 1) + gridCols, (r - 1) * (gridCols + 1) + gridCols);
  }

  const allIndices = [...outerIndices, ...rimIndices, ...innerIndices];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(allIndices);

  const outerAndRimCount = outerIndices.length + rimIndices.length;
  geometry.addGroup(0, outerAndRimCount, 0); // Group 0: 外表面棉纸+烫金+侧切边
  geometry.addGroup(outerAndRimCount, innerIndices.length, 1); // Group 1: 内表面暗金丝绸内衬

  // 沿弧长精细积分每行中轴曲线，使纸面翻折时呈柔和连续悬链弯弧而非刚性铁板！
  const rowY = new Float32Array(gridRows + 1);
  const rowZ = new Float32Array(gridRows + 1);
  const rowNy = new Float32Array(gridRows + 1);
  const rowNz = new Float32Array(gridRows + 1);

  const updateDeformation = (openRad: number, flexBend: number) => {
    rowY[0] = FLAP_HINGE_Y;
    rowZ[0] = FLAP_HINGE_Z;

    const ds = FLAP_LEN / gridRows;
    for (let r = 0; r <= gridRows; r++) {
      const vNorm = r / gridRows;
      // 局部切向掀开角：尖端较折痕滞后弯曲 flexBend * vNorm^1.45
      const localTheta = clamp(openRad + flexBend * Math.pow(vNorm, 1.45), -0.04, Math.PI * 0.99);
      // 闭合(0)时切向指向 (0, -1, 0)，外法线指向 (0, 0, +1)；掀开(+theta)时绕 +X 轴以 -theta 向前上方翻起
      const ty = -Math.cos(localTheta);
      const tz = Math.sin(localTheta);
      // 外法线 = 切向顺时针转 90°: (0, tz, -ty) -> 在 theta=0 时为 (0, 0, +1)，theta=90° 时为 (0, +1, 0)，theta=174° 时指向后上方
      const ny = tz;
      const nz = -ty;
      rowNy[r] = ny;
      rowNz[r] = nz;

      if (r > 0) {
        const prevTheta = clamp(
          openRad + flexBend * Math.pow((r - 0.5) / gridRows, 1.45),
          -0.04,
          Math.PI * 0.99,
        );
        rowY[r] = rowY[r - 1] - Math.cos(prevTheta) * ds;
        rowZ[r] = rowZ[r - 1] + Math.sin(prevTheta) * ds;
      }
    }

    let pIdx = 0;
    const halfThick = FLAP_THICK * 0.5;
    for (let r = 0; r <= gridRows; r++) {
      const vNorm = r / gridRows;
      const cy = rowY[r];
      const cz = rowZ[r];
      const ny = rowNy[r];
      const nz = rowNz[r];
      // 横向极轻微鞍形纸张自然挺度弧度（掀盖受力时两侧翼微翘 2mm）
      const wingCamber = Math.sin(clamp(openRad, 0, Math.PI)) * 0.016 * vNorm;

      for (let c = 0; c <= gridCols; c++) {
        const x = baseSamples[pIdx * 3];
        const xRatio = x / halfSpanTop;
        const camberOffset = (xRatio * xRatio) * wingCamber;

        // 外表面顶点
        const oy = cy + ny * (halfThick + camberOffset);
        const oz = cz + nz * (halfThick + camberOffset);
        positions[pIdx * 3] = x;
        positions[pIdx * 3 + 1] = oy;
        positions[pIdx * 3 + 2] = oz;
        normals[pIdx * 3] = -xRatio * wingCamber * 0.6;
        normals[pIdx * 3 + 1] = ny;
        normals[pIdx * 3 + 2] = nz;

        // 内表面丝绸顶点（严格向内偏移 FLAP_THICK，零共面、零穿插）
        const bIdx = ptsPerLayer + pIdx;
        const iy = cy + ny * (-halfThick + camberOffset);
        const iz = cz + nz * (-halfThick + camberOffset);
        positions[bIdx * 3] = x;
        positions[bIdx * 3 + 1] = iy;
        positions[bIdx * 3 + 2] = iz;
        normals[bIdx * 3] = xRatio * wingCamber * 0.6;
        normals[bIdx * 3 + 1] = -ny;
        normals[bIdx * 3 + 2] = -nz;

        pIdx++;
      }
    }

    (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
    geometry.computeBoundingSphere();
  };

  updateDeformation(0, 0);
  return { geometry, gridCols, gridRows, baseSamples, updateDeformation };
}

/**
 * 构建 3 块无缝咬合的真实 3D 雕塑火漆碎块网格 + 3 道内部金光裂隙线：
 * - 未裂开 (t=0) 时 3 块严丝合缝拼成完整手工浇筑火漆印
 * - 裂蜡时沿不规则放射锯齿裂纹崩开并在重力+角动量下翻滚脱落
 */
function buildFracturableWaxSealShards() {
  // 三条带自然手工松香脆裂曲折角度的分界角 (约 32°, 154°, 268°)
  const baseAngles = [0.56, 2.69, 4.68];
  const boundaryAngle = (idx: number, rNorm: number) =>
    baseAngles[idx] + 0.14 * Math.sin(rNorm * 7.5 + idx * 2.1) + 0.06 * Math.cos(rNorm * 13.0 - idx);

  const outerRadiusAt = (phi: number) =>
    SEAL_RADIUS *
    (1 +
      0.048 * Math.sin(3 * phi + 0.4) +
      0.034 * Math.cos(5 * phi - 1.1) +
      0.018 * Math.sin(8 * phi + 0.7));

  const waxHeightAt = (rNorm: number) => {
    if (rNorm < 0.63) return 0.026;
    if (rNorm < 0.83) {
      const u = (rNorm - 0.63) / 0.2;
      return 0.026 + Math.sin(u * Math.PI * 0.5) * 0.030;
    }
    const u = clamp((rNorm - 0.83) / 0.17, 0, 1);
    return 0.056 * Math.cos(u * Math.PI * 0.48);
  };

  const shardGeos: THREE.BufferGeometry[] = [];
  const shardCentroids: [number, number][] = [];
  const radialSteps = 14;
  const angularSteps = 22;

  for (let sIdx = 0; sIdx < 3; sIdx++) {
    const nextIdx = (sIdx + 1) % 3;
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const pushVert = (x: number, y: number, z: number) => {
      verts.push(x, y, z);
      uvs.push(clamp(x / (SEAL_RADIUS * 2.18) + 0.5, 0, 1), clamp(y / (SEAL_RADIUS * 2.18) + 0.5, 0, 1));
      return verts.length / 3 - 1;
    };

    // 顶面扇区网格 (r: 0 -> 1, a: 0 -> 1)
    const topGrid: number[][] = [];
    const botGrid: number[][] = [];
    let sumX = 0;
    let sumY = 0;
    let cnt = 0;

    for (let ir = 0; ir <= radialSteps; ir++) {
      const rNorm = ir / radialSteps;
      let a0 = boundaryAngle(sIdx, rNorm);
      let a1 = boundaryAngle(nextIdx, rNorm);
      if (a1 <= a0) a1 += Math.PI * 2;

      const tRow: number[] = [];
      const bRow: number[] = [];
      for (let ia = 0; ia <= angularSteps; ia++) {
        const uA = ia / angularSteps;
        const phi = lerp(a0, a1, uA);
        const r = rNorm * outerRadiusAt(phi);
        const x = Math.cos(phi) * r;
        const y = Math.sin(phi) * r;
        const hz = waxHeightAt(rNorm);
        tRow.push(pushVert(x, y, hz));
        bRow.push(pushVert(x, y, 0));
        if (ir > 2) {
          sumX += x;
          sumY += y;
          cnt++;
        }
      }
      topGrid.push(tRow);
      botGrid.push(bRow);
    }

    const cx = cnt > 0 ? sumX / cnt : 0;
    const cy = cnt > 0 ? sumY / cnt : 0;
    shardCentroids.push([cx, cy]);

    for (let ir = 0; ir < radialSteps; ir++) {
      for (let ia = 0; ia < angularSteps; ia++) {
        const t00 = topGrid[ir][ia];
        const t10 = topGrid[ir + 1][ia];
        const t01 = topGrid[ir][ia + 1];
        const t11 = topGrid[ir + 1][ia + 1];
        indices.push(t00, t10, t01, t01, t10, t11);

        const b00 = botGrid[ir][ia];
        const b10 = botGrid[ir + 1][ia];
        const b01 = botGrid[ir][ia + 1];
        const b11 = botGrid[ir + 1][ia + 1];
        indices.push(b00, b01, b10, b01, b11, b10);
      }
    }

    // 外弧边缘壁 + 两条脆裂断口厚度侧壁（脱落翻滚时可见真实蜡饼断裂面厚度！）
    for (let ia = 0; ia < angularSteps; ia++) {
      const t0 = topGrid[radialSteps][ia];
      const t1 = topGrid[radialSteps][ia + 1];
      const b0 = botGrid[radialSteps][ia];
      const b1 = botGrid[radialSteps][ia + 1];
      indices.push(t0, b0, t1, t1, b0, b1);
    }
    for (let ir = 0; ir < radialSteps; ir++) {
      // 左裂面 (ia = 0)
      indices.push(topGrid[ir][0], topGrid[ir + 1][0], botGrid[ir][0]);
      indices.push(topGrid[ir + 1][0], botGrid[ir + 1][0], botGrid[ir][0]);
      // 右裂面 (ia = angularSteps)
      indices.push(
        topGrid[ir][angularSteps],
        botGrid[ir][angularSteps],
        topGrid[ir + 1][angularSteps],
      );
      indices.push(
        topGrid[ir + 1][angularSteps],
        botGrid[ir][angularSteps],
        botGrid[ir + 1][angularSteps],
      );
    }

    const geo = new THREE.BufferGeometry();
    // 将顶点转换到该碎块自身质心局部坐标系，翻滚旋转时绕自身真实质心旋转！
    for (let i = 0; i < verts.length; i += 3) {
      verts[i] -= cx;
      verts[i + 1] -= cy;
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    shardGeos.push(geo);
  }

  // 三条裂隙顶层克制金缮暖光带（双层羽化：中央炽白暖金细丝 + 外沿琥珀微光，仅在 0.06s..0.40s 裂蜡瞬间微亮）
  const crackVerts: number[] = [];
  const crackColors: number[] = [];
  const crackIndices: number[] = [];
  const addRibbon = (halfW: number, rC: number, gC: number, bC: number, zBias: number) => {
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const baseV = crackVerts.length / 3;
      for (let ir = 0; ir <= radialSteps; ir++) {
        const rNorm = ir / radialSteps;
        const phi = boundaryAngle(sIdx, rNorm);
        const r = rNorm * outerRadiusAt(phi) * 0.97;
        const taper = 1 - rNorm * 0.42;
        const nx = -Math.sin(phi) * halfW * taper;
        const ny = Math.cos(phi) * halfW * taper;
        const x = Math.cos(phi) * r;
        const y = Math.sin(phi) * r;
        const z = waxHeightAt(rNorm) + zBias;
        crackVerts.push(x - nx, y - ny, z, x + nx, y + ny, z);
        const radialFade = 1 - Math.pow(rNorm, 2.2) * 0.55;
        crackColors.push(
          rC * radialFade,
          gC * radialFade,
          bC * radialFade,
          rC * radialFade,
          gC * radialFade,
          bC * radialFade,
        );
        if (ir < radialSteps) {
          const i0 = baseV + ir * 2;
          crackIndices.push(i0, i0 + 2, i0 + 1, i0 + 1, i0 + 2, i0 + 3);
        }
      }
    }
  };
  addRibbon(0.0155, 0.88, 0.46, 0.12, 0.0018);
  addRibbon(0.0062, 1.0, 0.94, 0.76, 0.0026);

  const crackGlowGeo = new THREE.BufferGeometry();
  crackGlowGeo.setAttribute('position', new THREE.Float32BufferAttribute(crackVerts, 3));
  crackGlowGeo.setAttribute('color', new THREE.Float32BufferAttribute(crackColors, 3));
  crackGlowGeo.setIndex(crackIndices);
  crackGlowGeo.computeVertexNormals();

  return { shardGeos, shardCentroids, crackGlowGeo };
}

/**
 * 构建双半页绕中央水平折痕铰接的 3D 宣纸信笺网格：
 * - 每半页 28×20 高细分，展开时带有柔和纸张空气弯弧，落定 0° 时完全展平
 * - Group 0: 正面行楷书法面 (+Z)；Group 1: 背面手工宣纸纤维面 (-Z)
 */
interface DeformableHalfLeaf {
  geometry: THREE.BufferGeometry;
  updateFlex: (camberAmp: number) => void;
}

function buildBifoldHalfLeaf(isUpper: boolean, cols = 28, rows = 20): DeformableHalfLeaf {
  const pts = (cols + 1) * (rows + 1);
  const positions = new Float32Array(pts * 2 * 3);
  const normals = new Float32Array(pts * 2 * 3);
  const uvs = new Float32Array(pts * 2 * 2);
  const baseXY = new Float32Array(pts * 2);

  let idx = 0;
  for (let r = 0; r <= rows; r++) {
    const rNorm = r / rows; // 0 在中折线 y=0，1 在自由外缘 (±LETTER_HALF_H)
    const y = isUpper ? rNorm * LETTER_HALF_H : -rNorm * LETTER_HALF_H;
    // 统一整页 UV：上半页 v ∈ [0.5 .. 1.0]，下半页 v ∈ [0.5 .. 0.0]
    const vFront = isUpper ? 0.5 + rNorm * 0.5 : 0.5 - rNorm * 0.5;

    for (let c = 0; c <= cols; c++) {
      const uNorm = c / cols;
      const x = (uNorm - 0.5) * LETTER_BASE_W;
      baseXY[idx * 2] = x;
      baseXY[idx * 2 + 1] = y;

      uvs[idx * 2] = uNorm;
      uvs[idx * 2 + 1] = vFront;

      const bIdx = pts + idx;
      uvs[bIdx * 2] = 1 - uNorm;
      uvs[bIdx * 2 + 1] = vFront;
      idx++;
    }
  }

  const frontIdx: number[] = [];
  const backIdx: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = (r + 1) * (cols + 1) + c;
      const e = d + 1;
      if (isUpper) {
        frontIdx.push(a, b, d, b, e, d);
        backIdx.push(pts + a, pts + d, pts + b, pts + b, pts + d, pts + e);
      } else {
        frontIdx.push(a, d, b, b, d, e);
        backIdx.push(pts + a, pts + b, pts + d, pts + b, pts + e, pts + d);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex([...frontIdx, ...backIdx]);
  geometry.addGroup(0, frontIdx.length, 0); // Group 0: 内页行楷面
  geometry.addGroup(frontIdx.length, backIdx.length, 1); // Group 1: 外背宣纸面

  const paperHalfThick = 0.0022;
  const updateFlex = (camberAmp: number) => {
    let p = 0;
    for (let r = 0; r <= rows; r++) {
      const rNorm = r / rows;
      // 展开途中的空气阻力柔韧弯弧（折线处为 0，自由端微微轻柔弯拱，展平后归零）
      const archZ = Math.sin(rNorm * Math.PI * 0.85) * camberAmp;
      const dArchDy =
        (isUpper ? 1 : -1) *
        ((Math.PI * 0.85) / LETTER_HALF_H) *
        Math.cos(rNorm * Math.PI * 0.85) *
        camberAmp;
      const invN = 1 / Math.hypot(dArchDy, 1);
      const ny = -dArchDy * invN;
      const nz = invN;

      for (let c = 0; c <= cols; c++) {
        const x = baseXY[p * 2];
        const y = baseXY[p * 2 + 1];

        positions[p * 3] = x;
        positions[p * 3 + 1] = y;
        positions[p * 3 + 2] = archZ + paperHalfThick;
        normals[p * 3] = 0;
        normals[p * 3 + 1] = ny;
        normals[p * 3 + 2] = nz;

        const bp = pts + p;
        positions[bp * 3] = x;
        positions[bp * 3 + 1] = y;
        positions[bp * 3 + 2] = archZ - paperHalfThick;
        normals[bp * 3] = 0;
        normals[bp * 3 + 1] = -ny;
        normals[bp * 3 + 2] = -nz;
        p++;
      }
    }
    (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
    geometry.computeBoundingSphere();
  };

  updateFlex(0);
  return { geometry, updateFlex };
}

/**
 * 为宣纸材质注入「袋口真实物理遮挡暗影与明暗交界线连续扫过」着色器钩子
 */
interface PocketShadowUniforms {
  uPocketLipWorldY: { value: number };
  uPocketShadowStrength: { value: number };
  uHandoffFlatBlend: { value: number };
}

function injectPocketMouthShadow(
  mat: THREE.MeshStandardMaterial,
  uniforms: PocketShadowUniforms,
  key: string,
) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPocketLipWorldY = uniforms.uPocketLipWorldY;
    shader.uniforms.uPocketShadowStrength = uniforms.uPocketShadowStrength;
    shader.uniforms.uHandoffFlatBlend = uniforms.uHandoffFlatBlend;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLetterWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vLetterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLetterWorldPos;
        uniform float uPocketLipWorldY;
        uniform float uPocketShadowStrength;
        uniform float uHandoffFlatBlend;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `
        if (uPocketShadowStrength > 0.001) {
          // V 型梯形袋口曲线轮廓：中心弧顶 +0.468，两侧斜翼平滑抬升
          float ax = abs(vLetterWorldPos.x);
          float vLipProfile = uPocketLipWorldY + smoothstep(0.32, 1.52, ax) * 0.46;
          float distAboveLip = vLetterWorldPos.y - vLipProfile;
          // 袋腔深暗环境光遮蔽 + 袋口紧贴暖褐半影明暗交界线连续扫过宣纸
          float cavityAO = smoothstep(-0.20, 0.28, distAboveLip);
          float rimPenumbra = smoothstep(-0.025, 0.085, distAboveLip);
          float shadeFactor = 0.28 + 0.72 * (0.52 * cavityAO + 0.48 * rimPenumbra);
          vec3 warmUmbra = mix(vec3(0.24, 0.18, 0.13), vec3(1.0), clamp((shadeFactor - 0.28) / 0.72, 0.0, 1.0));
          gl_FragColor.rgb *= mix(vec3(1.0), warmUmbra, uPocketShadowStrength);
        }
        if (uHandoffFlatBlend > 0.001) {
          // 展平进入 0° 阅读焦平面后，平滑收敛至与 CSS DOM 信笺完全一致的精确 sRGB 色温与亮度（零色差交接！）
          vec3 lin = clamp(diffuseColor.rgb, 0.0, 1.0);
          vec3 exactSrgb = mix(
            lin * 12.92,
            1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055,
            step(vec3(0.0031308), lin)
          );
          gl_FragColor.rgb = mix(gl_FragColor.rgb, exactSrgb, uHandoffFlatBlend);
        }
        #include <dithering_fragment>`,
      );
  };
}

function quinticInOut(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

interface EnvelopeSceneInnerProps extends CoutureEnvelopeStageProps {
  onSealHoverChange: (hovering: boolean) => void;
}

function EnvelopeSceneInner({
  gift,
  stage,
  measuredLetterRect,
  domLetterEl,
  onStageMilestone,
  onHandoffBlend,
  onHandoffComplete,
  onSealHoverChange,
}: EnvelopeSceneInnerProps) {
  const { gl, scene, camera, size } = useThree();

  const pocketShadowUniforms = useMemo<PocketShadowUniforms>(
    () => ({
      uPocketLipWorldY: { value: 0.468 },
      uPocketShadowStrength: { value: 1.0 },
      uHandoffFlatBlend: { value: 0.0 },
    }),
    [],
  );

  // 1. 程序化 PBR 纹理包与博物馆暖光环境（挂载时创建，卸载时 100% 释放）
  const texBundle = useMemo<EnvelopeTextureBundle>(() => createEnvelopeTextureBundle(gl), [gl]);

  useEffect(() => {
    const prevEnv = scene.environment;
    scene.environment = texBundle.envMap;
    return () => {
      scene.environment = prevEnv;
      texBundle.dispose();
    };
  }, [scene, texBundle]);

  // 2. 动态宣纸内页行楷纹理（基于真实 DOM .gift-letter-sheet 节点逐字排版克隆，确保 3D→DOM 零重影对齐）
  const letterFrontMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const currentLetterTexRef = useRef<THREE.CanvasTexture | null>(null);

  const rebuildLetterFrontTexture = useCallback(() => {
    const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy?.() || 4);
    const wPx = measuredLetterRect?.width ?? Math.min(464, size.width - 28);
    const hPx = measuredLetterRect?.height ?? (gift.letterBody.trim() ? 420 : 340);
    const nextTex = createXuanLetterFrontTexture(gift, wPx, hPx, maxAniso, domLetterEl);
    const prevTex = currentLetterTexRef.current;
    currentLetterTexRef.current = nextTex;
    if (letterFrontMatRef.current) {
      letterFrontMatRef.current.map = nextTex;
      letterFrontMatRef.current.needsUpdate = true;
    }
    if (prevTex) prevTex.dispose();
  }, [domLetterEl, gift, gl, measuredLetterRect?.height, measuredLetterRect?.width, size.width]);

  useEffect(() => {
    rebuildLetterFrontTexture();
    let active = true;
    void ensureXingkaiFontLoaded().then((loaded) => {
      if (loaded && active) rebuildLetterFrontTexture();
    });
    return () => {
      active = false;
    };
  }, [rebuildLetterFrontTexture]);

  useEffect(() => {
    return () => {
      if (currentLetterTexRef.current) {
        currentLetterTexRef.current.dispose();
        currentLetterTexRef.current = null;
      }
    };
  }, []);

  // 3. 构建全部 3D 几何体与物理材质并在卸载时彻底释放
  const assets = useMemo(() => {
    const body = buildEnvelopeBodyGeometries();
    const flap = buildDeformableVFlap(32, 20);
    const seal = buildFracturableWaxSealShards();
    const upperLeaf = buildBifoldHalfLeaf(true, 28, 20);
    const lowerLeaf = buildBifoldHalfLeaf(false, 28, 20);

    // 微米级碎蜡屑与暗金浮尘粒子 (18 颗裂蜡微屑 + 26 颗博物馆暖光浮尘)
    const waxDustCount = 18;
    const waxDustGeo = new THREE.BufferGeometry();
    waxDustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(waxDustCount * 3), 3));
    const waxDustSeeds = Array.from({ length: waxDustCount }, (_, i) => {
      const a = (i / waxDustCount) * Math.PI * 2 + (i % 3) * 0.41;
      const sp = 0.35 + ((i * 7) % 11) * 0.08;
      return {
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.65 + 0.22,
        vz: 0.25 + (i % 5) * 0.09,
      };
    });

    const moteCount = 26;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (((i * 37) % 100) / 100 - 0.5) * 6.2;
      motePos[i * 3 + 1] = (((i * 53) % 100) / 100 - 0.5) * 4.4;
      motePos[i * 3 + 2] = (((i * 29) % 100) / 100 - 0.5) * 2.4 + 0.3;
    }
    const ambientMoteGeo = new THREE.BufferGeometry();
    ambientMoteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));

    // PBR 材质集
    const pocketMat = new THREE.MeshStandardMaterial({
      map: texBundle.pocketAlbedo,
      normalMap: texBundle.pocketNormal,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: texBundle.pocketRoughness,
      metalnessMap: texBundle.pocketMetalness,
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 1.0,
    });

    const backCottonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#201913'),
      normalMap: texBundle.pocketNormal,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughness: 0.89,
      metalness: 0.05,
      envMapIntensity: 0.85,
      transparent: true,
      opacity: 1.0,
    });

    const flapOuterMat = new THREE.MeshStandardMaterial({
      map: texBundle.flapAlbedo,
      normalMap: texBundle.flapNormal,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: texBundle.flapRoughness,
      metalnessMap: texBundle.flapMetalness,
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 2.15,
      transparent: true,
      opacity: 1.0,
    });

    const silkLiningMat = new THREE.MeshPhysicalMaterial({
      map: texBundle.silkAlbedo,
      normalMap: texBundle.silkNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: texBundle.silkRoughness,
      roughness: 0.88,
      metalness: 0.52,
      sheen: 0.76,
      sheenRoughness: 0.32,
      sheenColor: new THREE.Color('#f7dca4'),
      envMapIntensity: 1.55,
      transparent: true,
      opacity: 1.0,
    });

    const waxSealMat = new THREE.MeshPhysicalMaterial({
      map: texBundle.waxAlbedo,
      normalMap: texBundle.waxNormal,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: texBundle.waxRoughness,
      metalnessMap: texBundle.waxMetalness,
      roughness: 1.0,
      metalness: 1.0,
      clearcoat: 0.28,
      clearcoatRoughness: 0.34,
      sheen: 0.36,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color('#e2664a'),
      envMapIntensity: 1.65,
      transparent: true,
      opacity: 1.0,
    });

    const crackGlowMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const waxDustMat = new THREE.PointsMaterial({
      color: new THREE.Color('#f2cd8a'),
      size: 0.028,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const ambientMoteMat = new THREE.PointsMaterial({
      color: new THREE.Color('#e6c288'),
      size: 0.022,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });

    const xuanFrontMat = new THREE.MeshStandardMaterial({
      map: currentLetterTexRef.current ?? texBundle.xuanBackAlbedo,
      normalMap: texBundle.xuanNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: texBundle.xuanRoughness,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.32,
      alphaTest: 0.35,
    });
    injectPocketMouthShadow(xuanFrontMat, pocketShadowUniforms, 'xuan-front-pocket-ao-v2');
    letterFrontMatRef.current = xuanFrontMat;

    const xuanBackMat = new THREE.MeshStandardMaterial({
      map: texBundle.xuanBackAlbedo,
      normalMap: texBundle.xuanNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: texBundle.xuanRoughness,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.36,
      alphaTest: 0.35,
    });
    injectPocketMouthShadow(xuanBackMat, pocketShadowUniforms, 'xuan-back-pocket-ao-v2');

    // 供点击火漆用的不可见精确圆盘碰撞体
    const sealHitGeo = new THREE.CylinderGeometry(SEAL_RADIUS * 1.18, SEAL_RADIUS * 1.18, 0.1, 24);
    sealHitGeo.rotateX(Math.PI * 0.5);
    const sealHitMat = new THREE.MeshBasicMaterial({ visible: false });

    const allGeos: THREE.BufferGeometry[] = [
      body.backGeo,
      body.liningGeo,
      body.cavityRimGeo,
      body.leftWingGeo,
      body.rightWingGeo,
      body.gussetGeo,
      flap.geometry,
      ...seal.shardGeos,
      seal.crackGlowGeo,
      upperLeaf.geometry,
      lowerLeaf.geometry,
      waxDustGeo,
      ambientMoteGeo,
      sealHitGeo,
    ];
    const allMats: THREE.Material[] = [
      pocketMat,
      backCottonMat,
      flapOuterMat,
      silkLiningMat,
      waxSealMat,
      crackGlowMat,
      waxDustMat,
      ambientMoteMat,
      xuanFrontMat,
      xuanBackMat,
      sealHitMat,
    ];

    return {
      body,
      flap,
      seal,
      upperLeaf,
      lowerLeaf,
      waxDustGeo,
      waxDustSeeds,
      ambientMoteGeo,
      pocketMat,
      backCottonMat,
      flapMats: [flapOuterMat, silkLiningMat],
      silkLiningMat,
      waxSealMat,
      crackGlowMat,
      waxDustMat,
      ambientMoteMat,
      letterMats: [xuanFrontMat, xuanBackMat],
      sealHitGeo,
      sealHitMat,
      dispose: () => {
        for (const g of allGeos) g.dispose();
        for (const m of allMats) m.dispose();
      },
    };
  }, [pocketShadowUniforms, texBundle]);

  useEffect(() => {
    return () => {
      envelopeFoley.cancelScheduled();
      assets.dispose();
      delete window.__blossomEnvelopeDebug;
    };
  }, [assets]);

  // 4. 单一连续物理时间轴状态与指针视差追踪
  const envelopeRootRef = useRef<THREE.Group | null>(null);
  const sealGroupRef = useRef<THREE.Group | null>(null);
  const shardRefs = useRef<Array<THREE.Mesh | null>>([null, null, null]);
  const letterRootRef = useRef<THREE.Group | null>(null);
  const upperLeafRef = useRef<THREE.Mesh | null>(null);
  const lowerLeafRef = useRef<THREE.Mesh | null>(null);
  const glintLightRef = useRef<THREE.PointLight | null>(null);
  const ambientMotesRef = useRef<THREE.Points | null>(null);

  const simRef = useRef({
    unsealingActive: false,
    timelineSec: 0,
    scrubSec: null as number | null,
    forcedYawRad: null as number | null,
    forcedPitchRad: null as number | null,
    idleClock: 0,
    entryProgress: 0,
    pointerX: 0,
    pointerY: 0,
    smoothYaw: -0.165, // 默认 -9.5° 立体微斜角，凸显棉纸厚度、火漆高浮雕与烫金光泽
    smoothPitch: 0.088, // +5° 微俯角
    prevFlapRad: 0,
    flapFlexVel: 0,
    flapFlexPos: 0,
    foleyFlapPlayed: false,
    foleySlidePlayed: false,
    foleyChimePlayed: false,
    reportedStage: 'envelope' as GiftCardStage,
    handoffOpacity: 0,
    handoffDone: false,
  });

  // 监听外部状态推进（如点击 DOM 无障碍火漆按钮或重开时同步启动/复位时间轴）
  useEffect(() => {
    const sim = simRef.current;
    if (stage === 'unsealing' && !sim.unsealingActive) {
      sim.unsealingActive = true;
      sim.timelineSec = 0;
      sim.reportedStage = 'unsealing';
      envelopeFoley.playWaxPressAndCrack();
    } else if (stage === 'envelope' || stage === 'transitioning') {
      sim.unsealingActive = false;
      sim.timelineSec = 0;
      sim.foleyFlapPlayed = false;
      sim.foleySlidePlayed = false;
      sim.foleyChimePlayed = false;
      sim.reportedStage = 'envelope';
      sim.handoffOpacity = 0;
      sim.handoffDone = false;
      onHandoffBlend(0);
    }
  }, [onHandoffBlend, stage]);

  // 监听全局鼠标/触屏归一化坐标驱动细腻立体视差与流动烫金高光
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if ( size.width <= 0 || size.height <= 0 ) return;
      simRef.current.pointerX = clamp((e.clientX / size.width) * 2 - 1, -1, 1);
      simRef.current.pointerY = clamp(-((e.clientY / size.height) * 2 - 1), -1, 1);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [size.height, size.width]);

  const handleBreakSeal3D = useCallback(() => {
    const sim = simRef.current;
    if (sim.unsealingActive) return;
    if (stage !== 'envelope' && stage !== 'transitioning') return;
    sim.unsealingActive = true;
    sim.timelineSec = 0;
    sim.reportedStage = 'unsealing';
    onSealHoverChange(false);
    envelopeFoley.playWaxPressAndCrack();
    onStageMilestone('unsealing');
  }, [onSealHoverChange, onStageMilestone, stage]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.04);
    const sim = simRef.current;
    sim.idleClock += dt;
    sim.entryProgress = damp(sim.entryProgress, 1, 5.4, dt);

    // 支持自动化逐帧解剖审查精确跳转任意时间点 t，正常游玩时连续物理推进
    if (sim.scrubSec !== null) {
      sim.timelineSec = sim.scrubSec;
      sim.unsealingActive = sim.scrubSec > 0;
    } else if (sim.unsealingActive) {
      sim.timelineSec += dt;
    }

    const t = sim.unsealingActive ? sim.timelineSec : 0;

    // ==================== A. 响应式相机距离与拆蜡微推运镜 ====================
    const aspect = Math.max(0.36, size.width / Math.max(1, size.height));
    const fovRad = THREE.MathUtils.degToRad(34);
    const tanHalfFov = Math.tan(fovRad * 0.5);
    // 兼顾 1440x900 宽屏与 390x844 竖屏：保证掀盖至最高点与展信全程完整不裁切
    const baseCamZ = Math.max(8.55, 3.98 / (aspect * tanHalfFov));

    // 点击拆蜡 0..0.9s 镜头微推 4.2%，抽信展平阶段平稳锁定黄金焦距
    const pushBlend = smoothstep(t, 0.0, 0.85) * (1 - 0.25 * smoothstep(t, 2.0, 3.0));
    const camZ = baseCamZ * (1 - 0.042 * pushBlend);
    const camBreathY = (1 - smoothstep(t, 0.6, 1.8)) * Math.sin(sim.idleClock * 1.1) * 0.018;
    camera.position.set(0, camBreathY, camZ);
    camera.lookAt(0, 0, 0);

    // ==================== B. 音效与统一状态机里程碑同步（零分段卡顿） ====================
    if (sim.scrubSec === null && sim.unsealingActive) {
      if (!sim.foleyFlapPlayed && t >= 0.44) {
        sim.foleyFlapPlayed = true;
        envelopeFoley.playCottonFlapTurn();
      }
      if (!sim.foleySlidePlayed && t >= 1.04) {
        sim.foleySlidePlayed = true;
        envelopeFoley.playXuanSlideAndUnfold();
      }
      if (!sim.foleyChimePlayed && t >= 2.34) {
        sim.foleyChimePlayed = true;
        envelopeFoley.playSettleWarmChime();
      }

      if (t >= 0.46 && sim.reportedStage === 'unsealing') {
        sim.reportedStage = 'flapping';
        onStageMilestone('flapping');
      } else if (t >= 1.02 && (sim.reportedStage === 'unsealing' || sim.reportedStage === 'flapping')) {
        sim.reportedStage = 'extracting';
        onStageMilestone('extracting');
      }
    }

    // ==================== C. 信封主体立体视差、按压阻尼与退景曲线 ====================
    const hand = liveTelemetry.hand;
    const parallaxInX = hand.detected ? hand.palmNdcX : sim.pointerX;
    const parallaxInY = hand.detected ? hand.palmNdcY : sim.pointerY;

    const idleWeight = 1 - smoothstep(t, 0.25, 1.45);
    const targetYaw =
      sim.forcedYawRad !== null
        ? sim.forcedYawRad
        : (-0.165 + parallaxInX * 0.145) * idleWeight + -0.055 * (1 - idleWeight);
    const targetPitch =
      sim.forcedPitchRad !== null
        ? sim.forcedPitchRad
        : (0.088 - parallaxInY * 0.095) * idleWeight + 0.04 * (1 - idleWeight);

    if (sim.forcedYawRad !== null || sim.scrubSec !== null) {
      sim.smoothYaw = targetYaw;
      sim.smoothPitch = targetPitch;
    } else {
      sim.smoothYaw = damp(sim.smoothYaw, targetYaw, 6.5, dt);
      sim.smoothPitch = damp(sim.smoothPitch, targetPitch, 6.5, dt);
    }

    // 流动烫金掠射副光源随视差大幅扫掠，使压凹 24K 金箔边框、转角花饰与工坊铭牌在倾斜时迸发锐利流动金光
    if (glintLightRef.current) {
      glintLightRef.current.position.set(
        sim.smoothYaw * 14.2,
        -0.15 - sim.smoothPitch * 9.5,
        1.92,
      );
    }

    // 1) 0.00s..0.32s 按压受压微沉与弹性回弹
    const pressImpulse =
      t > 0 && t < 0.36 ? Math.sin(clamp(t / 0.15, 0, 1) * Math.PI) * Math.exp(-t * 6.2) : 0;
    const pressOffsetZ = -0.058 * pressImpulse;
    const pressPitch = 0.036 * pressImpulse;

    // 2) 掀盖时信封微微下移 0.22 保持打开的上盖与袋腔处于黄金构图中心；1.48s..2.44s 空信封带微仰角优雅下沉退入景深之外
    const flapCenterShiftY = -0.22 * smoothstep(t, 0.42, 1.15);
    const retreatU = quinticInOut((t - 1.48) / 0.96); // 1.48s -> 2.44s
    const envPosY =
      (1 - sim.entryProgress) * -0.35 +
      Math.sin(sim.idleClock * 1.35) * 0.015 * idleWeight +
      flapCenterShiftY -
      retreatU * 3.35;
    const envPosZ = pressOffsetZ - retreatU * 1.45;
    const envPitch = sim.smoothPitch + pressPitch + retreatU * 0.25;
    const envYaw = sim.smoothYaw * (1 - retreatU * 0.65);
    const envRoll = -0.018 * idleWeight;

    const envFade = 1 - smoothstep(t, 1.88, 2.40);
    assets.pocketMat.opacity = envFade;
    assets.backCottonMat.opacity = envFade;
    assets.flapMats[0].opacity = envFade;
    assets.silkLiningMat.opacity = envFade;

    if (envelopeRootRef.current) {
      envelopeRootRef.current.position.set(0, envPosY, envPosZ);
      envelopeRootRef.current.rotation.set(envPitch, envYaw, envRoll);
      envelopeRootRef.current.visible = envFade > 0.005;
    }

    // ==================== D. 朱红火漆崩裂、暖金光缝与 3D 碎蜡重力翻滚脱落 ====================
    // 0.05s..0.40s 裂纹内部透出一瞬克制的金缮暖光
    const crackRise = smoothstep(t, 0.05, 0.16);
    const crackDecay = 1 - smoothstep(t, 0.21, 0.42);
    const crackGlow = crackRise * crackDecay;
    assets.crackGlowMat.opacity = crackGlow * 0.96;

    // 3 块真实 3D 碎蜡片：0.08s..0.21s 沿锯齿裂纹崩开微张 -> 0.21s 后在重力 g=-9.2 与角动量下翻滚滑落
    const preSplit = smoothstep(t, 0.08, 0.20) * 0.026;
    const fallTime = Math.max(0, t - 0.21);
    const waxFade = 1 - smoothstep(t, 0.72, 0.98);
    assets.waxSealMat.opacity = waxFade;

    const shardThrowSpecs = [
      { vx: 0.38, vy: 0.12, vz: 0.30, wx: 5.4, wy: -3.8, wz: -4.6 },
      { vx: -0.44, vy: 0.06, vz: 0.34, wx: 4.8, wy: 4.2, wz: 5.1 },
      { vx: 0.08, vy: -0.26, vz: 0.28, wx: -6.2, wy: 2.6, wz: -3.9 },
    ];

    for (let i = 0; i < 3; i++) {
      const mesh = shardRefs.current[i];
      if (!mesh) continue;
      const [cx, cy] = assets.seal.shardCentroids[i];
      const cLen = Math.max(0.01, Math.hypot(cx, cy));
      const dirX = cx / cLen;
      const dirY = cy / cLen;
      const sp = shardThrowSpecs[i];

      const px = cx + dirX * preSplit + sp.vx * fallTime;
      const py = cy + dirY * preSplit + sp.vy * fallTime - 0.5 * 9.2 * fallTime * fallTime;
      const pz = preSplit * 0.35 + sp.vz * fallTime;

      mesh.position.set(px, py, pz);
      mesh.rotation.set(sp.wx * fallTime, sp.wy * fallTime, sp.wz * fallTime);
      mesh.visible = waxFade > 0.005;
    }

    // 18 颗极细微米蜡屑/金粉在空气阻尼下缓慢飘散
    const dustAttr = assets.waxDustGeo.getAttribute('position') as THREE.BufferAttribute;
    if (t > 0.12 && t < 1.15) {
      const dtDust = t - 0.12;
      const dragSpan = (1 - Math.exp(-3.1 * dtDust)) / 3.1;
      for (let i = 0; i < assets.waxDustSeeds.length; i++) {
        const sd = assets.waxDustSeeds[i];
        dustAttr.setXYZ(
          i,
          sd.vx * dragSpan,
          SEAL_CENTER_Y + sd.vy * dragSpan - 0.38 * dtDust * dtDust,
          SEAL_BASE_Z + 0.04 + sd.vz * dragSpan,
        );
      }
      dustAttr.needsUpdate = true;
      assets.waxDustMat.opacity = smoothstep(t, 0.12, 0.18) * (1 - smoothstep(t, 0.55, 1.05)) * 0.78;
    } else {
      assets.waxDustMat.opacity = 0;
    }

    // ==================== E. 重叠起盖与高细分纸面弧形弯曲（0.33s – 1.28s） ====================
    // 0.33s..0.48s 失去火漆束缚瞬间微弹 6.5° (Anticipation)；0.46s..1.25s 平滑掀至 173° 并带柔韧缓冲
    let flapDeg = 0;
    if (t > 0.32) {
      const popAnticipation = smoothstep(t, 0.32, 0.46) * 6.8;
      const mainSweepU = quinticInOut((t - 0.45) / 0.78); // 0.45s -> 1.23s
      // 落定 173° 时轻微柔韧过冲缓冲 (Follow-through)
      const settleT = Math.max(0, t - 1.16);
      const settleBounce =
        t > 1.16 ? Math.sin(settleT * 9.5) * Math.exp(-settleT * 5.5) * 2.6 : 0;
      flapDeg = popAnticipation + mainSweepU * (173.2 - 6.8) + settleBounce;
    }
    const flapRad = THREE.MathUtils.degToRad(flapDeg);

    // 纸张尖角滞后折痕的柔韧弯曲弧度：掀盖加速期向后弯拱 (-0.48 rad)，越过顶峰落定后带自然微弧 (+0.06 rad)
    let targetFlex = 0;
    if (sim.scrubSec !== null) {
      const sweepBell = Math.sin(clamp((t - 0.44) / 0.78, 0, 1) * Math.PI);
      targetFlex = -0.48 * sweepBell + 0.06 * smoothstep(t, 1.08, 1.32);
      sim.flapFlexPos = targetFlex;
    } else {
      const angVel = (flapRad - sim.prevFlapRad) / Math.max(dt, 0.001);
      sim.prevFlapRad = flapRad;
      targetFlex = clamp(-angVel * 0.118, -0.50, 0.18) + 0.058 * smoothstep(t, 1.08, 1.35);
      sim.flapFlexPos = damp(sim.flapFlexPos, targetFlex, 11.5, dt);
    }
    assets.flap.updateDeformation(flapRad, sim.flapFlexPos);

    // ==================== F. 重叠抽信 + 袋口明暗交界线 + 空中折纸展开 + 1:1 DOM 零跳变锁定 ====================
    // 精确解算目标 DOM 信笺在当前相机焦距下的三维投影世界坐标与尺寸
    const zLetterFinal = 0.82;
    const visHAtFinal = 2 * (camZ - zLetterFinal) * tanHalfFov;
    const visWAtFinal = visHAtFinal * aspect;

    const vw = measuredLetterRect?.viewportW || size.width || 1440;
    const vh = measuredLetterRect?.viewportH || size.height || 900;
    const domW = measuredLetterRect?.width || Math.min(464, vw - 28);
    const domH = measuredLetterRect?.height || (gift.letterBody.trim() ? 420 : 340);
    const domCx = measuredLetterRect?.centerX ?? vw * 0.5;
    const domCy = measuredLetterRect?.centerY ?? vh * 0.5;

    const targetWorldW = (domW / vw) * visWAtFinal;
    const targetWorldH = (domH / vh) * visHAtFinal;
    const targetWorldX = ((domCx - vw * 0.5) / vw) * visWAtFinal;
    const targetWorldY = -((domCy - vh * 0.5) / vh) * visHAtFinal;

    // 抽信两段摩擦速度曲线：1.04s..1.44s 袋内纸面微阻滞缓起（确保 1.10s 165° 露内衬时信纸仍在袋口下方零提前露头！）-> 1.40s..1.90s 阻力骤减轻盈滑出！
    const slidePhase1 = smoothstep(t, 1.04, 1.44) * 0.44;
    const slidePhase2 = quinticInOut((t - 1.40) / 0.50) * 0.56;
    const extractU = clamp(slidePhase1 + slidePhase2, 0, 1);

    // 脱离袋口后 (1.66s..2.46s) 沿中折线从 179.65° 紧贴对折态平滑展开至 0° 完全平整阅读面
    const unfoldU = quinticInOut((t - 1.66) / 0.80);
    const upperFoldRad = lerp(THREE.MathUtils.degToRad(179.65), 0, unfoldU);

    // 展开途中两半页呈优雅 V 型对称舒展并伴随轻柔空气弯弧（袋内时严格为 0 杜绝任何 Z 向鼓出，落定时完全归零）
    const unfoldBell = Math.sin(unfoldU * Math.PI);
    assets.upperLeaf.updateFlex(-0.042 * unfoldBell);
    assets.lowerLeaf.updateFlex(0.032 * unfoldBell);

    // 信笺空间轨迹：
    // t <= 1.62s：严格沿信封袋腔深度平面 z_local = -0.025 (介于丝绸内衬 -0.034 与前袋 +0.013..+0.028 之间，留足 >0.032 安全净空，100% 物理深度遮挡零穿袋！)
    // t > 1.62s：脱离袋口最高点后向前推进至 zLetterFinal 并平滑归中至 DOM 信笺精确投影框
    const freeSpaceBlend = quinticInOut((t - 1.62) / 0.94);

    // 初始折痕位于 y_local = +0.20 (底边 -1.00 > 腔底 -1.04，顶折线 +0.20 < 袋口圆拱 +0.468)，抽出至 y_local = +1.82 (底边 +0.62 > 袋口 +0.468)
    const inSlotLocalY = lerp(0.20, 1.82, extractU);
    const inSlotLocalZ = -0.025 + smoothstep(t, 1.56, 1.82) * 0.068;

    // 将袋槽局部位置变换到世界空间，再与自由阅读焦平面位置平滑插值
    const slotVec = new THREE.Vector3(0, inSlotLocalY, inSlotLocalZ);
    if (envelopeRootRef.current) {
      envelopeRootRef.current.updateMatrixWorld();
      slotVec.applyMatrix4(envelopeRootRef.current.matrixWorld);
    }

    const letterPosX = lerp(slotVec.x, targetWorldX, freeSpaceBlend);
    const letterPosY = lerp(slotVec.y, targetWorldY, freeSpaceBlend);
    const letterPosZ = lerp(slotVec.z, zLetterFinal, freeSpaceBlend);

    // 旋转从信封倾斜姿态平滑过渡到正对相机的 0° 黄金阅读平面（展纸中段带 -18° 舒展仰角）
    const midUnfoldTiltX = -0.32 * unfoldBell;
    const letterPitch = lerp(envPitch, 0, freeSpaceBlend) + midUnfoldTiltX * (1 - smoothstep(t, 2.35, 2.66));
    const letterYaw = lerp(envYaw, 0, freeSpaceBlend);
    const letterRoll = lerp(envRoll, 0, freeSpaceBlend);

    // 尺寸从袋内收纳尺寸平滑过渡到与 DOM 信笺 sub-pixel 1:1 重合的世界尺寸
    const scaleBlend = quinticInOut((t - 1.66) / 0.92);
    const scaleX = lerp(1.0, targetWorldW / LETTER_BASE_W, scaleBlend);
    const scaleY = lerp(1.0, targetWorldH / LETTER_BASE_H, scaleBlend);

    if (letterRootRef.current) {
      letterRootRef.current.position.set(letterPosX, letterPosY, letterPosZ);
      letterRootRef.current.rotation.set(letterPitch, letterYaw, letterRoll);
      letterRootRef.current.scale.set(scaleX, scaleY, 1);
      // t = 0..0.98s 上盖尚未完全掀开、信纸静止在暗腔最深处时无需渲染，进一步消除任何阴影渗漏风险并节省 DrawCall
      letterRootRef.current.visible = t >= 0.98;
    }
    if (upperLeafRef.current) {
      upperLeafRef.current.rotation.x = upperFoldRad;
    }

    // 更新袋口光影遮挡明暗交界线世界高度与强度，以及展平后向 DOM 精确 sRGB 色彩空间的平滑收敛系数
    pocketShadowUniforms.uPocketLipWorldY.value = envPosY + 0.445;
    pocketShadowUniforms.uPocketShadowStrength.value = 1 - smoothstep(t, 1.72, 2.12);
    pocketShadowUniforms.uHandoffFlatBlend.value = smoothstep(t, 2.48, 2.84);

    // ==================== G. 环境暗金微尘缓慢漂浮 ====================
    if (ambientMotesRef.current) {
      ambientMotesRef.current.rotation.y = sim.idleClock * 0.035;
      ambientMotesRef.current.position.y = Math.sin(sim.idleClock * 0.4) * 0.06;
    }

    // ==================== H. 3D 宣纸 → DOM 高清行楷信笺零跳变交叉溶解交接 ====================
    const nextHandoffOpacity = easeOutCubic((t - 2.86) / 0.24); // 2.86s..3.10s 像素锁定零位移溶解
    if (Math.abs(nextHandoffOpacity - sim.handoffOpacity) > 0.004 || nextHandoffOpacity === 0 || nextHandoffOpacity === 1) {
      sim.handoffOpacity = nextHandoffOpacity;
      onHandoffBlend(nextHandoffOpacity);
    }

    if (sim.scrubSec === null && sim.unsealingActive && !sim.handoffDone && t >= 3.14) {
      sim.handoffDone = true;
      onHandoffBlend(1);
      onStageMilestone('letter');
      onHandoffComplete();
    }

    // 更新调试与自动化逐帧审计只读遥测（零私密字段）
    window.__blossomEnvelopeDebug = {
      timelineSec: Number(t.toFixed(3)),
      isUnsealing: sim.unsealingActive,
      paused: sim.scrubSec !== null,
      flapAngleDeg: Number(flapDeg.toFixed(2)),
      letterExtractProgress: Number(extractU.toFixed(3)),
      letterUnfoldDeg: Number((180 - THREE.MathUtils.radToDeg(upperFoldRad)).toFixed(2)),
      sealCrackProgress: Number(clamp((t - 0.06) / 0.35, 0, 1).toFixed(3)),
      handoffOpacity: Number(sim.handoffOpacity.toFixed(3)),
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
      drawCalls: gl.info.render.calls,
      triggerBreakSeal: handleBreakSeal3D,
      setScrubTime: (sec: number | null) => {
        simRef.current.scrubSec = sec;
        if (sec === null || sec <= 0) {
          simRef.current.reportedStage = 'envelope';
          onStageMilestone('envelope');
        } else if (sec < 0.46) {
          simRef.current.reportedStage = 'unsealing';
          onStageMilestone('unsealing');
        } else if (sec < 1.04) {
          simRef.current.reportedStage = 'flapping';
          onStageMilestone('flapping');
        } else if (sec < 3.12) {
          simRef.current.reportedStage = 'extracting';
          onStageMilestone('extracting');
        } else {
          simRef.current.reportedStage = 'letter';
          onStageMilestone('letter');
        }
      },
      setForcedTilt: (yawDeg: number | null, pitchDeg: number | null = null) => {
        simRef.current.forcedYawRad = yawDeg === null ? null : THREE.MathUtils.degToRad(yawDeg);
        simRef.current.forcedPitchRad = pitchDeg === null ? null : THREE.MathUtils.degToRad(pitchDeg);
      },
    };
  });

  return (
    <>
      {/* 三点博物馆暖金展柜布光 + 2048 软阴影贴图 */}
      <ambientLight color="#ffe9c8" intensity={0.42} />

      {/* 1. 主暖聚光灯：投射盖沿紧贴阴影、火漆立体投影与折纸自阴影 */}
      <directionalLight
        color="#fff0d4"
        intensity={2.35}
        position={[-1.65, 3.35, 3.65]}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={0.6}
        shadow-camera-far={11}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.8}
        shadow-camera-bottom={-2.6}
        shadow-bias={-0.00035}
        shadow-normalBias={0.008}
        shadow-radius={3.2}
      />

      {/* 2. 视差联动烫金掠射聚光灯：倾斜信封时扫出流动锐利 24K 金箔高光 */}
      <pointLight
        ref={glintLightRef}
        color="#ffebb8"
        intensity={12.5}
        distance={8.2}
        decay={1.55}
        position={[1.8, 0.4, 1.92]}
      />

      {/* 3. 背侧轮廓暖金勾边光 + 冷灰柔补光：凸显纸张厚度倒角与立体层次 */}
      <directionalLight color="#ffd28e" intensity={1.15} position={[2.4, 2.2, -2.6]} />
      <directionalLight color="#c9d6ee" intensity={0.34} position={[-2.6, -1.2, 2.2]} />

      {/* 缓慢漂浮的暗金微尘 */}
      <points ref={ambientMotesRef} geometry={assets.ambientMoteGeo} material={assets.ambientMoteMat} />

      {/* 信封物理多层总成 */}
      <group ref={envelopeRootRef}>
        {/* 后壁与封闭厚度边条 */}
        <mesh geometry={assets.body.backGeo} material={assets.backCottonMat} receiveShadow castShadow />
        <mesh geometry={assets.body.cavityRimGeo} material={assets.backCottonMat} receiveShadow />
        <mesh geometry={assets.body.liningGeo} material={assets.silkLiningMat} receiveShadow />

        {/* 前袋三层真实叠折（左折耳 -> 右折耳 -> 底部梯形兜，自然形成顶部物理袋口并遮挡袋内折信） */}
        <mesh geometry={assets.body.leftWingGeo} material={assets.pocketMat} castShadow receiveShadow />
        <mesh geometry={assets.body.rightWingGeo} material={assets.pocketMat} castShadow receiveShadow />
        <mesh geometry={assets.body.gussetGeo} material={assets.pocketMat} castShadow receiveShadow />

        {/* 高细分可弯曲双面 V 型上盖（外棉纸+压凹烫金 / 侧切纸厚 / 内暗金丝绸提花） */}
        <mesh geometry={assets.flap.geometry} material={assets.flapMats} castShadow receiveShadow />

        {/* 雕塑级 3D 朱红鎏金莲花火漆印（3 块无缝咬合可碎裂蜡块 + 顶面金缮暖光裂纹） */}
        <group ref={sealGroupRef} position={[0, SEAL_CENTER_Y, SEAL_BASE_Z]}>
          <mesh geometry={assets.seal.crackGlowGeo} material={assets.crackGlowMat} />
          {assets.seal.shardGeos.map((geo, idx) => (
            <mesh
              key={`wax-shard-${idx}`}
              ref={(el) => {
                shardRefs.current[idx] = el;
              }}
              geometry={geo}
              material={assets.waxSealMat}
              castShadow
              receiveShadow
            />
          ))}
          {/* 3D 火漆射线点击热区 */}
          <mesh
            geometry={assets.sealHitGeo}
            material={assets.sealHitMat}
            onClick={(e) => {
              e.stopPropagation();
              handleBreakSeal3D();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              if (!simRef.current.unsealingActive) onSealHoverChange(true);
            }}
            onPointerOut={() => onSealHoverChange(false)}
          />
        </group>

        {/* 裂蜡微米蜡屑/金粉 */}
        <points geometry={assets.waxDustGeo} material={assets.waxDustMat} />
      </group>

      {/* 双半页中折线铰接 3D 宣纸信笺（抽出前 100% 藏于前袋后，抽出后空中展开并与 DOM 1:1 零跳变交接） */}
      <group ref={letterRootRef}>
        <mesh
          ref={lowerLeafRef}
          geometry={assets.lowerLeaf.geometry}
          material={assets.letterMats}
          castShadow
          receiveShadow
        />
        <mesh
          ref={upperLeafRef}
          geometry={assets.upperLeaf.geometry}
          material={assets.letterMats}
          castShadow
          receiveShadow
        />
      </group>
    </>
  );
}

export function CoutureEnvelopeStage(props: CoutureEnvelopeStageProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const handleSealHoverChange = useCallback((hovering: boolean) => {
    if (wrapRef.current) {
      wrapRef.current.style.cursor = hovering ? 'pointer' : 'default';
    }
  }, []);

  return (
    <div ref={wrapRef} className="gift-3d-canvas-wrap">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 34, near: 0.2, far: 45, position: [0, 0, 9.0] }}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <EnvelopeSceneInner {...props} onSealHoverChange={handleSealHoverChange} />
      </Canvas>
    </div>
  );
}

export default CoutureEnvelopeStage;
