import * as THREE from 'three';

const { sin, cos, exp, pow, max, min, sqrt, PI } = Math;

export interface LotusEnvBundle {
  sharpTex: THREE.DataTexture;
  roughTex: THREE.DataTexture;
  dispose: () => void;
}

/**
 * 统一三光同轴主光源方向（同时驱动 IBL 金色吸积盘弧、Cook-Torrance GGX 直接主光、2048 正交自阴影相机）：
 * 左前上方 3/4 电影雕塑布光，使花瓣外甲倒角、蓝宝石薄刃透射与圣坛分度盘呈现立体冷暖对撞。
 */
export const KEY_LIGHT_DIR = new THREE.Vector3(-0.38, 0.44, 0.81).normalize();
export const SKY_RIM_DIR = new THREE.Vector3(0.68, 0.56, -0.47).normalize();

/**
 * 生成高动态宇宙环境反射图（RGBM 编码，HDR 上限 8.0）：
 * - 精准对准 KEY_LIGHT_DIR 倾斜吸积盘金弧（含事件视界暗影核与多普勒增亮）
 * - 对侧冷冰蓝银河漫反射带 + 两个太空摄影级冷色轮廓天光软箱 + 260 颗微距星芒点光源
 * - 同步预滤波一张低频漫反射/粗金属环境图 (roughTex)，实现零运行时开销的双层物理 IBL
 */
