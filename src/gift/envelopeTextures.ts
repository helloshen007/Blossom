import * as THREE from 'three';
import type { GiftConfigV1 } from './giftConfig';

/**
 * 确定性伪随机生成器（保证每次生成的棉纸纤维、火漆肌理与丝绸织纹稳定一致）
 */
function createRng(seedInit = 20261227) {
  let s = seedInit >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * 将单通道浮点高度图转换为标准切线空间法线贴图 DataTexture
 */
function heightFieldToNormalTexture(
  height: Float32Array,
  width: number,
  heightPx: number,
  strength: number,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const data = new Uint8Array(width * heightPx * 4);
  for (let y = 0; y < heightPx; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < heightPx - 1 ? y + 1 : heightPx - 1;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;

      const hL = height[y * width + xm];
      const hR = height[y * width + xp];
      const hU = height[ym * width + x];
      const hD = height[yp * width + x];

      const dx = (hR - hL) * strength;
      const dy = (hD - hU) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, heightPx, THREE.RGBAFormat);
  // 关键对齐：与 THREE.CanvasTexture (默认 flipY=true) 保持严格一致的 WebGL 行序，杜绝压凹烫金法线上下镜像错位！
  tex.flipY = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return [c, ctx];
}

function canvasToTexture(
  canvas: HTMLCanvasElement,
  srgb: boolean,
  anisotropy = 4,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function paintHandmadeCottonBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  baseDark = '#1b1510',
  baseMid = '#282018',
): Float32Array {
  const rng = createRng(seed);
  const grad = ctx.createLinearGradient(0, 0, w * 0.85, h);
  grad.addColorStop(0, baseMid);
  grad.addColorStop(0.52, '#211a14');
  grad.addColorStop(1, baseDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 手工棉浆云团密度自然不均感
  for (let i = 0; i < 160; i++) {
    const cx = rng() * w;
    const cy = rng() * h;
    const rad = 26 + rng() * 98;
    const light = rng() > 0.46;
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    rg.addColorStop(0, light ? 'rgba(222, 186, 134, 0.036)' : 'rgba(5, 4, 3, 0.062)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const laidWave = Math.sin(y * 0.62) * 0.075;
    for (let x = 0; x < w; x++) {
      const grain = (rng() - 0.5) * 0.3 + Math.sin(x * 0.14 + y * 0.08) * 0.055;
      height[y * w + x] = laidWave + grain;
    }
  }

  // 2,800 根长绒棉麻交织纤维
  ctx.lineCap = 'round';
  for (let i = 0; i < 2800; i++) {
    const x0 = rng() * w;
    const y0 = rng() * h;
    const len = 7 + rng() * 25;
    const ang = rng() * Math.PI * 2;
    const curve = (rng() - 0.5) * 0.55;
    const x1 = x0 + Math.cos(ang) * len * 0.5;
    const y1 = y0 + Math.sin(ang) * len * 0.5;
    const x2 = x0 + Math.cos(ang + curve) * len;
    const y2 = y0 + Math.sin(ang + curve) * len;

    const warmFiber = rng() > 0.35;
    ctx.strokeStyle = warmFiber
      ? `rgba(224, 190, 142, ${(0.028 + rng() * 0.048).toFixed(3)})`
      : `rgba(10, 7, 5, ${(0.045 + rng() * 0.055).toFixed(3)})`;
    ctx.lineWidth = 0.55 + rng() * 1.0;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();

    const steps = Math.max(4, Math.floor(len * 0.6));
    const ridge = warmFiber ? 0.24 : -0.15;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const iu = 1 - u;
      const px = Math.round(iu * iu * x0 + 2 * iu * u * x1 + u * u * x2);
      const py = Math.round(iu * iu * y0 + 2 * iu * u * y1 + u * u * y2);
      if (px >= 0 && px < w && py >= 0 && py < h) {
        height[py * w + px] += ridge;
      }
    }
  }

  return height;
}

function strokeCornerFleuron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number,
  size: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, 0);
  ctx.lineTo(size, 0);
  ctx.moveTo(4, size * 0.68);
  ctx.quadraticCurveTo(4, 4, size * 0.68, 4);
  ctx.moveTo(0, 0);
  ctx.lineTo(size * 0.44, size * 0.44);
  ctx.stroke();
  ctx.restore();
}

export interface EnvelopeTextureBundle {
  envMap: THREE.Texture;
  pocketAlbedo: THREE.CanvasTexture;
  pocketNormal: THREE.DataTexture;
  pocketRoughness: THREE.CanvasTexture;
  pocketMetalness: THREE.CanvasTexture;

  flapAlbedo: THREE.CanvasTexture;
  flapNormal: THREE.DataTexture;
  flapRoughness: THREE.CanvasTexture;
  flapMetalness: THREE.CanvasTexture;

  silkAlbedo: THREE.CanvasTexture;
  silkNormal: THREE.DataTexture;
  silkRoughness: THREE.CanvasTexture;

  waxAlbedo: THREE.CanvasTexture;
  waxNormal: THREE.DataTexture;
  waxRoughness: THREE.CanvasTexture;
  waxMetalness: THREE.CanvasTexture;

  xuanBackAlbedo: THREE.CanvasTexture;
  xuanNormal: THREE.DataTexture;
  xuanRoughness: THREE.CanvasTexture;

  dispose: () => void;
}

