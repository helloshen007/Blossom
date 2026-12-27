import { glslDither, glslNoise } from './common';

export const glslSkyField = /* glsl */ `
const vec3 GAL_N  = vec3(0.442936, 0.874873, -0.195972);
const vec3 GAL_T1 = vec3(0.892173, -0.451694, 0.0);
const vec3 GAL_T2 = vec3(0.088519, 0.174841, 0.980610);

float galacticNoise(vec2 uv, float cells) {
  vec2 p = uv * cells;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 x = mod(cell.xx + vec2(0.0, 1.0), max(cells, 1.0));
  vec2 y = cell.yy + vec2(0.0, 1.0);
  float a = mix(hash12(vec2(x.x, y.x)), hash12(vec2(x.y, y.x)), f.x);
  float b = mix(hash12(vec2(x.x, y.y)), hash12(vec2(x.y, y.y)), f.x);
  return mix(a, b, f.y) - 0.5;
}

float galacticCloud(vec2 uv, float cells, float footprint) {
  float sum = 0.0;
  float weight = 0.5;
  float shear = 0.43;
  for (int layer = 0; layer < 7; layer++) {
    float visibility = 1.0 - smoothstep(0.34, 0.95, cells * footprint);
    if (visibility < 0.001) break;
    vec2 strand = vec2(uv.x + uv.y * shear, uv.y);
    sum += weight * visibility * galacticNoise(strand, cells);
    uv += vec2(0.273, 0.427);
    shear *= -1.07;
    weight *= 0.69;
    cells *= 2.0;
  }
  return sum;
}

vec3 evalDeepSky(vec3 dir, float time, vec3 uDeep, vec3 uMid, vec3 uIce, vec3 uIce2, vec3 uWarm) {
  vec3 d = dir / max(length(dir), 1e-4);
  float latitude = dot(d, GAL_N);
  float pixel = max(length(dFdx(d)), length(dFdy(d)));
  float haze = fbm3(d * 3.4 + vec3(0.0, time * 0.00023, 4.2));
  float halo = exp(-latitude * latitude * 4.4);
  vec3 col = mix(uDeep, uMid, clamp(0.05 + 0.62 * haze + 0.14 * halo, 0.0, 1.0));
  col += uIce * (0.004 + 0.008 * halo) * smoothstep(0.38, 0.78, haze);

  float scattering = max(0.0, dot(d, vec3(0.132, 0.949, 0.286)));
  if (scattering > 0.66) {
    vec3 p = d * vec3(5.0, 8.0, 9.0);
    float flow = fbm4(p + 2.4 * haze);
    float mist = fbm4(2.2 * p + 3.1 * flow);
    float veil = smoothstep(0.28, 0.75, flow + 0.4 * mist - 0.16);
    float threads = fbm3(p * 6.1 + vec3(mist, flow, haze) * 4.4);
    float light = pow(clamp(scattering, 0.0, 1.0), 10.0) * veil * veil;
    col += uIce2 * (0.010 + 0.11 * threads * mist) * light;
  }

  float fade = 1.0 - smoothstep(0.38, 0.67, abs(latitude));
  if (fade < 0.001) return clamp(col, vec3(0.0), vec3(1.4));
  float depth = dot(d, GAL_T2);
  float longitude = atan(dot(d, GAL_T1), abs(depth) < 1e-6 ? 1e-6 : depth);
  vec2 uv = vec2(longitude, latitude) * 0.15915494;
  float warp = galacticNoise(uv + vec2(0.19, 0.53), 11.0);
  float eddy = galacticNoise(uv + vec2(0.37, 0.30), 31.0);
  uv += vec2(0.018 * eddy, 0.022 * warp + 0.008 * eddy);

  float cloud = galacticCloud(uv * vec2(1.0, 1.38), 23.0, pixel * 0.25);
  float dust = galacticCloud(uv * vec2(1.0, 1.66) + vec2(0.38, 0.13 + cloud * 0.009), 39.0, pixel * 0.32);
  float lat = latitude + 0.091 * warp + 0.033 * eddy;
  float band = exp(-lat * lat * 29.0);
  float spine = exp(-lat * lat * 113.0);
  float core = pow(clamp(dot(d, vec3(-0.38, 0.36, -0.85)), 0.0, 1.0), 7.0);

  float fissure = lat + 0.114 * cloud + 0.09 * dust + 0.013;
  float rift = exp(-fissure * fissure * 337.0);
  float extinction = 1.0 - 0.96 * smoothstep(0.18, 0.89, rift + 1.53 * dust + 0.20 * eddy);
  float field = clamp(0.62 + cloud * 2.35 + 0.48 * eddy, 0.07, 1.52);
  float knots = max(0.0, 0.45 + 2.40 * cloud - 1.15 * dust);
  float light = (0.026 * band + 0.038 * spine) * field * field;
  light += (0.007 * halo + 0.020 * band) * knots * knots;
  light *= (0.46 + 0.65 * core + 0.22 * depth) * extinction;

  vec3 pearl = mix(uIce2, vec3(0.87, 0.88, 0.93), 0.5);
  vec3 ivory = mix(vec3(0.89, 0.86, 0.79), uWarm, 0.18);
  vec3 starlight = mix(pearl, ivory, core * smoothstep(0.0, 1.12, spine + 0.72 * cloud));
  col += fade * (starlight * light + uIce * 0.011 * band * field);
  return clamp(col, vec3(0.0), vec3(1.4));
}
`;