export function createLotusCosmicIBL(keyDir: THREE.Vector3 = KEY_LIGHT_DIR): LotusEnvBundle {
  const SW = 512;
  const SH = 256;
  const sharpRGB = new Float32Array(SW * SH * 3);

  const bh = keyDir.clone().normalize();
  const diskTilt = new THREE.Euler(0.08, 0, 0.24, 'XYZ');
  const diskNormal = new THREE.Vector3(0, 1, 0).applyEuler(diskTilt).normalize();
  const diskRight = new THREE.Vector3().crossVectors(diskNormal, bh).normalize();
  const diskUp = new THREE.Vector3().crossVectors(bh, diskRight).normalize();

  const galNormal = new THREE.Vector3(-0.34, 0.88, 0.33).normalize();
  const rimSkyDir = SKY_RIM_DIR;
  const rimCoolDir = new THREE.Vector3(-0.76, -0.18, -0.62).normalize();

  const dir = new THREE.Vector3();

  for (let y = 0; y < SH; y++) {
    const v = (y + 0.5) / SH;
    const phi = v * PI;
    const sinPhi = sin(phi);
    const cosPhi = cos(phi);

    for (let x = 0; x < SW; x++) {
      const u = (x + 0.5) / SW;
      const theta = (u - 0.5) * PI * 2;
      dir.set(sinPhi * cos(theta), cosPhi, sinPhi * sin(theta));

      let r = 0.014;
      let g = 0.020;
      let b = 0.036;

      const gLat = dir.dot(galNormal);
      const galBand = exp(-gLat * gLat * 5.0);
      const galWave = 0.72 + 0.28 * sin(theta * 3.0 + cosPhi * 4.5) * cos(theta * 2.0 - phi * 2.5);
      r += 0.15 * galBand * galWave;
      g += 0.26 * galBand * galWave;
      b += 0.43 * galBand * galWave;

      const rim1 = max(dir.dot(rimSkyDir), 0);
      const rim2 = max(dir.dot(rimCoolDir), 0);
      const s1 = pow(rim1, 4.0) * 0.58 + pow(rim1, 16.0) * 0.68;
      const s2 = pow(rim2, 4.5) * 0.40;
      r += 0.44 * s1 + 0.26 * s2;
      g += 0.68 * s1 + 0.42 * s2;
      b += 0.96 * s1 + 0.66 * s2;

      const bhDot = dir.dot(bh);
      if (bhDot > 0.18) {
        const px = dir.dot(diskRight);
        const py = dir.dot(diskUp);
        const angR = sqrt(px * px + py * py);

        const doppler = 1.0 + 0.65 * max(-px / max(angR, 0.05), -0.6);
        const diskRibbon = exp(-pow(py / 0.058, 2)) * exp(-pow((angR - 0.18) / 0.27, 2)) * max(bhDot, 0);
        const photonRing = exp(-pow((angR - 0.088) / 0.016, 2)) * 1.48;
        const halo = exp(-angR * angR * 11.5) * 0.56;
        const shadowMask = 1.0 - exp(-pow(angR / 0.070, 6));

        const goldE = (diskRibbon * 3.15 * doppler + halo) * shadowMask;
        const hotE = (photonRing * 1.92 + diskRibbon * 1.65 * max(doppler - 0.6, 0)) * shadowMask;

        r += goldE * 1.05 + hotE * 1.25;
        g += goldE * 0.72 + hotE * 1.06;
        b += goldE * 0.38 + hotE * 0.80;
      }

      const idx = (y * SW + x) * 3;
      sharpRGB[idx] = r;
      sharpRGB[idx + 1] = g;
      sharpRGB[idx + 2] = b;
    }
  }

  let seed = 77131;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 260; i++) {
    const sx = Math.floor(rnd() * SW);
    const sy = Math.floor(rnd() * SH);
    const bright = 0.8 + pow(rnd(), 3.0) * 4.5;
    const warm = rnd();
    const sr = bright * (0.78 + 0.35 * warm);
    const sg = bright * (0.86 + 0.12 * warm);
    const sb = bright * (1.12 - 0.35 * warm);
    for (let dy = -1; dy <= 1; dy++) {
      const py = min(max(sy + dy, 0), SH - 1);
      for (let dx = -1; dx <= 1; dx++) {
        const px = (sx + dx + SW) % SW;
        const w = dx === 0 && dy === 0 ? 1.0 : 0.25;
        const idx = (py * SW + px) * 3;
        sharpRGB[idx] += sr * w;
        sharpRGB[idx + 1] += sg * w;
        sharpRGB[idx + 2] += sb * w;
      }
    }
  }

  const RW = 128;
  const RH = 64;
  const roughRGB = new Float32Array(RW * RH * 3);
  const sampleSharp = (u: number, v: number, out: [number, number, number]) => {
    const fx = (((u % 1) + 1) % 1) * SW;
    const fy = min(max(v, 0.001), 0.999) * (SH - 1);
    const x0 = Math.floor(fx) % SW;
    const y0 = Math.floor(fy);
    const idx = (y0 * SW + x0) * 3;
    out[0] = sharpRGB[idx];
    out[1] = sharpRGB[idx + 1];
    out[2] = sharpRGB[idx + 2];
  };

  const tmp: [number, number, number] = [0, 0, 0];
  for (let y = 0; y < RH; y++) {
    const v0 = (y + 0.5) / RH;
    for (let x = 0; x < RW; x++) {
      const u0 = (x + 0.5) / RW;
      let ar = 0;
      let ag = 0;
      let ab = 0;
      let wSum = 0;
      for (let ky = -3; ky <= 3; ky++) {
        const dv = ky * 0.042;
        const wy = exp(-ky * ky * 0.28);
        for (let kx = -4; kx <= 4; kx++) {
          const du = kx * 0.036;
          const w = wy * exp(-kx * kx * 0.22);
          sampleSharp(u0 + du, v0 + dv, tmp);
          ar += tmp[0] * w;
          ag += tmp[1] * w;
          ab += tmp[2] * w;
          wSum += w;
        }
      }
      const idx = (y * RW + x) * 3;
      roughRGB[idx] = ar / wSum;
      roughRGB[idx + 1] = ag / wSum;
      roughRGB[idx + 2] = ab / wSum;
    }
  }

  const packRGBM = (src: Float32Array, w: number, h: number): THREE.DataTexture => {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const r = max(src[i * 3], 0) / 8.0;
      const g = max(src[i * 3 + 1], 0) / 8.0;
      const b = max(src[i * 3 + 2], 0) / 8.0;
      const m = min(max(max(r, max(g, b)), 1e-4), 1.0);
      const mByte = Math.ceil(m * 255);
      const mNorm = mByte / 255;
      data[i * 4] = Math.round(min(r / mNorm, 1.0) * 255);
      data[i * 4 + 1] = Math.round(min(g / mNorm, 1.0) * 255);
      data[i * 4 + 2] = Math.round(min(b / mNorm, 1.0) * 255);
      data[i * 4 + 3] = mByte;
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const sharpTex = packRGBM(sharpRGB, SW, SH);
  const roughTex = packRGBM(roughRGB, RW, RH);

  return {
    sharpTex,
    roughTex,
    dispose: () => {
      sharpTex.dispose();
      roughTex.dispose();
    },
  };
}