export function createEnvelopeTextureBundle(gl: THREE.WebGLRenderer): EnvelopeTextureBundle {
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy?.() || 4);
  const disposables: Array<{ dispose: () => void }> = [];

  // ==================== 1. 高对比度博物馆定向光条 PMREM 环境球 ====================
  // 暗环境底色 + 锐利斜向暖金展柜灯带：使烫金线条在正视与斜倾之间产生鲜明的流动金属高光反差！
  const [envCanvas, envCtx] = makeCanvas(512, 256);
  const bgGrad = envCtx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0.0, '#1e160f');
  bgGrad.addColorStop(0.45, '#120e0a');
  bgGrad.addColorStop(1.0, '#090705');
  envCtx.fillStyle = bgGrad;
  envCtx.fillRect(0, 0, 512, 256);

  // 高对比度定向反射光带（随信封 yaw 倾斜 ±12° 时从左向右横扫金箔）
  envCtx.save();
  envCtx.translate(308, 86);
  envCtx.rotate(-0.32);
  const barG = envCtx.createLinearGradient(0, -24, 0, 24);
  barG.addColorStop(0, 'rgba(255, 232, 180, 0)');
  barG.addColorStop(0.35, 'rgba(255, 242, 208, 0.92)');
  barG.addColorStop(0.5, '#ffffff');
  barG.addColorStop(0.65, 'rgba(255, 236, 190, 0.92)');
  barG.addColorStop(1, 'rgba(255, 232, 180, 0)');
  envCtx.fillStyle = barG;
  envCtx.fillRect(-130, -24, 260, 48);
  envCtx.restore();

  // 次级柔和暖金补光斑
  const secG = envCtx.createRadialGradient(132, 66, 0, 132, 66, 72);
  secG.addColorStop(0, 'rgba(255, 232, 186, 0.68)');
  secG.addColorStop(1, 'rgba(0, 0, 0, 0)');
  envCtx.fillStyle = secG;
  envCtx.beginPath();
  envCtx.arc(132, 66, 72, 0, Math.PI * 2);
  envCtx.fill();

  const equirectTex = canvasToTexture(envCanvas, true, 1);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirectTex);
  equirectTex.dispose();
  pmrem.dispose();
  disposables.push(envRT);

  // ==================== 2. 信封前袋：棉纸 + 叠折接触 AO + 24K 压凹烫金 ====================
  const pw = 1024;
  const ph = 658;
  const [pAlbC, pAlb] = makeCanvas(pw, ph);
  const pHeight = paintHandmadeCottonBase(pAlb, pw, ph, 1011, '#18120d', '#251d16');

  const toPxX = (u: number) => u * pw;
  const toPxY = (v: number) => (1 - v) * ph;
  const gussetVTop = (0.42 + 1.08) / 2.16;
  const gussetUL = (-0.38 + 1.68) / 3.36;
  const gussetUR = (0.38 + 1.68) / 3.36;

  // 在梯形底兜与左右折耳叠缝外侧烘焙柔和物理接触 AO 阴影，强化多层卡纸厚度立体感
  pAlb.save();
  pAlb.filter = 'blur(9px)';
  pAlb.strokeStyle = 'rgba(4, 3, 2, 0.62)';
  pAlb.lineWidth = 12;
  pAlb.beginPath();
  pAlb.moveTo(toPxX(0.02), toPxY(0.02));
  pAlb.lineTo(toPxX(gussetUL), toPxY(gussetVTop));
  pAlb.quadraticCurveTo(toPxX(0.5), toPxY(gussetVTop + 0.03), toPxX(gussetUR), toPxY(gussetVTop));
  pAlb.lineTo(toPxX(0.98), toPxY(0.02));
  pAlb.stroke();

  // 四周微暗角压边立体感
  const vig = pAlb.createRadialGradient(pw * 0.5, ph * 0.48, pw * 0.25, pw * 0.5, ph * 0.5, pw * 0.68);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(5,3,2,0.34)');
  pAlb.fillStyle = vig;
  pAlb.fillRect(0, 0, pw, ph);
  pAlb.restore();

  const [, pFoil] = makeCanvas(pw, ph);
  pFoil.fillStyle = '#000000';
  pFoil.fillRect(0, 0, pw, ph);
  pFoil.strokeStyle = '#ffffff';
  pFoil.fillStyle = '#ffffff';
  pFoil.lineJoin = 'round';
  pFoil.lineCap = 'round';

  // 外圈双道高定压凹金框 + 四角莲瓣角花
  pFoil.lineWidth = 3.0;
  pFoil.strokeRect(24, 24, pw - 48, ph - 48);
  pFoil.lineWidth = 1.45;
  pFoil.strokeRect(34, 34, pw - 68, ph - 68);

  strokeCornerFleuron(pFoil, 34, 34, 1, 1, 30);
  strokeCornerFleuron(pFoil, pw - 34, 34, -1, 1, 30);
  strokeCornerFleuron(pFoil, 34, ph - 34, 1, -1, 30);
  strokeCornerFleuron(pFoil, pw - 34, ph - 34, -1, -1, 30);

  // 底部梯形兜双道烫金饰线
  pFoil.lineWidth = 2.8;
  pFoil.beginPath();
  pFoil.moveTo(toPxX(0.025), toPxY(0.038));
  pFoil.lineTo(toPxX(gussetUL), toPxY(gussetVTop - 0.015));
  pFoil.quadraticCurveTo(toPxX(0.5), toPxY(gussetVTop + 0.022), toPxX(gussetUR), toPxY(gussetVTop - 0.015));
  pFoil.lineTo(toPxX(0.975), toPxY(0.038));
  pFoil.stroke();

  pFoil.lineWidth = 1.35;
  pFoil.beginPath();
  pFoil.moveTo(toPxX(0.045), toPxY(0.038));
  pFoil.lineTo(toPxX(gussetUL + 0.012), toPxY(gussetVTop - 0.038));
  pFoil.quadraticCurveTo(toPxX(0.5), toPxY(gussetVTop - 0.004), toPxX(gussetUR - 0.012), toPxY(gussetVTop - 0.038));
  pFoil.lineTo(toPxX(0.955), toPxY(0.038));
  pFoil.stroke();

  // 左右折耳斜向压痕金线
  pFoil.lineWidth = 1.8;
  pFoil.beginPath();
  pFoil.moveTo(toPxX(0.025), toPxY(0.962));
  pFoil.lineTo(toPxX(gussetUL - 0.01), toPxY(gussetVTop));
  pFoil.moveTo(toPxX(0.975), toPxY(0.962));
  pFoil.lineTo(toPxX(gussetUR + 0.01), toPxY(gussetVTop));
  pFoil.stroke();

  // 底部高定工坊压凹烫金铭牌
  pFoil.font = '600 17px Georgia, "Times New Roman", serif';
  pFoil.textAlign = 'center';
  pFoil.textBaseline = 'middle';
  pFoil.fillText('B L O S S O M   ·   A T E L I E R', pw * 0.5, ph - 56);

  const foilImg = pFoil.getImageData(0, 0, pw, ph).data;
  const albImg = pAlb.getImageData(0, 0, pw, ph);
  const albData = albImg.data;

  const [pRoughC, pRough] = makeCanvas(pw, ph);
  const [pMetalC, pMetal] = makeCanvas(pw, ph);
  const roughImg = pRough.createImageData(pw, ph);
  const metalImg = pMetal.createImageData(pw, ph);
  const rngPocket = createRng(2029);

  for (let i = 0; i < pw * ph; i++) {
    const px = i * 4;
    const foil = foilImg[px] / 255;

    if (foil > 0.04) {
      pHeight[i] -= foil * 1.05;
      // 沉稳古铜金底色 (#c49a52)：未受高光直射时深邃克制，掠射光扫过时瞬间迸发亮金光泽！
      albData[px] = Math.round(albData[px] * (1 - foil) + 206 * foil);
      albData[px + 1] = Math.round(albData[px + 1] * (1 - foil) + 164 * foil);
      albData[px + 2] = Math.round(albData[px + 2] * (1 - foil) + 92 * foil);
    }

    const paperR = 220 + Math.round((rngPocket() - 0.5) * 16);
    const rVal = Math.round(paperR * (1 - foil) + 34 * foil); // 烫金 roughness ~0.13 镜面锐利反光
    roughImg.data[px] = roughImg.data[px + 1] = roughImg.data[px + 2] = rVal;
    roughImg.data[px + 3] = 255;

    const mVal = Math.round(6 * (1 - foil) + 250 * foil); // 烫金 metalness ~0.98
    metalImg.data[px] = metalImg.data[px + 1] = metalImg.data[px + 2] = mVal;
    metalImg.data[px + 3] = 255;
  }
  pAlb.putImageData(albImg, 0, 0);
  pRough.putImageData(roughImg, 0, 0);
  pMetal.putImageData(metalImg, 0, 0);

  const pocketAlbedo = canvasToTexture(pAlbC, true, maxAniso);
  const pocketNormal = heightFieldToNormalTexture(pHeight, pw, ph, 2.45);
  const pocketRoughness = canvasToTexture(pRoughC, false, maxAniso);
  const pocketMetalness = canvasToTexture(pMetalC, false, maxAniso);
  disposables.push(pocketAlbedo, pocketNormal, pocketRoughness, pocketMetalness);

  // ==================== 3. V 型上盖外表面：棉纸 + V 型双道压凹烫金与莲冠纹 ====================
  const fw = 1024;
  const fh = 512;
  const [fAlbC, fAlb] = makeCanvas(fw, fh);
  const fHeight = paintHandmadeCottonBase(fAlb, fw, fh, 3037, '#1a140f', '#2a2119');

  const [, fFoil] = makeCanvas(fw, fh);
  fFoil.fillStyle = '#000000';
  fFoil.fillRect(0, 0, fw, fh);
  fFoil.strokeStyle = '#ffffff';
  fFoil.lineJoin = 'round';
  fFoil.lineCap = 'round';

  fFoil.lineWidth = 3.4;
  fFoil.beginPath();
  fFoil.moveTo(28, 12);
  fFoil.lineTo(fw * 0.5, fh - 26);
  fFoil.lineTo(fw - 28, 12);
  fFoil.stroke();

  fFoil.lineWidth = 1.6;
  fFoil.beginPath();
  fFoil.moveTo(54, 18);
  fFoil.lineTo(fw * 0.5, fh - 48);
  fFoil.lineTo(fw - 54, 18);
  fFoil.stroke();

  fFoil.lineWidth = 1.7;
  fFoil.beginPath();
  fFoil.moveTo(32, 12);
  fFoil.lineTo(fw - 32, 12);
  fFoil.stroke();

  // 注意 CanvasTexture flipY=true：vNorm 越靠近尖角 (Canvas y 越大) 屏幕越靠下 -> 莲芽尖朝上即指向 y 更小方向！
  fFoil.lineWidth = 2.0;
  const crestY = fh * 0.61;
  fFoil.beginPath();
  fFoil.moveTo(fw * 0.5, crestY - 32);
  fFoil.quadraticCurveTo(fw * 0.5 + 16, crestY - 10, fw * 0.5, crestY + 12);
  fFoil.quadraticCurveTo(fw * 0.5 - 16, crestY - 10, fw * 0.5, crestY - 32);
  fFoil.moveTo(fw * 0.5 - 24, crestY - 4);
  fFoil.quadraticCurveTo(fw * 0.5 - 8, crestY - 8, fw * 0.5 - 3, crestY + 9);
  fFoil.moveTo(fw * 0.5 + 24, crestY - 4);
  fFoil.quadraticCurveTo(fw * 0.5 + 8, crestY - 8, fw * 0.5 + 3, crestY + 9);
  fFoil.stroke();

  const fFoilData = fFoil.getImageData(0, 0, fw, fh).data;
  const fAlbImg = fAlb.getImageData(0, 0, fw, fh);
  const [fRoughC, fRough] = makeCanvas(fw, fh);
  const [fMetalC, fMetal] = makeCanvas(fw, fh);
  const fRoughImg = fRough.createImageData(fw, fh);
  const fMetalImg = fMetal.createImageData(fw, fh);
  const rngFlap = createRng(4049);

  for (let i = 0; i < fw * fh; i++) {
    const px = i * 4;
    const foil = fFoilData[px] / 255;
    if (foil > 0.04) {
      fHeight[i] -= foil * 1.05;
      fAlbImg.data[px] = Math.round(fAlbImg.data[px] * (1 - foil) + 208 * foil);
      fAlbImg.data[px + 1] = Math.round(fAlbImg.data[px + 1] * (1 - foil) + 166 * foil);
      fAlbImg.data[px + 2] = Math.round(fAlbImg.data[px + 2] * (1 - foil) + 94 * foil);
    }
    const paperR = 218 + Math.round((rngFlap() - 0.5) * 16);
    const rVal = Math.round(paperR * (1 - foil) + 34 * foil);
    const mVal = Math.round(6 * (1 - foil) + 250 * foil);
    fRoughImg.data[px] = fRoughImg.data[px + 1] = fRoughImg.data[px + 2] = rVal;
    fRoughImg.data[px + 3] = 255;
    fMetalImg.data[px] = fMetalImg.data[px + 1] = fMetalImg.data[px + 2] = mVal;
    fMetalImg.data[px + 3] = 255;
  }
  fAlb.putImageData(fAlbImg, 0, 0);
  fRough.putImageData(fRoughImg, 0, 0);
  fMetal.putImageData(fMetalImg, 0, 0);

  const flapAlbedo = canvasToTexture(fAlbC, true, maxAniso);
  const flapNormal = heightFieldToNormalTexture(fHeight, fw, fh, 2.4);
  const flapRoughness = canvasToTexture(fRoughC, false, maxAniso);
  const flapMetalness = canvasToTexture(fMetalC, false, maxAniso);
  disposables.push(flapAlbedo, flapNormal, flapRoughness, flapMetalness);

  // ==================== 4. 暗金香槟丝绸提花内衬（Woven Silk Damask Lining） ====================
  const sw = 512;
  const sh = 512;
  const [sAlbC, sAlb] = makeCanvas(sw, sh);
  const [sRoughC, sRough] = makeCanvas(sw, sh);
  const sHeight = new Float32Array(sw * sh);
  const sAlbImg = sAlb.createImageData(sw, sh);
  const sRoughImg = sRough.createImageData(sw, sh);

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      const px = i * 4;
      const warp = Math.sin((x + y) * 0.78);
      const weft = Math.sin((x - y) * 0.78);
      const twill = warp * 0.55 + weft * 0.35;

      const gx = ((x % 64) / 64) * 2 - 1;
      const gy = ((y % 64) / 64) * 2 - 1;
      const diamond = Math.max(0, 1 - (Math.abs(gx) + Math.abs(gy)) * 1.15);
      const jacquard = diamond > 0.28 ? Math.min(1, (diamond - 0.28) * 3.2) : 0;

      sHeight[i] = twill * 0.36 + jacquard * 0.28;

      const sheen = 0.82 + twill * 0.08 + jacquard * 0.17;
      sAlbImg.data[px] = Math.min(255, Math.round(162 * sheen));
      sAlbImg.data[px + 1] = Math.min(255, Math.round(126 * sheen));
      sAlbImg.data[px + 2] = Math.min(255, Math.round(74 * sheen));
      sAlbImg.data[px + 3] = 255;

      const rVal = Math.round((0.46 - jacquard * 0.20 + twill * 0.04) * 255);
      sRoughImg.data[px] = sRoughImg.data[px + 1] = sRoughImg.data[px + 2] = rVal;
      sRoughImg.data[px + 3] = 255;
    }
  }
  sAlb.putImageData(sAlbImg, 0, 0);
  sRough.putImageData(sRoughImg, 0, 0);

  const silkAlbedo = canvasToTexture(sAlbC, true, maxAniso, 2, 2);
  const silkNormal = heightFieldToNormalTexture(sHeight, sw, sh, 1.85, 2, 2);
  const silkRoughness = canvasToTexture(sRoughC, false, maxAniso, 2, 2);
  disposables.push(silkAlbedo, silkNormal, silkRoughness);

  // ==================== 5. 雕塑级手工朱红鎏金莲花火漆印 PBR（正向立姿莲花高浮雕） ====================
  const ww = 512;
  const wh = 512;
  const [wMaskC, wMask] = makeCanvas(ww, wh);
  wMask.fillStyle = '#000000';
  wMask.fillRect(0, 0, ww, wh);
  wMask.strokeStyle = '#ffffff';
  wMask.lineCap = 'round';
  wMask.lineJoin = 'round';

  const cx = ww * 0.5;
  const cy = wh * 0.5;
  // 双道古典黄铜压印金环
  wMask.lineWidth = 8.5;
  wMask.beginPath();
  wMask.arc(cx, cy, 146, 0, Math.PI * 2);
  wMask.stroke();

  wMask.lineWidth = 3.5;
  wMask.beginPath();
  wMask.arc(cx, cy, 130, 0, Math.PI * 2);
  wMask.stroke();

  // 正向盛放三瓣高浮雕莲花徽章（瓣间留出清晰阴刻沟槽，金粉擦拭层次分明）
  wMask.lineWidth = 10.5;
  wMask.beginPath();
  wMask.moveTo(cx, cy - 94);
  wMask.bezierCurveTo(cx + 28, cy - 54, cx + 29, cy - 10, cx, cy + 24);
  wMask.bezierCurveTo(cx - 29, cy - 10, cx - 28, cy - 54, cx, cy - 94);
  wMask.stroke();

  // 中瓣莲脉细脊
  wMask.lineWidth = 4.2;
  wMask.beginPath();
  wMask.moveTo(cx, cy - 70);
  wMask.lineTo(cx, cy + 8);
  wMask.stroke();

  // 左右对称舒展侧莲瓣（与中瓣保持清晰间隙避免糊成一团）
  wMask.lineWidth = 9.5;
  wMask.beginPath();
  wMask.moveTo(cx - 86, cy - 24);
  wMask.bezierCurveTo(cx - 52, cy - 22, cx - 28, cy - 2, cx - 16, cy + 26);
  wMask.bezierCurveTo(cx - 46, cy + 38, cx - 76, cy + 30, cx - 90, cy + 12);
  wMask.bezierCurveTo(cx - 95, cy - 2, cx - 93, cy - 15, cx - 86, cy - 24);
  wMask.stroke();

  wMask.beginPath();
  wMask.moveTo(cx + 86, cy - 24);
  wMask.bezierCurveTo(cx + 52, cy - 22, cx + 28, cy - 2, cx + 16, cy + 26);
  wMask.bezierCurveTo(cx + 46, cy + 38, cx + 76, cy + 30, cx + 90, cy + 12);
  wMask.bezierCurveTo(cx + 95, cy - 2, cx + 93, cy - 15, cx + 86, cy - 24);
  wMask.stroke();

  // 底部双层古典莲座托线
  wMask.lineWidth = 8.5;
  wMask.beginPath();
  wMask.moveTo(cx - 54, cy + 52);
  wMask.quadraticCurveTo(cx, cy + 41, cx + 54, cy + 52);
  wMask.stroke();

  wMask.lineWidth = 6.0;
  wMask.beginPath();
  wMask.moveTo(cx - 34, cy + 70);
  wMask.quadraticCurveTo(cx, cy + 63, cx + 34, cy + 70);
  wMask.stroke();

  const [, wBlur] = makeCanvas(ww, wh);
  wBlur.filter = 'blur(3.0px)';
  wBlur.drawImage(wMaskC, 0, 0);
  const stampData = wBlur.getImageData(0, 0, ww, wh).data;

  const [wAlbC, wAlb] = makeCanvas(ww, wh);
  const [wRoughC, wRough] = makeCanvas(ww, wh);
  const [wMetalC, wMetal] = makeCanvas(ww, wh);
  const wAlbImg = wAlb.createImageData(ww, wh);
  const wRoughImg = wRough.createImageData(ww, wh);
  const wMetalImg = wMetal.createImageData(ww, wh);
  const wHeight = new Float32Array(ww * wh);
  const rngWax = createRng(5501);

  for (let y = 0; y < wh; y++) {
    for (let x = 0; x < ww; x++) {
      const i = y * ww + x;
      const px = i * 4;
      const dx = (x - cx) / (ww * 0.5);
      // 修正：Canvas y 向下，而 Three.js UV v 向上 (flipY=true)，故 dy_3d = -dy_canvas
      const dy3d = -(y - cy) / (wh * 0.5);
      const r = Math.hypot(dx, dy3d);
      const phi = Math.atan2(dy3d, dx);

      const edgeR =
        0.92 *
        (1 +
          0.048 * Math.sin(3 * phi + 0.4) +
          0.034 * Math.cos(5 * phi - 1.1) +
          0.018 * Math.sin(8 * phi + 0.7));
      const nr = r / Math.max(edgeR, 0.1);

      let rimProfile = 0;
      if (nr < 0.64) {
        rimProfile = -0.38;
      } else if (nr < 0.84) {
        const u = (nr - 0.64) / 0.2;
        rimProfile = -0.38 + Math.sin(u * Math.PI * 0.5) * 1.02;
      } else if (nr < 1.04) {
        const u = Math.min(1, (nr - 0.84) / 0.2);
        rimProfile = 0.64 * Math.cos(u * Math.PI * 0.5);
      }

      const relief = stampData[px] / 255;
      const microSwirl = Math.sin(r * 28 + phi * 4) * 0.035 + (rngWax() - 0.5) * 0.045;
      wHeight[i] = rimProfile + relief * 0.96 + microSwirl;

      const goldRub = Math.max(0, Math.min(1, (relief - 0.34) / 0.45)) * 0.92;
      const waxShade = 0.74 + Math.max(-0.24, rimProfile * 0.30) + microSwirl * 0.22;
      const baseR = Math.min(225, Math.round(152 * waxShade));
      const baseG = Math.min(88, Math.round(29 * waxShade));
      const baseB = Math.min(76, Math.round(22 * waxShade));

      wAlbImg.data[px] = Math.round(baseR * (1 - goldRub) + 234 * goldRub);
      wAlbImg.data[px + 1] = Math.round(baseG * (1 - goldRub) + 194 * goldRub);
      wAlbImg.data[px + 2] = Math.round(baseB * (1 - goldRub) + 118 * goldRub);
      wAlbImg.data[px + 3] = 255;

      const rVal = Math.round((0.35 - goldRub * 0.17 + (rngWax() - 0.5) * 0.04) * 255);
      const mVal = Math.round((0.03 + goldRub * 0.90) * 255);
      wRoughImg.data[px] = wRoughImg.data[px + 1] = wRoughImg.data[px + 2] = rVal;
      wRoughImg.data[px + 3] = 255;
      wMetalImg.data[px] = wMetalImg.data[px + 1] = wMetalImg.data[px + 2] = mVal;
      wMetalImg.data[px + 3] = 255;
    }
  }
  wAlb.putImageData(wAlbImg, 0, 0);
  wRough.putImageData(wRoughImg, 0, 0);
  wMetal.putImageData(wMetalImg, 0, 0);

  const waxAlbedo = canvasToTexture(wAlbC, true, maxAniso);
  const waxNormal = heightFieldToNormalTexture(wHeight, ww, wh, 3.3);
  const waxRoughness = canvasToTexture(wRoughC, false, maxAniso);
  const waxMetalness = canvasToTexture(wMetalC, false, maxAniso);
  disposables.push(waxAlbedo, waxNormal, waxRoughness, waxMetalness);

  // ==================== 6. 手工宣纸外背纹理、纤维法线与粗糙度（同步 14px 等比圆角裁剪） ====================
  const xw = 1024;
  const xh = 1280;
  const [xbAlbC, xbAlb] = makeCanvas(xw, xh);
  const [xRoughC, xRough] = makeCanvas(xw, xh);
  xbAlb.clearRect(0, 0, xw, xh);
  xbAlb.save();
  roundRectPath(xbAlb, 0, 0, xw, xh, 31);
  xbAlb.clip();
  const xHeight = paintXuanPaperBase(xbAlb, xw, xh, 7717);

  xbAlb.strokeStyle = 'rgba(188, 152, 96, 0.24)';
  xbAlb.lineWidth = 2;
  roundRectPath(xbAlb, 34, 34, xw - 68, xh - 68, 22);
  xbAlb.stroke();
  xbAlb.restore();

  for (let y = Math.floor(xh * 0.5 - 8); y <= Math.ceil(xh * 0.5 + 8); y++) {
    const dy = (y - xh * 0.5) / 8;
    const creaseProfile = -Math.exp(-dy * dy * 4.5) * 0.85;
    for (let x = 0; x < xw; x++) {
      xHeight[y * xw + x] += creaseProfile;
    }
  }

  const xRoughImg = xRough.createImageData(xw, xh);
  const rngXuan = createRng(8803);
  for (let i = 0; i < xw * xh; i++) {
    const px = i * 4;
    const rVal = 224 + Math.round((rngXuan() - 0.5) * 14);
    xRoughImg.data[px] = xRoughImg.data[px + 1] = xRoughImg.data[px + 2] = rVal;
    xRoughImg.data[px + 3] = 255;
  }
  xRough.putImageData(xRoughImg, 0, 0);

  const xuanBackAlbedo = canvasToTexture(xbAlbC, true, maxAniso);
  const xuanNormal = heightFieldToNormalTexture(xHeight, xw, xh, 1.75);
  const xuanRoughness = canvasToTexture(xRoughC, false, maxAniso);
  disposables.push(xuanBackAlbedo, xuanNormal, xuanRoughness);

  return {
    envMap: envRT.texture,
    pocketAlbedo,
    pocketNormal,
    pocketRoughness,
    pocketMetalness,
    flapAlbedo,
    flapNormal,
    flapRoughness,
    flapMetalness,
    silkAlbedo,
    silkNormal,
    silkRoughness,
    waxAlbedo,
    waxNormal,
    waxRoughness,
    waxMetalness,
    xuanBackAlbedo,
    xuanNormal,
    xuanRoughness,
    dispose: () => {
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {}
      }
      disposables.length = 0;
    },
  };
}

function paintXuanPaperBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
): Float32Array {
  const rng = createRng(seed);
  const g = ctx.createLinearGradient(0, 0, w * 0.42, h);
  g.addColorStop(0, '#fbf7ee');
  g.addColorStop(0.55, '#f6efe0');
  g.addColorStop(1, '#f1e7d3');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const warmTop = ctx.createRadialGradient(w * 0.2, h * 0.15, 0, w * 0.2, h * 0.15, w * 0.62);
  warmTop.addColorStop(0, 'rgba(255, 252, 245, 0.72)');
  warmTop.addColorStop(1, 'rgba(255, 252, 245, 0)');
  ctx.fillStyle = warmTop;
  ctx.fillRect(0, 0, w, h);

  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const bambooScreen = Math.sin(y * 0.72) * 0.055;
    for (let x = 0; x < w; x++) {
      height[y * w + x] = bambooScreen + (rng() - 0.5) * 0.18;
    }
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < 1800; i++) {
    const x0 = rng() * w;
    const y0 = rng() * h;
    const len = 10 + rng() * 32;
    const ang = rng() * Math.PI * 2;
    const x1 = x0 + Math.cos(ang) * len * 0.5;
    const y1 = y0 + Math.sin(ang) * len * 0.5;
    const x2 = x0 + Math.cos(ang + (rng() - 0.5) * 0.6) * len;
    const y2 = y0 + Math.sin(ang + (rng() - 0.5) * 0.6) * len;

    const lightSilk = rng() > 0.42;
    ctx.strokeStyle = lightSilk
      ? `rgba(255, 253, 248, ${(0.14 + rng() * 0.18).toFixed(3)})`
      : `rgba(168, 138, 94, ${(0.035 + rng() * 0.05).toFixed(3)})`;
    ctx.lineWidth = 0.6 + rng() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }

  return height;
}

