import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { backdropFragment, backdropVertex, starFragment, starVertex } from '../shaders/spaceBackdrop';
import { useBlossomStore } from '../store/useBlossomStore';
import { mulberry32 } from '../utils/procedural';

interface StarLayerCfg {
  count: number;
  rMin: number;
  rMax: number;
  sizeMin: number;
  sizeMax: number;
  brightMin: number;
  brightMax: number;
  speedMin: number;
  speedMax: number;
  twinkle: number;
  attenuate: boolean;
  attenRef: number;
  bandBias: number;
  spin: number;
  spikeChance: number;
  seed: number;
}

const STAR_LAYERS: StarLayerCfg[] = [
  {
    count: 34000, rMin: 760, rMax: 880, sizeMin: 0.62, sizeMax: 1.08,
    brightMin: 0.04, brightMax: 0.24, speedMin: 0.08, speedMax: 0.22, twinkle: 0.08,
    attenuate: false, attenRef: 1, bandBias: 0.66, spin: 0.0, spikeChance: 0, seed: 7,
  },
  {
    count: 9500, rMin: 480, rMax: 640, sizeMin: 0.75, sizeMax: 1.75,
    brightMin: 0.20, brightMax: 0.78, speedMin: 0.16, speedMax: 0.48, twinkle: 0.14,
    attenuate: false, attenRef: 1, bandBias: 0.38, spin: 0.00003, spikeChance: 0.002, seed: 11,
  },
  {
    count: 1800, rMin: 120, rMax: 340, sizeMin: 1.0, sizeMax: 2.15,
    brightMin: 0.32, brightMax: 0.88, speedMin: 0.30, speedMax: 0.85, twinkle: 0.18,
    attenuate: true, attenRef: 210, bandBias: 0.30, spin: 0.00007, spikeChance: 0.014, seed: 23,
  },
];

const STAR_PALETTE = [
  { c: new THREE.Color('#A8CCF5'), w: 0.28 },
  { c: new THREE.Color('#F0F5FF'), w: 0.36 },
  { c: new THREE.Color('#F6E2C4'), w: 0.25 },
  { c: new THREE.Color('#E2A265'), w: 0.11 },
];

const BAND_NORMAL = new THREE.Vector3(0.443, 0.875, -0.196).normalize();

function pickStarColor(rnd: () => number): THREE.Color {
  let x = rnd();
  for (const p of STAR_PALETTE) {
    if (x < p.w) return p.c;
    x -= p.w;
  }
  return STAR_PALETTE[1].c;
}

function buildStarGeometry(cfg: StarLayerCfg): THREE.BufferGeometry {
  const rnd = mulberry32(cfg.seed);
  const pos = new Float32Array(cfg.count * 3);
  const size = new Float32Array(cfg.count);
  const phase = new Float32Array(cfg.count);
  const speed = new Float32Array(cfg.count);
  const bright = new Float32Array(cfg.count);
  const spike = new Float32Array(cfg.count);
  const color = new Float32Array(cfg.count * 3);

  const v = new THREE.Vector3();
  const tangentA = new THREE.Vector3(1, 0, 0).cross(BAND_NORMAL).normalize();
  const tangentB = BAND_NORMAL.clone().cross(tangentA).normalize();

  for (let i = 0; i < cfg.count; i++) {
    if (rnd() < cfg.bandBias) {
      const a = rnd() * Math.PI * 2;
      const spread = (rnd() + rnd() + rnd() - 1.5) * 0.17;
      v.copy(tangentA)
        .multiplyScalar(Math.cos(a))
        .addScaledVector(tangentB, Math.sin(a))
        .addScaledVector(BAND_NORMAL, spread);
    } else {
      const u = rnd() * 2 - 1;
      const t = rnd() * Math.PI * 2;
      const s = Math.sqrt(Math.max(1 - u * u, 0));
      v.set(s * Math.cos(t), u, s * Math.sin(t));
    }
    const len = v.length();
    if (len < 1e-4) v.set(0, 1, 0);
    else v.multiplyScalar(1 / len);

    const r = cfg.rMin + (cfg.rMax - cfg.rMin) * Math.pow(rnd(), 0.72);
    pos[i * 3] = v.x * r;
    pos[i * 3 + 1] = v.y * r;
    pos[i * 3 + 2] = v.z * r;

    const k = Math.pow(rnd(), 2.8);
    const isHero = cfg.spikeChance > 0 && rnd() < cfg.spikeChance && k > 0.16;
    size[i] = cfg.sizeMin + (cfg.sizeMax - cfg.sizeMin) * k * (isHero ? 1.4 : 1.0);
    bright[i] = cfg.brightMin + (cfg.brightMax - cfg.brightMin) * Math.pow(rnd(), 1.9) * (0.62 + 0.50 * k);
    spike[i] = isHero ? 0.62 + 0.35 * k : 0.0;
    phase[i] = rnd() * Math.PI * 2;
    speed[i] = cfg.speedMin + (cfg.speedMax - cfg.speedMin) * rnd();

    const c = pickStarColor(rnd);
    color[i * 3] = c.r;
    color[i * 3 + 1] = c.g;
    color[i * 3 + 2] = c.b;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  g.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));
  g.setAttribute('aSpike', new THREE.BufferAttribute(spike, 1));
  g.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  g.computeBoundingSphere();
  return g;
}

