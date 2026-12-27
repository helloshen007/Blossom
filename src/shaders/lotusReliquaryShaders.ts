import * as THREE from 'three';
import { glslNoise } from './common';

/**
 * 2048x2048 三平面高等文明遗迹复合纹理：
 * - R 通道：深空风化黑曜玄武岩层理 + 精密几何切割装甲色阶
 * - G 通道：微米级几何蚀刻凹槽、古文明分度刻线与浮雕高度（片元中心差分求导生成凹凸法线）
 * - B 通道：哑光玄武矿石 (低值) 与抛光暗铱切边/古青铜导轨 (高值) 的光泽度分布
 */
export function createLotusMineralAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const ctx = c.getContext('2d')!;
  let seed = 91823;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rgb = (r: number, g: number, b: number) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

  ctx.fillStyle = rgb(134, 128, 78);
  ctx.fillRect(0, 0, 2048, 2048);

  for (let y = 0; y < 2048; ) {
    const h = 54 + Math.floor(rnd() * 148);
    for (let x = -64; x < 2048; ) {
      const w = 78 + Math.floor(rnd() * 240);
      const ch = Math.floor(Math.min(w, h) * 0.22);
      const p = new Path2D();
      p.moveTo(x, y);
      p.lineTo(x + w - ch, y);
      p.lineTo(x + w, y + ch);
      p.lineTo(x + w, y + h);
      p.lineTo(x + ch * 0.6, y + h);
      p.lineTo(x, y + h - ch * 0.6);
      p.closePath();

      const toneR = 112 + rnd() * 48;
      const heightG = 122 + rnd() * 16;
      const glossB = 52 + rnd() * 118;
      ctx.fillStyle = rgb(toneR, heightG, glossB);
      ctx.fill(p);

      ctx.lineWidth = 2.0;
      ctx.strokeStyle = rgb(44, 34, 38);
      ctx.stroke(p);

      ctx.fillStyle = rgb(168, 182, 176);
      ctx.fillRect(x + 2, y + 2, Math.max(8, w - ch - 4), 1.5);

      if (rnd() < 0.48 && w > 105) {
        const ticks = Math.floor((w - 24) / 7);
        ctx.fillStyle = rgb(52, 54, 42);
        ctx.fillRect(x + 10, y + 9, ticks * 7 + 4, 12);
        for (let t = 0; t < ticks; t++) {
          const major = t % 5 === 0;
          ctx.fillStyle = major ? rgb(176, 168, 195) : rgb(138, 146, 132);
          ctx.fillRect(x + 12 + t * 7, y + 10, 2.4, major ? 10 : 6);
        }
      }

      if (rnd() < 0.24 && w > 120 && h > 95) {
        const cx = x + w * 0.52;
        const cy = y + h * 0.54;
        const rad = Math.min(w, h) * 0.26;
        ctx.strokeStyle = rgb(58, 48, 52);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 1.65);
        ctx.stroke();
        ctx.strokeStyle = rgb(172, 176, 188);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 0.64, Math.PI * 0.3, Math.PI * 1.9);
        ctx.stroke();
      }

      for (let j = 0; j < 5; j++) {
        ctx.fillStyle = rgb(98 + rnd() * 64, 118 + rnd() * 18, 110 + rnd() * 75);
        ctx.fillRect(x + rnd() * w * 0.65, y + rnd() * h * 0.85, w * rnd() * 0.32, 1.5 + rnd() * 4.5);
      }

      x += w;
    }
    y += h;
  }

  for (let i = 0; i < 18000; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(38,52,68,0.25)' : 'rgba(196,184,210,0.26)';
    ctx.fillRect(rnd() * 2048, rnd() * 2048, 1 + rnd() * 36, 0.8 + rnd() * 1.1);
  }
  for (let i = 0; i < 4500; i++) {
    const px = rnd() * 2048;
    const py = rnd() * 2048;
    const pr = 0.8 + rnd() * 2.4;
    ctx.fillStyle = rnd() < 0.65 ? 'rgba(30,28,34,0.32)' : 'rgba(185,195,205,0.22)';
    ctx.fillRect(px, py, pr, pr);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 512x512 磨砂冰青矿晶内部微裂隙与焦散纹理（供视差双层采样，营造深层天然冰晶纵深）
 */
export function createFrostedCrystalTexture(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let seed = 4471;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const CELLS = 16;
  const ptsX = new Float32Array(CELLS * CELLS);
  const ptsY = new Float32Array(CELLS * CELLS);
  for (let i = 0; i < CELLS * CELLS; i++) {
    ptsX[i] = rnd();
    ptsY[i] = rnd();
  }

  const cloud = new Float32Array(size * size);
  for (let freq = 4; freq <= 64; freq *= 2) {
    const amp = 0.52 / Math.pow(freq / 4, 0.72);
    const grid = new Float32Array(freq * freq);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * freq;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const uy = ty * ty * (3 - 2 * ty);
      const ya = y0 % freq;
      const yb = (y0 + 1) % freq;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * freq;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const ux = tx * tx * (3 - 2 * tx);
        const xa = x0 % freq;
        const xb = (x0 + 1) % freq;
        const c00 = grid[ya * freq + xa];
        const c10 = grid[ya * freq + xb];
        const c01 = grid[yb * freq + xa];
        const c11 = grid[yb * freq + xb];
        const val = (c00 + (c10 - c00) * ux) * (1 - uy) + (c01 + (c11 - c01) * ux) * uy;
        cloud[y * size + x] += val * amp;
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const gy = (y / size) * CELLS;
    const cy = Math.floor(gy);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * CELLS;
      const cx = Math.floor(gx);

      let d1 = 99;
      let d2 = 99;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = ((cx + ox) % CELLS + CELLS) % CELLS;
          const ny = ((cy + oy) % CELLS + CELLS) % CELLS;
          const id = ny * CELLS + nx;
          const dx = cx + ox + ptsX[id] - gx;
          const dy = cy + oy + ptsY[id] - gy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const border = Math.max(d2 - d1, 0);
      const sharpCrack = Math.exp(-border * 42.0);
      const idx = (y * size + x) * 4;
      const cl = Math.min(Math.max(cloud[y * size + x] * 0.72, 0), 1);
      const frost = 0.5 + (rnd() - 0.5) * 0.28;

      data[idx] = Math.round(cl * 255);
      data[idx + 1] = Math.round(Math.min(Math.max(sharpCrack, 0), 1) * 255);
      data[idx + 2] = Math.round(Math.min(Math.max(frost, 0), 1) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const SHARED_GLSL = /* glsl */ `
vec3 safeUnit(vec3 v) {
  return v / max(length(v), 1e-4);
}
float sq(float a) {
  return a * a;
}
float sat(float x) {
  return clamp(x, 0.0, 1.0);
}
float peak(float x, float e) {
  return pow(clamp(x, 0.0, 1.0), e);
}
float ign2(vec2 px) {
  return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}
vec2 dirToEquirect(vec3 d) {
  vec3 u = safeUnit(d);
  float phi = acos(clamp(u.y, -1.0, 1.0));
  float theta = atan(u.z, u.x);
  return vec2(theta / 6.2831853 + 0.5, phi / 3.14159265);
}
vec3 decodeRGBM(vec4 c) {
  return c.rgb * (c.a * 8.0);
}
vec3 sampleCosmicIBL(sampler2D sharpTex, sampler2D roughTex, vec3 dir, float rough) {
  vec2 uv = dirToEquirect(dir);
  vec3 s = decodeRGBM(texture2D(sharpTex, uv));
  vec3 r = decodeRGBM(texture2D(roughTex, uv));
  return mix(s, r, clamp(rough * rough, 0.0, 1.0));
}
float ggxD(float NdotH, float rough) {
  float a = max(rough * rough, 0.008);
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * denom * denom, 1e-4);
}
float smithG(float NdotV, float NdotL, float rough) {
  float k = sq(rough + 1.0) * 0.125;
  float gv = NdotV / max(NdotV * (1.0 - k) + k, 1e-4);
  float gl = NdotL / max(NdotL * (1.0 - k) + k, 1e-4);
  return gv * gl;
}
vec3 evalDirectPBR(vec3 N, vec3 V, vec3 L, vec3 lightCol, vec3 albedo, vec3 F0, float metal, float rough) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 1e-4) return vec3(0.0);
  float NdotV = max(dot(N, V), 1e-3);
  vec3 H = safeUnit(V + L);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);

  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);
  float D = ggxD(NdotH, rough);
  float G = smithG(NdotV, NdotL, rough);
  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-3);
  vec3 kD = (1.0 - F) * (1.0 - metal);
  return (kD * albedo / 3.14159265 + spec) * lightCol * NdotL;
}
`;

/* ============================================================================
 * 1. 电影/航天纪录片级 PBR 金属与碳硅防热瓦着色器
 *    - 修复独立场景原点主光源 uKeyLightDir，与 IBL 吸积盘及 2048 自阴影严格同轴
 *    - 支持零透明排序瑕疵的下部传动舱屏幕空间点阵透视 (uCutaway)
 *    - 下部暗腔精密钟表级冷钢微补光，清晰呈现渐开线齿轮、丝杠与擒纵摆轮金属切面
 * ============================================================================ */
export const lotusMetalVertex = /* glsl */ `
attribute vec2 finish;

varying vec2 vFinish;
varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorld;
varying vec3 vNormalWorld;
varying vec3 vPartPos;

void main() {
  vFinish = finish;
  vPartPos = position;

  vec4 local = vec4(position, 1.0);
  vec3 n = normal;

  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    mat3 basis = mat3(instanceMatrix);
    vec3 scaleSq = vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2]));
    n = basis * (n / max(scaleSq, vec3(1e-4)));
  #endif

  vLocal = local.xyz;
  vNormalLocal = n;
  vNormalWorld = mat3(modelMatrix) * n;
  vec4 world = modelMatrix * local;
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const lotusMetalFragment = /* glsl */ `
precision highp float;
${SHARED_GLSL}

varying vec2 vFinish;
varying vec3 vLocal;
varying vec3 vNormalLocal;
varying vec3 vWorld;
varying vec3 vNormalWorld;
varying vec3 vPartPos;

uniform float     uTime;
uniform float     uOpen;
uniform float     uUseShadow;
uniform float     uIsCollar;
uniform float     uCutaway;
uniform float     uMaterialize;
uniform float     uResonanceWave;
uniform float     uStartlePulse;
uniform vec3      uKeyLightDir;
uniform vec3      uCoreWarm;
uniform vec3      uCoreCool;
uniform sampler2D uAtlas;
uniform sampler2D uEnvSharp;
uniform sampler2D uEnvRough;
uniform sampler2D uSunDepth;
uniform sampler2D uSkyDepth;
uniform mat4      uSunMatrix;
uniform mat4      uSkyMatrix;
uniform mat4      modelMatrix;

float sampleShadow2048(sampler2D depthTex, mat4 projMat, vec3 p) {
  vec3 q = (projMat * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (q.x < 0.01 || q.x > 0.99 || q.y < 0.01 || q.y > 0.99) return 1.0;
  float z = q.z - 0.0014;
  vec2 s = vec2(0.00068, 0.0);
  return 0.20 * (
    step(z, texture2D(depthTex, q.xy).r) +
    step(z, texture2D(depthTex, q.xy + s).r) +
    step(z, texture2D(depthTex, q.xy - s).r) +
    step(z, texture2D(depthTex, q.xy + s.yx).r) +
    step(z, texture2D(depthTex, q.xy - s.yx).r)
  );
}

void main() {
  // V3 第三幕：自下而上晶体扫光凝结实体（与表面粒子消散严格同波前）
  float matEdgeGlow = 0.0;
  if (uMaterialize < 0.999) {
    if (uMaterialize <= 0.001) discard;
    float waveRipple = sin(vLocal.x * 4.8 + vLocal.z * 4.8 + uTime * 2.2) * 0.09;
    float scanY = mix(-2.25, 2.85, uMaterialize) + waveRipple;
    if (vLocal.y > scanY + 0.08) discard;
    matEdgeGlow = exp(-sq((vLocal.y - scanY) / 0.17));
  }

  // 屏幕空间点阵透视：
  // 1) 基座外层镂空萼壳及外圈齿轮座护壁 (y ∈ [-1.38, -0.48], r > 0.545)
  // 2) 中央滑动驱动套环平坦腹板 (uIsCollar > 0.5, r ∈ [0.165, 0.71]，避开 3 座丝杠螺母与外缘 18 耳叉)，令正下方的行星齿轮组一目了然
  if (uCutaway > 0.01) {
    if (uUseShadow > 0.5) {
      float rHoriz = length(vLocal.xz);
      if (vLocal.y < -0.48 && vLocal.y > -1.38 && rHoriz > 0.545) {
        if (ign2(gl_FragCoord.xy) < uCutaway * 0.82) discard;
      }
    } else if (uIsCollar > 0.5) {
      float rPart = length(vPartPos.xz);
      if (rPart > 0.165 && rPart < 0.71 && abs(vPartPos.y) < 0.068) {
        if (ign2(gl_FragCoord.xy + vec2(17.0, 9.0)) < uCutaway * 0.78) discard;
      }
    }
  }

  float id = vFinish.x;
  vec3 Ngeom = safeUnit(vNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 nLocal = safeUnit(vNormalLocal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = safeUnit(cameraPosition - vWorld);
  vec3 L_bh = safeUnit(uKeyLightDir);

  // 自发光微细光路导轨（光学刻度与信号脉络，响应谐振脉冲与护核脉搏）
  if (id > 4.5) {
    float flow = 0.78 + 0.22 * sin(uTime * 2.4 - vLocal.y * 3.8);
    float boost = 1.0 + uResonanceWave * 0.48 + uStartlePulse * 0.35;
    vec3 goldGlow = uCoreWarm * 1.14 * (0.48 + 0.62 * uOpen) * flow * boost;
    vec3 iceGlow  = uCoreCool * 1.08 * (0.44 + 0.52 * uOpen) * flow * boost;
    vec3 emitCol  = id < 5.5 ? goldGlow : iceGlow;
    gl_FragColor = vec4(clamp(emitCol * vFinish.y, vec3(0.0), vec3(1.42)), 1.0);
    return;
  }

  vec3 an = abs(nLocal);
  vec2 uv = an.y > max(an.x, an.z) ? vPartPos.zx : (an.x > an.z ? vPartPos.zy : vPartPos.xy);

  vec2 uvMacro = uv * 0.42;
  vec2 uvBrush = vec2(uv.x * 2.8, uv.y * 0.32);
  vec3 texMacro = texture2D(uAtlas, uvMacro).rgb;
  vec3 texBrush = texture2D(uAtlas, uvBrush).rgb;

  float fineBrush = sin(uv.x * 210.0 + texBrush.r * 6.0) * 0.5 + 0.5;
  float microGroove = smoothstep(0.96, 1.0, abs(sin(uv.y * 18.0 + 0.3))) * 0.35;

  vec2 px = vec2(0.00055, 0.0);
  vec2 grad = vec2(
    texture2D(uAtlas, uvMacro + px).g - texture2D(uAtlas, uvMacro - px).g,
    texture2D(uAtlas, uvMacro + px.yx).g - texture2D(uAtlas, uvMacro - px.yx).g
  ) * 0.48 + vec2(
    texture2D(uAtlas, uvBrush + px * 1.4).g - texture2D(uAtlas, uvBrush - px * 1.4).g,
    0.0
  ) * 0.32;
  vec3 reliefLocal = an.y > max(an.x, an.z)
    ? vec3(grad.y, 0.0, grad.x)
    : (an.x > an.z ? vec3(0.0, grad.y, grad.x) : vec3(grad, 0.0));
  vec3 N = safeUnit(Ngeom - 0.24 * safeUnit(mat3(modelMatrix) * reliefLocal) * min(length(reliefLocal), 1.0));

  float edgeWear = clamp((length(dFdx(Ngeom)) + length(dFdy(Ngeom))) * 2.2, 0.0, 1.0);

  vec3 albedo = vec3(0.032, 0.038, 0.047);
  float metal = 0.08;
  float rough = 0.80;

  if (id > 0.5) {
    albedo = vec3(0.052, 0.060, 0.074);
    metal = 0.80;
    rough = 0.48;
  }
  if (id > 1.5) {
    albedo = vec3(0.47, 0.52, 0.59);
    metal = 0.96;
    rough = 0.24;
  }
  if (id > 2.5) {
    albedo = vec3(0.72, 0.76, 0.82);
    metal = 0.95;
    rough = 0.13;
  }
  if (id > 3.5) {
    albedo = mix(vec3(0.95, 0.78, 0.46), uCoreWarm, 0.35);
    metal = 0.98;
    rough = 0.14;
  }

  float roughVar = (texMacro.b - 0.5) * 0.18 + (fineBrush - 0.5) * 0.08 * metal;
  rough = clamp(rough + roughVar - edgeWear * 0.14 + microGroove * 0.16, 0.07, 0.92);
  albedo *= clamp(0.86 + (texMacro.r - 0.5) * 0.28 + edgeWear * 0.16 - microGroove * 0.22, 0.45, 1.22);

  float shadow = 0.80;
  if (uUseShadow > 0.5) {
    float sSun = sampleShadow2048(uSunDepth, uSunMatrix, vLocal + 0.024 * nLocal);
    float sSky = sampleShadow2048(uSkyDepth, uSkyMatrix, vLocal + 0.020 * nLocal);
    shadow = 0.22 + 0.52 * sSun + 0.26 * sSky;
  } else {
    float radialOut = dot(nLocal, safeUnit(vec3(vLocal.x, 0.28, vLocal.z)));
    shadow = mix(0.32 + 0.68 * smoothstep(-0.32, 0.58, radialOut), 0.92, uOpen);
  }
  float ao = clamp(vFinish.y * (0.44 + 0.56 * shadow), 0.14, 1.08);

  float NdotV = max(dot(N, V), 1e-3);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F_ibl = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - NdotV, 5.0);
  vec3 kD_ibl = (1.0 - F_ibl) * (1.0 - metal);

  vec3 R = reflect(-V, N);
  vec3 envSpec = sampleCosmicIBL(uEnvSharp, uEnvRough, R, rough);
  vec3 envDiff = sampleCosmicIBL(uEnvSharp, uEnvRough, N, 0.96);

  vec3 col = kD_ibl * albedo * envDiff * 0.76 * ao;
  col += F_ibl * envSpec * (0.34 + 0.66 * ao);

  vec3 warmKey = mix(vec3(1.52, 1.12, 0.68), uCoreWarm * 1.48, 0.30);
  vec3 coldRim = mix(vec3(0.62, 0.84, 1.12), uCoreCool * 1.18, 0.32);
  vec3 L_sky = safeUnit(vec3(0.68, 0.56, -0.47));
  col += evalDirectPBR(N, V, L_bh, warmKey, albedo, F0, metal, rough) * shadow;
  col += evalDirectPBR(N, V, L_sky, coldRim * 0.64, albedo, F0, metal, rough) * (0.46 + 0.54 * shadow);

  // 下部精密传动舱内腔微距冷暖双金属检视反光（让渐开线太阳轮、青铜行星轮、丝杠与擒纵摆轮齿面立体分明）
  float inChamber = smoothstep(-0.46, -1.30, vLocal.y) * (1.0 - smoothstep(0.58, 1.02, length(vLocal.xz)));
  if (inChamber > 0.01 && uUseShadow < 0.5) {
    vec3 L_inspA = safeUnit(vec3(V.x * 0.55 + 0.25, 0.48, V.z * 0.55 + 0.2));
    vec3 L_inspB = safeUnit(vec3(-V.x * 0.4, 0.62, -V.z * 0.4));
    float gain = 0.42 + 0.44 * uCutaway;
    col += evalDirectPBR(N, V, L_inspA, coldRim * gain, albedo, F0, metal, rough) * inChamber;
    col += evalDirectPBR(N, V, L_inspB, warmKey * (gain * 0.45), albedo, F0, metal, rough) * inChamber;
  }

  // 中央圣核向内腔与钛金弧边投射温润光辉（含护核警觉脉搏与谐振增亮）
  vec3 toSeed = vec3(0.0, 0.80, 0.0) - vLocal;
  float seedDist = max(length(toSeed), 0.25);
  vec3 L_seed = safeUnit(mat3(modelMatrix) * (toSeed / seedDist));
  float coreEmit = 0.16 + 0.92 * uOpen + 0.65 * uResonanceWave + 0.55 * uStartlePulse;
  float seedAtten = exp(-sq(seedDist * 0.52)) * coreEmit;
  vec3 seedCol = mix(uCoreCool, uCoreWarm, 0.58 + 0.32 * uStartlePulse) * seedAtten * 1.15;
  col += evalDirectPBR(N, V, L_seed, seedCol, albedo, F0, metal, rough);

  float rimFresnel = peak(1.0 - NdotV, 4.2);
  col += mix(uCoreCool * 0.85, uCoreWarm, metal * 0.45) * edgeWear * rimFresnel * 0.28 * ao;
  if (matEdgeGlow > 0.005) {
    col += mix(uCoreCool, vec3(0.92, 0.97, 1.0), 0.55) * matEdgeGlow * 1.15;
  }

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.52)), 1.0);
}
`;

/* ============================================================================
 * 2. LIGO / JWST 级光学镀膜烟熏蓝宝石晶瓣着色器
 *    - Beer-Lambert 真实光学厚度吸收（支持三大物理矿物吸收谱平滑切换）
 *    - 真实 IBL 折射 + 微距 RGB 棱边色散 + Thin-Film 增透膜干涉虹彩
 *    - 双层视差内部激光微米蚀刻黄金光路 + 捏合释放谐振行波 (uResonanceWave)
 * ============================================================================ */
export const frostedQuartzVertex = /* glsl */ `
attribute float aThickness;
attribute float aVein;

varying vec2  vUv;
varying float vThick;
varying float vVein;
varying float vSelectGlow;
varying vec3  vLocal;
varying vec3  vWorld;
varying vec3  vNormalWorld;
varying vec3  vPartPos;

void main() {
  vUv = uv;
  vThick = aThickness;
  vVein = aVein;
  vPartPos = position;
  vSelectGlow = 0.0;

  #ifdef USE_INSTANCING_COLOR
    vSelectGlow = instanceColor.r;
  #endif

  vec4 local = vec4(position, 1.0);
  vec3 n = normal;

  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    mat3 basis = mat3(instanceMatrix);
    vec3 scaleSq = vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2]));
    n = basis * (n / max(scaleSq, vec3(1e-4)));
  #endif

  vLocal = local.xyz;
  vNormalWorld = mat3(modelMatrix) * n;
  vec4 world = modelMatrix * local;
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const frostedQuartzFragment = /* glsl */ `
precision highp float;
${SHARED_GLSL}

varying vec2  vUv;
varying float vThick;
varying float vVein;
varying float vSelectGlow;
varying vec3  vLocal;
varying vec3  vWorld;
varying vec3  vNormalWorld;
varying vec3  vPartPos;

uniform float     uTime;
uniform float     uOpen;
uniform float     uFilmShift;
uniform float     uMaterialize;
uniform float     uResonanceWave;
uniform float     uResonanceProg;
uniform float     uStartlePulse;
uniform vec3      uKeyLightDir;
uniform vec3      uAbsorption;
uniform vec3      uVeinTint;
uniform vec3      uCoreWarm;
uniform vec3      uCoreCool;
uniform sampler2D uCrystalTex;
uniform sampler2D uEnvSharp;
uniform sampler2D uEnvRough;

void main() {
  float matEdgeGlow = 0.0;
  if (uMaterialize < 0.999) {
    if (uMaterialize <= 0.001) discard;
    float waveRipple = sin(vLocal.x * 4.8 + vLocal.z * 4.8 + uTime * 2.2) * 0.09;
    float scanY = mix(-2.25, 2.85, uMaterialize) + waveRipple;
    if (vLocal.y > scanY + 0.08) discard;
    matEdgeGlow = exp(-sq((vLocal.y - scanY) / 0.19));
  }
  vec3 N = safeUnit(vNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = safeUnit(cameraPosition - vWorld);
  vec3 L_bh = safeUnit(uKeyLightDir);

  float NdotV = max(dot(N, V), 1e-3);
  float fresnel = 0.045 + 0.955 * pow(1.0 - NdotV, 4.4);
  float rim = peak(1.0 - NdotV, 3.6);

  vec3 refrG = safeUnit(refract(-V, N, 1.0 / 1.54));
  vec2 pUvBase = vPartPos.xy * 1.9 + vec2(vPartPos.z * 0.65, 0.0);
  vec3 c1 = texture2D(uCrystalTex, pUvBase + refrG.xy * 0.06).rgb;
  vec3 c2 = texture2D(uCrystalTex, pUvBase * 2.25 + refrG.xy * 0.14 + vec2(0.31, 0.47)).rgb;

  vec3 Nf = safeUnit(N + vec3(c1.b - 0.5, c2.b - 0.5, 0.0) * 0.032);
  float NdotVf = max(dot(Nf, V), 1e-3);

  // 1) Beer-Lambert 真实矿物光学厚度吸收
  float opticalDepth = clamp(vThick * (0.82 + 0.26 * c1.r), 0.05, 1.0);
  vec3 transmittance = exp(-uAbsorption * (0.26 + opticalDepth * 1.65));

  // 2) 真实宇宙 IBL 折射 + 棱边微距 RGB 色散
  vec3 refrR = safeUnit(refract(-V, Nf, 1.0 / 1.525));
  vec3 refrB = safeUnit(refract(-V, Nf, 1.0 / 1.565));
  float dispersionBlur = mix(0.08, 0.24, opticalDepth);
  float refR = sampleCosmicIBL(uEnvSharp, uEnvRough, refrR, dispersionBlur).r;
  float refG = sampleCosmicIBL(uEnvSharp, uEnvRough, refrG, dispersionBlur).g;
  float refB = sampleCosmicIBL(uEnvSharp, uEnvRough, refrB, dispersionBlur).b;
  vec3 refractedEnv = vec3(refR, refG, refB);

  float hairlineCrack = smoothstep(0.48, 0.96, max(c1.g, c2.g * 0.85));
  vec3 col = refractedEnv * transmittance * 0.90;
  col += vec3(0.004, 0.012, 0.024) * (1.0 - transmittance);
  col += uCoreCool * 0.45 * hairlineCrack * (0.25 + 0.45 * (1.0 - opticalDepth));

  // 3) Thin-Film 光学镜头增透镀膜干涉（与当前矿物主题色温微妙谐振，消除千篇一律的纯蓝反光）
  float filmPhase = 6.2831853 * (1.38 * 0.52 * NdotVf) + uFilmShift;
  vec3 thinFilm = 0.5 + 0.5 * cos(filmPhase * vec3(1.0, 1.24, 1.52) + vec3(0.25, 1.15, 2.35));
  vec3 R = reflect(-V, Nf);
  vec3 envRefl = sampleCosmicIBL(uEnvSharp, uEnvRough, R, 0.06);
  vec3 mineralCoat = mix(vec3(0.88, 0.95, 1.0), normalize(uVeinTint + vec3(0.35)) * 1.15, 0.32);
  vec3 arTint = mix(mineralCoat, 0.72 + 0.48 * thinFilm, 0.46);
  col += envRefl * arTint * fresnel * 1.16;

  // 4) 圣核与主光源薄刃背光透射
  vec3 toSeed = vec3(0.0, 0.80, 0.0) - vLocal;
  float seedDist = max(length(toSeed), 0.30);
  vec3 L_seed = toSeed / seedDist;
  float thinness = pow(1.0 - opticalDepth, 1.65);
  float backSeed = pow(sat(dot(-L_seed, Nf) * 0.5 + 0.5), 3.2) * thinness
                 * exp(-seedDist * 0.54) * (0.20 + 0.72 * uOpen + 0.55 * uStartlePulse + 0.50 * uResonanceWave);
  float backBH = pow(sat(dot(-L_bh, Nf) + 0.16), 4.0) * thinness;

  col += mix(uCoreCool, uCoreWarm, 0.52 + 0.35 * uStartlePulse) * backSeed * 0.30;
  col += uCoreWarm * backBH * (0.15 + 0.13 * uOpen);

  float specBH = peak(dot(R, L_bh), 110.0);
  col += uCoreWarm * specBH * 1.25;

  // 5) 双层视差内嵌激光微米蚀刻黄金光脉 + 捏合释放行波脉冲
  vec2 etchUv = vUv + refrG.xy * 0.016;
  float uSym = abs(etchUv.x * 2.0 - 1.0);
  float sPos = etchUv.y;
  float midCapillary = exp(-sq(uSym / 0.0055)) * (1.0 - smoothstep(0.86, 0.98, sPos));
  float branchField = fract(sPos * 5.5 - uSym * 1.75);
  float branchLine = exp(-sq((branchField - 0.5) / 0.0095))
                   * smoothstep(0.015, 0.055, uSym)
                   * (1.0 - smoothstep(0.76, 0.92, uSym))
                   * smoothstep(0.10, 0.18, sPos)
                   * (1.0 - smoothstep(0.84, 0.94, sPos));
  float rimScale = smoothstep(0.88, 0.96, uSym) * exp(-sq((fract(sPos * 28.0) - 0.5) / 0.08)) * 0.45;
  float pixelVein = max(max(midCapillary, branchLine * 0.78), rimScale);

  if (pixelVein > 0.015) {
    float wave = 0.35 + 0.65 * pow(0.5 + 0.5 * sin((sPos * 10.5 + uSym * 3.0) - uTime * (2.2 + 1.8 * uOpen)), 2.0);
    float surge = exp(-sq((sPos - uResonanceProg) / 0.16)) * uResonanceWave * 3.15;
    float selPulse = vSelectGlow * (1.15 + 0.45 * sin(uTime * 4.2 - sPos * 5.0));
    vec3 etchCol = mix(uCoreCool, uVeinTint, clamp(0.72 + 0.26 * uOpen + vSelectGlow * 0.25, 0.0, 1.0));
    col += etchCol * pixelVein * (wave * (0.28 + 0.68 * uOpen) + surge + selPulse) * (0.58 + 0.65 * rim);
  }
  if (vSelectGlow > 0.01) {
    col += uVeinTint * rim * vSelectGlow * 0.26;
  }
  if (matEdgeGlow > 0.005) {
    col += mix(uCoreCool, vec3(0.95, 0.98, 1.0), 0.62) * matEdgeGlow * 1.25;
  }

  float alpha = clamp(0.26 + 0.44 * opticalDepth + 0.56 * fresnel + 0.26 * pixelVein + 0.08 * vVein + 0.06 * vSelectGlow + 0.28 * matEdgeGlow, 0.22, 0.96);
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.48)), alpha);
}
`;

/* ============================================================================
 * 3. 中央双锥圣核：16 步三维体全息球面谐波干涉与焦散晶种着色器
 * ============================================================================ */
export const volumetricSeedVertex = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vCamLocal;

void main() {
  vLocalPos = position;
  vLocalNormal = normal;
  vCamLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const volumetricSeedFragment = /* glsl */ `
precision highp float;
${SHARED_GLSL}
${glslNoise}

varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vCamLocal;

uniform float uTime;
uniform float uOpen;
uniform float uCharge;
uniform float uMaterialize;
uniform float uResonanceWave;
uniform float uStartlePulse;
uniform vec3  uCoreWarm;
uniform vec3  uCoreCool;

void main() {
  if (uMaterialize < 0.999) {
    if (uMaterialize <= 0.001) discard;
    float scanY = mix(-2.25, 2.85, uMaterialize);
    float worldSeedY = 0.80 + vLocalPos.y * 0.38;
    if (worldSeedY > scanY + 0.08) discard;
  }
  vec3 fdx = dFdx(vLocalPos);
  vec3 fdy = dFdy(vLocalPos);
  vec3 fc = cross(fdx, fdy);
  vec3 N = length(fc) > 1e-7 ? normalize(fc) : safeUnit(vLocalNormal);
  vec3 V = safeUnit(vCamLocal - vLocalPos);
  if (dot(N, V) < 0.0) N = -N;

  float NdotV = max(dot(N, V), 1e-3);
  float fresnel = peak(1.0 - NdotV, 3.2);

  vec3 rd = safeUnit(refract(-V, N, 1.0 / 1.62));
  vec3 p = vLocalPos;

  vec3 accum = vec3(0.0);
  float stepLen = 0.044;
  float speedBoost = 1.0 + uCharge * 1.4 + uResonanceWave * 0.8;

  for (int i = 0; i < 16; i++) {
    p += rd * stepLen;
    float rad = length(p.xz) / 0.35 + abs(p.y) / 0.70;
    if (rad > 1.06) break;

    float r3 = max(length(p), 1e-3);
    vec3 u = p / r3;

    float t = uTime * 0.85 * speedBoost;
    float sh1 = sin(7.0 * u.y + 4.0 * atan(u.z, u.x) - t * 1.8) * cos(6.0 * u.x + t);
    float sh2 = cos(10.0 * r3 - t * 2.4 + 4.0 * u.z * u.y);
    float filament = exp(-abs(sh1 + sh2 * 0.55) * (18.5 - 4.0 * uCharge));

    float heartSpark = exp(-r3 * r3 * 48.0);
    float env = 1.0 - smoothstep(0.50, 1.04, rad);

    vec3 warm = mix(uCoreWarm, vec3(1.0, 0.94, 0.84), 0.45);
    vec3 c = mix(uCoreCool, uCoreWarm, smoothstep(0.22, 0.88, filament) + uStartlePulse * 0.35) * filament * 0.14;
    c += warm * heartSpark * (0.078 + 0.06 * uCharge + 0.07 * uResonanceWave);
    accum += c * env;
  }

  vec3 R = reflect(-V, N);
  float facetSpec = peak(dot(R, safeUnit(vec3(-0.38, 0.72, 0.58))), 38.0);
  vec3 shellTint = vec3(0.012, 0.032, 0.056)
                 + uCoreCool * fresnel * 0.48
                 + uCoreWarm * facetSpec * 0.68;

  float energyGain = 0.62 + 0.68 * uOpen + 0.45 * uCharge + 0.55 * uResonanceWave + 0.42 * uStartlePulse;
  vec3 outCol = shellTint + accum * energyGain;
  float alpha = clamp(0.74 + 0.24 * fresnel + clamp(length(accum), 0.0, 0.25), 0.0, 0.98);
  gl_FragColor = vec4(clamp(outCol, vec3(0.0), vec3(1.36)), alpha);
}
`;

/* ============================================================================
 * 4. 4,200 颗粒子着色器：淡雅手写 Blossom（逐笔写出 + 果冻物理）→ 真实花表雕塑 → 外围轻盈星尘
 * ============================================================================ */
export const pollenCurlVertex = /* glsl */ `
${SHARED_GLSL}
attribute float aSeed;
attribute float aOrbit;
attribute float aBand;
attribute float aWarmth;
attribute vec3  aTextPos;
attribute float aStrokeProgress;
attribute vec3  aFlowerPos;
attribute vec3  aJellyOffset;

uniform float uTime;
uniform float uOpen;
uniform float uPixelRatio;
uniform float uIsMobile;
uniform float uResonanceWave;
uniform vec3  uFocusLocal;
uniform vec3  uPollenCool;
uniform vec3  uPollenWarm;
uniform float uWriteProgress;
uniform float uMorphToFlower;
uniform float uMaterialize;
uniform float uInvRootYaw;

varying vec3  vColor;
varying float vAlpha;
varying float vCrisp;
varying float vScanGlow;

// 五段淡雅莫兰迪冷光色带：沿 Blossom 真实书写路径连续平滑插值，无色块断层
vec3 sampleBlossomGradient(float t) {
  vec3 c0 = vec3(0.561, 0.839, 0.784); // #8FD6C8 淡薄荷冰青
  vec3 c1 = vec3(0.612, 0.784, 0.910); // #9CC8E8 柔雾月光蓝
  vec3 c2 = vec3(0.722, 0.706, 0.910); // #B8B4E8 浅丁香雾紫
  vec3 c3 = vec3(0.839, 0.706, 0.808); // #D6B4CE 淡烟雾粉
  vec3 c4 = vec3(0.608, 0.737, 0.878); // #9BBCE0 柔雾冰蓝

  float x = clamp(t, 0.0, 1.0);
  if (x < 0.25) return mix(c0, c1, smoothstep(0.0, 0.25, x));
  if (x < 0.52) return mix(c1, c2, smoothstep(0.25, 0.52, x));
  if (x < 0.78) return mix(c2, c3, smoothstep(0.52, 0.78, x));
  return mix(c3, c4, smoothstep(0.78, 1.0, x));
}

void main() {
  // 1) 外围轻盈冷色星尘轨道（实体显现后仅在花冠外围 2.15..3.85 区间微弱漂浮，不遮挡花瓣）
  float rate = (0.032 + 0.028 * fract(aSeed * 13.7)) * (1.0 + 0.45 * uResonanceWave);
  float life = fract(aSeed + uTime * rate);
  float angle = aOrbit + life * 2.4 + uTime * (0.14 + 0.08 * aBand);
  float outerR = mix(2.15, 3.85, fract(aSeed * 7.3)) + 0.25 * uOpen;
  float outerY = -0.85 + fract(aSeed * 11.7) * 3.55 + sin(uTime * 0.9 + aOrbit) * 0.14;
  vec3 dustPos = vec3(cos(angle) * outerR, outerY, sin(angle) * outerR);

  vec3 fromFocus = dustPos - uFocusLocal;
  float dFocus = max(length(fromFocus), 1e-3);
  float wake = exp(-dFocus * 0.72) * uOpen * smoothstep(0.65, 1.0, uMaterialize);
  vec3 swirlDir = safeUnit(cross(vec3(0.0, 1.0, 0.0), fromFocus));
  dustPos += (fromFocus / dFocus) * (wake * 0.48) + swirlDir * (wake * 0.36);

  // 2) 第一幕：真实手写 Blossom（按累计弧长逐笔写出 + 欠阻尼果冻弹簧位移）
  float writeP = clamp(uWriteProgress, 0.0, 1.0);
  // uWriteProgress 为 0 时严格全黑不可见；随书写推进沿笔画顺序平滑浮现
  float writeReveal = writeP <= 0.001
    ? 0.0
    : smoothstep(aStrokeProgress - 0.008, aStrokeProgress + 0.034, writeP * 1.036);
  float nibGlow = exp(-sq((writeP - aStrokeProgress) / 0.028)) * step(0.004, writeP) * step(writeP, 0.996);

  float floatY = sin(uTime * 1.65 + aStrokeProgress * 7.5 + aSeed * 6.2831) * 0.016;
  float floatZ = cos(uTime * 1.25 + aTextPos.y * 1.5 + aSeed * 9.4247) * 0.018;
  vec3 wordWorld = aTextPos + vec3(0.0, floatY, floatZ) + aJellyOffset * writeReveal;
  float jellyEnergy = clamp(length(aJellyOffset) * 1.85, 0.0, 1.0) * writeReveal;

  // 抵消 rootRef 旋转，使 Blossom 在第一幕始终正面朝向观察者
  float cs = cos(uInvRootYaw);
  float sn = sin(uInvRootYaw);
  vec3 wordLocal = vec3(
    wordWorld.x * cs + wordWorld.z * sn,
    wordWorld.y,
    -wordWorld.x * sn + wordWorld.z * cs
  );

  // 3) 第二幕：按空间噪声错峰，4,200 颗粒子沿柔和弧线飞抵真实机械花表面坐标 aFlowerPos
  float noiseDelay = fract(sin(dot(aTextPos.xy, vec2(12.9898, 78.233)) + aSeed * 43.7) * 43758.5453) * 0.36;
  float morphT = smoothstep(noiseDelay, noiseDelay + 0.64, clamp(uMorphToFlower, 0.0, 1.0));
  float arcLift = sin(morphT * 3.14159265);
  float swirlAng = (aSeed * 6.28318 + aOrbit * 0.5) * arcLift;
  vec3 arcOffset = vec3(cos(swirlAng) * 0.42, 0.24 * sin(aSeed * 19.0), sin(swirlAng) * 0.42) * arcLift;
  vec3 flowerSculptPos = mix(wordLocal, aFlowerPos, morphT) + arcOffset;

  // 4) 第三幕：自下而上扫光凝结，扫过之处粒子化作外围轻盈冷色星尘（仅保留约 34% 粒子可见）
  float scanY = mix(-2.25, 2.85, clamp(uMaterialize, 0.0, 1.0));
  float passedWave = smoothstep(scanY - 0.45, scanY + 0.12, aFlowerPos.y);
  float dustBlend = clamp(uMaterialize, 0.0, 1.0) > 0.001
    ? smoothstep(0.0, 1.0, (1.0 - passedWave) * clamp(uMaterialize * 1.18, 0.0, 1.0))
    : 0.0;
  float edgeFlash = exp(-sq((aFlowerPos.y - scanY) / 0.22)) * step(0.005, uMaterialize) * step(uMaterialize, 0.995);

  vec3 p = mix(flowerSculptPos, dustPos, dustBlend * dustBlend);
  p += normalize(aFlowerPos + vec3(0.0, 0.001, 0.0)) * (edgeFlash * 0.12);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(-mv.z, 1e-3);
  float persp = clamp(9.5 / depth, 0.45, 2.0);

  float wordStage = 1.0 - smoothstep(0.0, 0.55, uMorphToFlower);
  float sculptStage = smoothstep(0.0, 0.55, uMorphToFlower) * (1.0 - dustBlend);
  float dustStage = dustBlend;

  // 尺寸分级：Blossom 珠粒圆润清晰（笔尖处轻微缩放弹出）；花表雕塑精致锐利；实化后星尘克制
  float writePop = mix(0.42, 1.0, writeReveal) + nibGlow * 0.22;
  float pxWordBase = uIsMobile > 0.5 ? mix(5.2, 7.6, fract(aSeed * 19.3)) : mix(5.8, 8.6, fract(aSeed * 19.3));
  float pxWord = (pxWordBase + jellyEnergy * 1.6) * writePop;
  float pxSculpt = mix(3.0, 5.0, fract(aSeed * 19.3)) + edgeFlash * 2.4;
  float pxDustMax = uIsMobile > 0.5 ? 3.2 : 4.4;
  float pxDust = mix(1.4, pxDustMax, fract(aSeed * 19.3)) + wake * 1.1;

  float targetPx = pxWord * wordStage + pxSculpt * sculptStage + pxDust * dustStage;
  float maxCap = mix(uIsMobile > 0.5 ? 9.0 : 11.2, pxDustMax, dustStage);
  gl_PointSize = clamp(targetPx * mix(0.76, 1.0, persp * 0.5) * min(uPixelRatio, 2.0), 1.0, maxCap * min(uPixelRatio, 2.0));
  gl_Position = projectionMatrix * mv;

  // 透明度分级：书写阶段按 writeReveal 严格控制显现，NormalBlending 下颗粒边缘清透不糊白
  float twinkle = 0.84 + 0.16 * sin(uTime * 2.4 + aSeed * 37.0);
  float keepDust = step(0.66, aSeed);
  float alphaWord = writeReveal * (0.76 + 0.14 * twinkle + nibGlow * 0.10 + jellyEnergy * 0.08);
  float alphaSculpt = (0.72 + 0.20 * twinkle) * (1.0 + 0.35 * edgeFlash);
  float alphaDust = keepDust * twinkle * (0.24 + 0.20 * uOpen + 0.34 * wake + 0.22 * uResonanceWave) * (uIsMobile > 0.5 ? 0.72 : 1.0);
  vAlpha = clamp(alphaWord * wordStage + alphaSculpt * sculptStage + alphaDust * dustStage, 0.0, 0.96);

  // 淡雅五段渐变 → 塑形阶段平滑过渡到当前矿物主题色
  vec3 cWord = sampleBlossomGradient(aStrokeProgress);
  // 笔尖与果冻波浪处仅提亮 10–14% 柔润珠光，绝不越过 Bloom 0.88 阈值导致刺眼纯白
  cWord = mix(cWord, vec3(0.86, 0.91, 0.95), nibGlow * 0.26 + jellyEnergy * 0.22);
  vec3 cSculpt = mix(uPollenCool, mix(uPollenWarm, vec3(0.88, 0.94, 0.98), 0.45), 0.32 + 0.50 * edgeFlash);
  vec3 cDust = mix(uPollenCool, uPollenWarm, aWarmth * 0.65 + wake * 0.35);

  vColor = cWord * wordStage + cSculpt * sculptStage + cDust * dustStage;
  vCrisp = clamp(wordStage * 0.92 + sculptStage * 0.78 + dustStage * 0.45, 0.0, 1.0);
  vScanGlow = edgeFlash * (1.0 - dustStage * 0.5);
}
`;

export const pollenCurlFragment = /* glsl */ `
precision highp float;

varying vec3  vColor;
varying float vAlpha;
varying float vCrisp;
varying float vScanGlow;

void main() {
  if (vAlpha <= 0.005) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;

  // NormalBlending 缎面珠粒质感：外缘柔润抗锯齿，中心微弱珠光（开场亮度严格 <= 0.84 低于 Bloom 0.88 阈值，绝不刺眼发白）
  float bead = smoothstep(1.0, mix(0.22, 0.48, vCrisp), d2);
  float satinCore = exp(-d2 * 5.2) * 0.14;
  vec3 col = vColor * (0.76 + satinCore) + vec3(0.18, 0.22, 0.28) * vScanGlow * 0.85;
  float maxLum = mix(0.84, 1.16, clamp(vScanGlow, 0.0, 1.0));
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(maxLum)), clamp(vAlpha * bead, 0.0, 0.94));
}
`;