/**
 * 直接读取真实已挂载 DOM 信笺 (.gift-letter-sheet) 及其子节点的精确计算排版坐标与字距，
 * 在 3D 宣纸内页上实现 1:1 像素级书法与印章复刻（彻底消除 3D→DOM 交叉溶解瞬间的任何文字位移重影！）
 */
export function createXuanLetterFrontTexture(
  gift: GiftConfigV1,
  widthCssPx: number,
  heightCssPx: number,
  maxAniso = 4,
  domLetterEl: HTMLElement | null = null,
): THREE.CanvasTexture {
  const safeW = Math.max(280, Math.min(540, widthCssPx || 464));
  const safeH = Math.max(260, Math.min(760, heightCssPx || 380));
  const dpr = 2.5;
  const cw = Math.round(safeW * dpr);
  const ch = Math.round(safeH * dpr);

  const [canvas, ctx] = makeCanvas(cw, ch);
  ctx.clearRect(0, 0, cw, ch);
  ctx.save();
  // 保持 14px 圆角外轮廓裁剪生效直至绘制结束，与 DOM .gift-letter-sheet (border-radius: 14px) 100% 重合
  roundRectPath(ctx, 0, 0, cw, ch, 14 * dpr);
  ctx.clip();

  paintXuanPaperBase(ctx, cw, ch, 9109);

  // 叠加与 CSS inset 0 0 46px rgba(190, 154, 100, 0.16) 一致的温润内缘包浆
  const edgeWarm = ctx.createRadialGradient(
    cw * 0.5,
    ch * 0.5,
    Math.min(cw, ch) * 0.28,
    cw * 0.5,
    ch * 0.5,
    Math.max(cw, ch) * 0.72,
  );
  edgeWarm.addColorStop(0, 'rgba(190, 154, 100, 0)');
  edgeWarm.addColorStop(1, 'rgba(190, 154, 100, 0.14)');
  ctx.fillStyle = edgeWarm;
  ctx.fillRect(0, 0, cw, ch);

  ctx.scale(dpr, dpr);

  // 外边缘微金框 (对应 box-shadow: 0 0 0 1px rgba(210, 176, 118, 0.56))
  ctx.strokeStyle = 'rgba(210, 176, 118, 0.56)';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, 0.75, 0.75, safeW - 1.5, safeH - 1.5, 14);
  ctx.stroke();

  // 内描金细框 (inset: 14px, border-radius: 10px)
  const inset = 14;
  ctx.strokeStyle = 'rgba(188, 152, 96, 0.36)';
  ctx.lineWidth = 1;
  roundRectPath(ctx, inset, inset, safeW - inset * 2, safeH - inset * 2, 10);
  ctx.stroke();

  // 四角描金框花 (20px, 14x14px)
  ctx.strokeStyle = 'rgba(176, 138, 78, 0.6)';
  ctx.lineWidth = 1.5;
  const cOff = 20;
  const cLen = 14;
  ctx.beginPath();
  ctx.moveTo(cOff, cOff + cLen);
  ctx.lineTo(cOff, cOff);
  ctx.lineTo(cOff + cLen, cOff);
  ctx.moveTo(safeW - cOff - cLen, cOff);
  ctx.lineTo(safeW - cOff, cOff);
  ctx.lineTo(safeW - cOff, cOff + cLen);
  ctx.moveTo(cOff, safeH - cOff - cLen);
  ctx.lineTo(cOff, safeH - cOff);
  ctx.lineTo(cOff + cLen, safeH - cOff);
  ctx.moveTo(safeW - cOff - cLen, safeH - cOff);
  ctx.lineTo(safeW - cOff, safeH - cOff);
  ctx.lineTo(safeW - cOff, safeH - cOff - cLen);
  ctx.stroke();

  const parentRect = domLetterEl?.getBoundingClientRect();
  const canUseDomLayout = Boolean(domLetterEl && parentRect && parentRect.width > 60 && parentRect.height > 60);

  if (canUseDomLayout && domLetterEl && parentRect) {
    const setLetterSpacing = (ls: string) => {
      try {
        (ctx as unknown as { letterSpacing: string }).letterSpacing = ls && ls !== 'normal' ? ls : '0px';
      } catch {}
    };

    // 1. 精确按 DOM 真实节点位置与字距绘制主大字
    const titleEl = domLetterEl.querySelector('.gift-letter-title') as HTMLElement | null;
    if (titleEl) {
      const cs = window.getComputedStyle(titleEl);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setLetterSpacing(cs.letterSpacing);
      ctx.fillStyle = cs.color || '#241b12';
      drawDomTextRangeLines(ctx, titleEl, parentRect);
    }

    // 2. 精确按 DOM Range 逐字符真实折行基线坐标绘制正文（零折行偏差、零重影！）
    const bodyEl = domLetterEl.querySelector('.gift-letter-body') as HTMLElement | null;
    if (bodyEl && gift.letterBody.trim()) {
      const cs = window.getComputedStyle(bodyEl);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setLetterSpacing(cs.letterSpacing);
      ctx.fillStyle = cs.color || '#3d3124';
      drawDomTextRangeLines(ctx, bodyEl, parentRect);
    }

    // 3. 底部分隔线、落款、日期与朱砂莲印
    const footerEl = domLetterEl.querySelector('.gift-letter-footer') as HTMLElement | null;
    if (footerEl) {
      const fr = footerEl.getBoundingClientRect();
      const fy = fr.top - parentRect.top;
      ctx.strokeStyle = 'rgba(182, 148, 96, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fr.left - parentRect.left, fy);
      ctx.lineTo(fr.right - parentRect.left, fy);
      ctx.stroke();
    }

    const sigEl = domLetterEl.querySelector('.gift-letter-signature') as HTMLElement | null;
    if (sigEl && gift.signature) {
      const cs = window.getComputedStyle(sigEl);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setLetterSpacing(cs.letterSpacing);
      ctx.fillStyle = cs.color || '#4f3e2c';
      drawDomTextRangeLines(ctx, sigEl, parentRect);
    }

    const dateEl = domLetterEl.querySelector('.gift-letter-date') as HTMLElement | null;
    if (dateEl && gift.dateText) {
      const cs = window.getComputedStyle(dateEl);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setLetterSpacing(cs.letterSpacing);
      ctx.fillStyle = cs.color || 'rgba(94, 74, 52, 0.72)';
      drawDomTextRangeLines(ctx, dateEl, parentRect);
    }

    const chopEl = domLetterEl.querySelector('.gift-letter-chop') as HTMLElement | null;
    if (chopEl) {
      const cr = chopEl.getBoundingClientRect();
      const cx0 = cr.left - parentRect.left;
      const cy0 = cr.top - parentRect.top;
      const chopCs = window.getComputedStyle(chopEl);
      ctx.strokeStyle = 'rgba(157, 52, 42, 0.82)';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, cx0 + 0.75, cy0 + 0.75, cr.width - 1.5, cr.height - 1.5, 4);
      ctx.stroke();
      ctx.font = `${chopCs.fontWeight} ${chopCs.fontSize} ${chopCs.fontFamily}`;
      setLetterSpacing('0px');
      ctx.fillStyle = 'rgba(157, 52, 42, 0.82)';
      drawDomTextRangeLines(ctx, chopEl, parentRect);
    }

    // 4. 底部收起按钮淡雅轮廓同步，消除交接时按钮突然蹦出的突兀感
    const btnEl = domLetterEl.querySelector('.gift-letter-close-btn') as HTMLElement | null;
    if (btnEl) {
      const br = btnEl.getBoundingClientRect();
      const bx = br.left - parentRect.left;
      const by = br.top - parentRect.top;
      ctx.fillStyle = 'rgba(154, 118, 68, 0.12)';
      ctx.strokeStyle = 'rgba(146, 112, 66, 0.38)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, bx, by, br.width, br.height, br.height * 0.5);
      ctx.fill();
      ctx.stroke();
      const bcs = window.getComputedStyle(btnEl);
      ctx.font = `${bcs.fontWeight} ${bcs.fontSize} ${bcs.fontFamily}`;
      setLetterSpacing(bcs.letterSpacing);
      ctx.fillStyle = bcs.color || '#4a3824';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(btnEl.textContent || '', bx + br.width * 0.5, by + br.height * 0.51);
    }

    setLetterSpacing('0px');
  } else {
    // 兜底静态排版
    const fontStack = '"BlossomXingkai", "STKaiti", "KaiTi", serif';
    ctx.fillStyle = '#241b12';
    ctx.font = `400 52px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(gift.letterTitle, safeW * 0.5, 64);
  }

  ctx.restore();
  return canvasToTexture(canvas, true, maxAniso);
}

/**
 * 利用 DOM Range 逐字符读取浏览器真实排版像素位置，使 Canvas 2D 绘制同 CSS 文字 100% 重合
 */
function drawDomTextRangeLines(
  ctx: CanvasRenderingContext2D,
  el: HTMLElement,
  parentRect: DOMRect,
) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  try {
    (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px';
  } catch {}
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  let node = walker.nextNode() as Text | null;
  while (node) {
    const str = node.data || '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '\n' || ch === '\r') continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const tm = ctx.measureText(ch);
        const asc = tm.fontBoundingBoxAscent || 0;
        const desc = tm.fontBoundingBoxDescent || 0;
        const ratio = asc + desc > 0 ? asc / (asc + desc) : 0.8;
        ctx.fillText(ch, r.left - parentRect.left, r.top - parentRect.top + r.height * ratio);
      }
    }
    node = walker.nextNode() as Text | null;
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const cr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}