function StarLayer({ cfg }: { cfg: StarLayerCfg }) {
  const pixelRatio = useThree((s) => s.viewport.dpr);
  const geometry = useMemo(() => buildStarGeometry(cfg), [cfg]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: starVertex,
        fragmentShader: starFragment,
        uniforms: {
          uTime: { value: cfg.seed * 3.1 },
          uPixelRatio: { value: 1 },
          uAttenuate: { value: cfg.attenuate ? 1 : 0 },
          uAttenRef: { value: cfg.attenRef },
          uTwinkleAmt: { value: cfg.twinkle },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
      }),
    [cfg],
  );

  useEffect(() => {
    material.uniforms.uPixelRatio.value = pixelRatio;
  }, [material, pixelRatio]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const points = useMemo(() => new THREE.Points(geometry, material), [geometry, material]);

  useFrame((_, delta) => {
    if (useBlossomStore.getState().reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    material.uniforms.uTime.value += dt;
    if (cfg.spin > 0) points.rotateOnAxis(BAND_NORMAL, cfg.spin * dt);
  });

  return <primitive object={points} frustumCulled={false} renderOrder={-10} />;
}

/**
 * 克制、深邃、安静的 NASA 级宇宙深空背景与远景微光星野（绝不喧宾夺主抢夺机械莲华注意力）
 */
export function BlossomBackdrop() {
  const skyGeo = useMemo(() => new THREE.SphereGeometry(950, 48, 32), []);
  const skyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: backdropVertex,
        fragmentShader: backdropFragment,
        uniforms: {
          uDeep: { value: new THREE.Color('#04070E') },
          uMid: { value: new THREE.Color('#0A111F') },
          uIce: { value: new THREE.Color('#6E95B8') },
          uIce2: { value: new THREE.Color('#8FAECB') },
          uWarm: { value: new THREE.Color('#E2A265') },
          uTime: { value: 0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    [],
  );

  useEffect(
    () => () => {
      skyGeo.dispose();
      skyMat.dispose();
    },
    [skyGeo, skyMat],
  );

  useFrame((_, delta) => {
    if (!useBlossomStore.getState().reducedMotion) {
      skyMat.uniforms.uTime.value += Math.min(delta, 0.05);
    }
  });

  return (
    <group>
      <mesh geometry={skyGeo} material={skyMat} renderOrder={-100} frustumCulled={false} />
      {STAR_LAYERS.map((cfg) => (
        <StarLayer key={cfg.seed} cfg={cfg} />
      ))}
    </group>
  );
}