export const backdropVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const backdropFragment = /* glsl */ `
precision highp float;

uniform vec3  uDeep;
uniform vec3  uMid;
uniform vec3  uIce;
uniform vec3  uIce2;
uniform vec3  uWarm;
uniform float uTime;

varying vec3 vDir;

${glslNoise}
${glslSkyField}
${glslDither}

void main() {
  vec3 col = evalDeepSky(vDir, uTime, uDeep, uMid, uIce, uIce2, uWarm);
  col = ditherRGB(col, gl_FragCoord.xy, fract(uTime));
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

export const starVertex = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aSpeed;
attribute float aBright;
attribute float aSpike;
attribute vec3  aColor;

uniform float uTime;
uniform float uPixelRatio;
uniform float uAttenuate;
uniform float uAttenRef;
uniform float uTwinkleAmt;

varying vec3  vColor;
varying float vAlpha;
varying float vSpike;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float depth = max(-mv.z, 1e-3);

  float tw = sin(uTime * aSpeed + aPhase) * 0.5 + 0.5;
  float tw2 = sin(uTime * aSpeed * 2.13 + aPhase * 1.61) * 0.5 + 0.5;
  float twinkle = 1.0 - uTwinkleAmt + uTwinkleAmt * (0.72 * tw + 0.28 * tw2);

  float atten = mix(1.0, clamp(uAttenRef / depth, 0.3, 2.4), uAttenuate);
  float size = aSize * uPixelRatio * atten;

  float drawSize = max(size, 1.0);
  float energy = clamp(size / drawSize, 0.0, 1.0);

  float pad = aSpike > 0.05 ? 5.2 : 2.2;
  gl_PointSize = clamp(drawSize * pad, 1.6, 36.0);
  gl_Position = projectionMatrix * mv;

  vColor = aColor;
  vAlpha = aBright * twinkle * energy;
  vSpike = aSpike;
}
`;

export const starFragment = /* glsl */ `
varying vec3  vColor;
varying float vAlpha;
varying float vSpike;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;

  float a;
  if (vSpike > 0.05) {
    vec2 q = vec2(p.x * 0.951 - p.y * 0.309, p.x * 0.309 + p.y * 0.951);
    float core = exp(-d2 * 44.0);
    float halo = exp(-d2 * 8.0) * 0.20;
    float sx = exp(-abs(q.y) * 34.0) * exp(-abs(q.x) * 2.6);
    float sy = exp(-abs(q.x) * 34.0) * exp(-abs(q.y) * 2.6);
    float spikes = (sx + sy) * 0.52 * vSpike;
    a = (core + halo + spikes) * (1.0 - smoothstep(0.62, 1.0, d2));
  } else {
    float core = exp(-d2 * 18.0);
    float halo = exp(-d2 * 4.5) * 0.15;
    a = (core + halo) * (1.0 - d2);
  }

  vec3 c = vColor * vAlpha * a;
  gl_FragColor = vec4(clamp(c, vec3(0.0), vec3(1.25)), 1.0);
}
`;
