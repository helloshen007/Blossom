import { useEffect, useMemo, useRef } from 'react';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createFrostedCrystalTexture,
  createLotusMineralAtlas,
  frostedQuartzFragment,
  frostedQuartzVertex,
  lotusMetalFragment,
  lotusMetalVertex,
  pollenCurlFragment,
  pollenCurlVertex,
  volumetricSeedFragment,
  volumetricSeedVertex,
} from '../shaders/lotusReliquaryShaders';
import { PETAL_SAFE_BOUNDS, liveTelemetry, useBlossomStore } from '../store/useBlossomStore';
import { MINERAL_THEMES } from '../types/blossom';
import { createLotusCosmicIBL, KEY_LIGHT_DIR, SKY_RIM_DIR } from '../utils/lotusEnvMap';
import {
  ESCAPEMENT_AZIMUTHS,
  ESCAPEMENT_RAD,
  ESCAPEMENT_Y,
  GEAR_MODULE,
  GEAR_ORBIT_R,
  GEAR_PLANE_Y,
  GEAR_PLANET_Z,
  GEAR_RING_OUTER_R,
  GEAR_RING_Z,
  GEAR_SUN_Z,
  GEAR_THICK,
  GIMBAL_CENTER_Y,
  GIMBAL_INNER_R,
  GIMBAL_OUTER_R,
  GIMBAL_SEED_SCALE,
  LEAD_SCREW_BASE_Y,
  LEAD_SCREW_LEAD,
  LEAD_SCREW_LENGTH,
  LOTUS_TIERS,
  MAT_BRONZE,
  MAT_GRAPHITE,
  MAT_IRIDIUM,
  PLANET_AZIMUTHS,
  buildActuatorCollarGeometry,
  buildEscapementGeometries,
  buildGimbalRing,
  buildGimbalYoke,
  buildHydraulicCylinderGeos,
  buildLeadScrew,
  buildPedestalAndAltarGeometry,
  buildPetalTierGeometries,
  buildPollenGeometry,
  buildRingGear,
  buildSentientSeedGeometry,
  buildSpurGear,
} from '../utils/lotusReliquaryBuilder';
import {
  DANCE_DEFAULT_BPM,
  DANCE_SAFE_MICRO_SCALE,
  DANCE_SMOOTH_EXIT_SEC,
  createDanceFrameSignal,
  evaluateDanceChoreography,
  type DanceDriverInput,
} from '../utils/danceChoreography';
import {
  buildIntroWordData,
  createJellyPhysics,
  getIntroWriteDuration,
  resetJellyPhysics,
  stepJellyPhysics,
  type IntroGlyphKey,
} from '../utils/helloParticles';
import { soundEngine } from '../utils/soundEngine';

const { damp, clamp } = THREE.MathUtils;

const COLLAR_TOP_Y = -0.66;
const COLLAR_STROKE = 0.44;
const COLLAR_ANCHOR_OFFSET = 0.045;
const RING_INITIAL_PHASE = Math.PI / GEAR_RING_Z;
const PLANET_INITIAL_PHASES = PLANET_AZIMUTHS.map(
  (phi) => ((GEAR_SUN_Z + GEAR_PLANET_Z) / GEAR_PLANET_Z) * (phi - Math.PI / 2) + Math.PI / GEAR_PLANET_Z,
);

/** 2048x2048 高精度正交深度自阴影图集（与 KEY_LIGHT_DIR 和 SKY_RIM_DIR 严格同轴） */
function createDepthAtlas2048(dir: THREE.Vector3) {
  const camera = new THREE.OrthographicCamera(-2.8, 2.8, 2.8, -2.8, 0.2, 16);
  camera.position.copy(dir).normalize().multiplyScalar(7.5);
  camera.lookAt(0, -0.8, 0);
  camera.updateMatrixWorld();

  const target = new THREE.WebGLRenderTarget(2048, 2048, {
    depthTexture: new THREE.DepthTexture(2048, 2048),
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const matrix = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
  return { camera, target, matrix };
}

/**
 * Blossom 核心主体 ——【灵犀绽放 · 十八瓣机械冰晶莲华圣柜】
 * - 完整继承 3 层 18 枚一体成型曲面金属装甲 + 连续折光烟熏蓝宝石晶瓣
 * - 20° 渐开线行星齿轮组 (18T / 3×12T / 42T) + 3 根螺旋丝杠（严格因果联动 Δy）
 * - 18 组不缩放两段式液压推拉套筒（逐瓣独立二阶阻尼与螺旋微相位，全行程零脱缸）
 * - 3 组 15 齿瑞士钟表擒纵轮与配重游丝摆轮（独立机械心跳）
 * - 支架承托三轴 Cardan 机械万向节与 14 切面体全息双锥圣核（灵犀凝视追随）
 * - 4,200 颗无散旋度流场灵犀花粉光子流（指尖/光标三维涡流拨动）
 */
export function LotusReliquary() {
  const rootRef = useRef<THREE.Group>(null);
  const mechanicalGroupRef = useRef<THREE.Group>(null);
  const pedestalRef = useRef<THREE.Mesh>(null);
  const collarMeshRef = useRef<THREE.Mesh>(null);
  const sunRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const planetGroupRefs = useRef<(THREE.Group | null)[]>([null, null, null]);
  const planetRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);
  const screwRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);
  const escapementGroupRefs = useRef<(THREE.Group | null)[]>([null, null, null]);
  const escapeWheelRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);
  const palletForkRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);
  const balanceWheelRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);
  const gimbalRootRef = useRef<THREE.Group>(null);
  const outerGimbalRef = useRef<THREE.Group>(null);
  const innerGimbalRef = useRef<THREE.Group>(null);
  const seedGroupRef = useRef<THREE.Group>(null);

  const pixelRatio = useThree((s) => s.viewport.dpr);

  const bundle = useMemo(() => {
    const atlasTex = createLotusMineralAtlas();
    const crystalTex = createFrostedCrystalTexture(512);
    const envIBL = createLotusCosmicIBL(KEY_LIGHT_DIR);

    const sunShadow = createDepthAtlas2048(KEY_LIGHT_DIR);
    const skyShadow = createDepthAtlas2048(SKY_RIM_DIR);

    const pedestalGeo = buildPedestalAndAltarGeometry();
    const actuatorCollarGeo = buildActuatorCollarGeometry();

    const sunGearGeo = buildSpurGear(GEAR_SUN_Z, GEAR_MODULE, GEAR_THICK, 0.122, MAT_IRIDIUM, 0.98);
    const planetGearGeo = buildSpurGear(GEAR_PLANET_Z, GEAR_MODULE, GEAR_THICK, 0.022, MAT_BRONZE, 0.96);
    const ringGearGeo = buildRingGear(GEAR_RING_Z, GEAR_MODULE, GEAR_THICK, GEAR_RING_OUTER_R, MAT_GRAPHITE, 0.92);
    const leadScrewGeo = buildLeadScrew(LEAD_SCREW_LENGTH, LEAD_SCREW_LEAD);
    const { escapeWheelGeo, palletForkGeo, balanceWheelGeo, escapeBridgeGeo } = buildEscapementGeometries();

    const gimbalYokeGeo = buildGimbalYoke();
    const gimbalOuterGeo = buildGimbalRing(GIMBAL_OUTER_R, { isOuter: true });
    const gimbalInnerGeo = buildGimbalRing(GIMBAL_INNER_R, { isOuter: false });
    const { seedCrystalGeo, seedGirdleGeo } = buildSentientSeedGeometry();

    const tier0 = buildPetalTierGeometries(0);
    const tier1 = buildPetalTierGeometries(1);
    const tier2 = buildPetalTierGeometries(2);

    const pollenGeo = buildPollenGeometry(4200);

    const plumbGeo = new THREE.PlaneGeometry(0.034, 0.34);
    plumbGeo.translate(0, -2.70, 0);

    const initTheme = MINERAL_THEMES.ocean;
    const uTime = { value: 0 };
    const uOpen = { value: 0.86 };
    const uCutaway = { value: 0 };
    const uWriteProgress = { value: 0 };
    const uMaterialize = { value: 0 };
    const uMorphToFlower = { value: 0 };
    const uIsMobile = { value: 0 };
    const uCharge = { value: 0 };
    const uResonanceWave = { value: 0 };
    const uResonanceProg = { value: 0 };
    const uStartlePulse = { value: 0 };
    const uFilmShift = { value: initTheme.filmShift };
    const uKeyLightDir = { value: KEY_LIGHT_DIR.clone() };
    const uAbsorption = { value: new THREE.Vector3(...initTheme.absorption) };
    const uVeinTint = { value: new THREE.Vector3(...initTheme.veinTint) };
    const uCoreWarm = { value: new THREE.Vector3(...initTheme.coreWarm) };
    const uCoreCool = { value: new THREE.Vector3(...initTheme.coreCool) };
    const uPollenCool = { value: new THREE.Vector3(...initTheme.pollenCool) };
    const uPollenWarm = { value: new THREE.Vector3(...initTheme.pollenWarm) };

    const textPosAttr = pollenGeo.getAttribute('aTextPos') as THREE.BufferAttribute;
    const jellyPhysics = createJellyPhysics(textPosAttr.array as Float32Array);
    const danceSignal = createDanceFrameSignal();
    const danceDriverInput: DanceDriverInput = {
      bpm: DANCE_DEFAULT_BPM,
      beatTimeSec: 0,
      amplitudeScale: 1,
      audioFeatures: null,
    };

    const pedestalMetalMat = new THREE.ShaderMaterial({
      vertexShader: lotusMetalVertex,
      fragmentShader: lotusMetalFragment,
      side: THREE.DoubleSide,
      uniforms: {
        uTime,
        uOpen,
        uUseShadow: { value: 1.0 },
        uIsCollar: { value: 0.0 },
        uCutaway,
        uMaterialize,
        uResonanceWave,
        uStartlePulse,
        uKeyLightDir,
        uCoreWarm,
        uCoreCool,
        uAtlas: { value: atlasTex },
        uEnvSharp: { value: envIBL.sharpTex },
        uEnvRough: { value: envIBL.roughTex },
        uSunDepth: { value: sunShadow.target.depthTexture },
        uSkyDepth: { value: skyShadow.target.depthTexture },
        uSunMatrix: { value: sunShadow.matrix },
        uSkyMatrix: { value: skyShadow.matrix },
      },
      toneMapped: false,
    });

    const dynamicMetalMat = new THREE.ShaderMaterial({
      vertexShader: lotusMetalVertex,
      fragmentShader: lotusMetalFragment,
      side: THREE.DoubleSide,
      uniforms: {
        uTime,
        uOpen,
        uUseShadow: { value: 0.0 },
        uIsCollar: { value: 0.0 },
        uCutaway,
        uMaterialize,
        uResonanceWave,
        uStartlePulse,
        uKeyLightDir,
        uCoreWarm,
        uCoreCool,
        uAtlas: { value: atlasTex },
        uEnvSharp: { value: envIBL.sharpTex },
        uEnvRough: { value: envIBL.roughTex },
        uSunDepth: { value: sunShadow.target.depthTexture },
        uSkyDepth: { value: skyShadow.target.depthTexture },
        uSunMatrix: { value: sunShadow.matrix },
        uSkyMatrix: { value: skyShadow.matrix },
      },
      toneMapped: false,
    });

    const collarMetalMat = new THREE.ShaderMaterial({
      vertexShader: lotusMetalVertex,
      fragmentShader: lotusMetalFragment,
      side: THREE.DoubleSide,
      uniforms: {
        uTime,
        uOpen,
        uUseShadow: { value: 0.0 },
        uIsCollar: { value: 1.0 },
        uCutaway,
        uMaterialize,
        uResonanceWave,
        uStartlePulse,
        uKeyLightDir,
        uCoreWarm,
        uCoreCool,
        uAtlas: { value: atlasTex },
        uEnvSharp: { value: envIBL.sharpTex },
        uEnvRough: { value: envIBL.roughTex },
        uSunDepth: { value: sunShadow.target.depthTexture },
        uSkyDepth: { value: skyShadow.target.depthTexture },
        uSunMatrix: { value: sunShadow.matrix },
        uSkyMatrix: { value: skyShadow.matrix },
      },
      toneMapped: false,
    });

    const quartzMat = new THREE.ShaderMaterial({
      vertexShader: frostedQuartzVertex,
      fragmentShader: frostedQuartzFragment,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime,
        uOpen,
        uFilmShift,
        uMaterialize,
        uResonanceWave,
        uResonanceProg,
        uStartlePulse,
        uKeyLightDir,
        uAbsorption,
        uVeinTint,
        uCoreWarm,
        uCoreCool,
        uCrystalTex: { value: crystalTex },
        uEnvSharp: { value: envIBL.sharpTex },
        uEnvRough: { value: envIBL.roughTex },
      },
      toneMapped: false,
    });

    const seedMat = new THREE.ShaderMaterial({
      vertexShader: volumetricSeedVertex,
      fragmentShader: volumetricSeedFragment,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime,
        uOpen,
        uCharge,
        uMaterialize,
        uResonanceWave,
        uStartlePulse,
        uCoreWarm,
        uCoreCool,
      },
      toneMapped: false,
    });

    const pollenMat = new THREE.ShaderMaterial({
      vertexShader: pollenCurlVertex,
      fragmentShader: pollenCurlFragment,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      uniforms: {
        uTime,
        uOpen,
        uPixelRatio: { value: 1 },
        uIsMobile,
        uResonanceWave,
        uFocusLocal: { value: new THREE.Vector3(0, 50, 50) },
        uPollenCool,
        uPollenWarm,
        uWriteProgress,
        uMorphToFlower,
        uMaterialize,
        uInvRootYaw: { value: 0.25 },
      },
      toneMapped: false,
    });

    const plumbMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpen;
        uniform vec3  uCoreCool;
        varying vec2 vUv;
        void main() {
          float x = abs(vUv.x * 2.0 - 1.0);
          float beam = exp(-x * x * 16.0);
          float vFade = pow(clamp(vUv.y, 0.0, 1.0), 1.8) * smoothstep(1.0, 0.85, vUv.y);
          vec3 col = uCoreCool * beam * vFade * (0.42 + 0.45 * uOpen);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      uniforms: { uOpen, uCoreCool },
      side: THREE.DoubleSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // 精确解算包含独立单瓣拨动微浪 ([-0.04, +0.11] rad) 的液压杆全极限行程，确保任何瞬态 100% 不脱缸
    const tmpRotY = new THREE.Matrix4();
    const tmpHinge = new THREE.Matrix4();
    const tmpTilt = new THREE.Matrix4();
    const tmpPetal = new THREE.Matrix4();
    const tmpLug = new THREE.Vector3();
    const tmpAnchor = new THREE.Vector3();

    const outerCylGeos: THREE.BufferGeometry[] = [];
    const pistonGeos: THREE.BufferGeometry[] = [];
    const outerCylInsts: THREE.InstancedMesh[] = [];
    const pistonInsts: THREE.InstancedMesh[] = [];
    const tierRetractLens: number[] = [];

    for (let t = 0; t < 3; t++) {
      const spec = LOTUS_TIERS[t];
      let lMin = Infinity;
      let lMax = 0;
      const az = spec.azimuthOffset;

      for (const cOpen of [0, 1]) {
        const cy = COLLAR_TOP_Y - COLLAR_STROKE * cOpen;
        tmpAnchor.set(Math.sin(az) * spec.collarR, cy + COLLAR_ANCHOR_OFFSET, Math.cos(az) * spec.collarR);
        for (const pOpen of [0, 1]) {
          for (const extra of pOpen > 0 ? [-0.045, 0.115] : [0]) {
            const tilt = Math.max(
              spec.closedAngle,
              spec.closedAngle + (spec.openAngle - spec.closedAngle) * pOpen + extra,
            );
            tmpRotY.makeRotationY(az);
            tmpHinge.makeTranslation(0, spec.hingeY, spec.hingeR);
            tmpTilt.makeRotationX(tilt);
            tmpPetal.copy(tmpRotY).multiply(tmpHinge).multiply(tmpTilt);
            tmpLug.set(spec.lugLocal[0], spec.lugLocal[1], spec.lugLocal[2]).applyMatrix4(tmpPetal);
            const len = tmpLug.distanceTo(tmpAnchor);
            if (len < lMin) lMin = len;
            if (len > lMax) lMax = len;
          }
        }
      }

      const pistonLen = 0.90 * lMin;
      const cylLen = clamp(lMax - pistonLen + 0.085, 0.30, 0.93 * lMin);
      tierRetractLens.push(Math.max(pistonLen + 0.03, cylLen + 0.022));

      const { outerGeo, pistonGeo } = buildHydraulicCylinderGeos(cylLen, pistonLen);
      outerCylGeos.push(outerGeo);
      pistonGeos.push(pistonGeo);

      const outerInst = new THREE.InstancedMesh(outerGeo, dynamicMetalMat, spec.count);
      const pistonInst = new THREE.InstancedMesh(pistonGeo, dynamicMetalMat, spec.count);
      outerInst.frustumCulled = false;
      pistonInst.frustumCulled = false;
      outerCylInsts.push(outerInst);
      pistonInsts.push(pistonInst);
    }

    const armorInst0 = new THREE.InstancedMesh(tier0.armorGeo, dynamicMetalMat, 6);
    const armorInst1 = new THREE.InstancedMesh(tier1.armorGeo, dynamicMetalMat, 6);
    const armorInst2 = new THREE.InstancedMesh(tier2.armorGeo, dynamicMetalMat, 6);

    const crystalInst0 = new THREE.InstancedMesh(tier0.crystalGeo, quartzMat, 6);
    const crystalInst1 = new THREE.InstancedMesh(tier1.crystalGeo, quartzMat, 6);
    const crystalInst2 = new THREE.InstancedMesh(tier2.crystalGeo, quartzMat, 6);
    // 固定透明渲染序：晶核(1) -> 内瓣(2) -> 中瓣(3) -> 外瓣(4)，保证 18 片花瓣任意角度都透见内部晶核
    crystalInst2.renderOrder = 2;
    crystalInst1.renderOrder = 3;
    crystalInst0.renderOrder = 4;

    const initZeroColor = new THREE.Color(0, 0, 0);
    for (const im of [crystalInst0, crystalInst1, crystalInst2]) {
      for (let i = 0; i < 6; i++) {
        im.setColorAt(i, initZeroColor);
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    for (const im of [armorInst0, armorInst1, armorInst2, crystalInst0, crystalInst1, crystalInst2]) {
      im.frustumCulled = false;
    }

    return {
      atlasTex,
      crystalTex,
      envIBL,
      sunShadow,
      skyShadow,
      pedestalGeo,
      actuatorCollarGeo,
      sunGearGeo,
      planetGearGeo,
      ringGearGeo,
      leadScrewGeo,
      escapeWheelGeo,
      palletForkGeo,
      balanceWheelGeo,
      escapeBridgeGeo,
      gimbalYokeGeo,
      gimbalOuterGeo,
      gimbalInnerGeo,
      seedCrystalGeo,
      seedGirdleGeo,
      tier0,
      tier1,
      tier2,
      outerCylGeos,
      pistonGeos,
      pollenGeo,
      plumbGeo,
      jellyPhysics,
      danceSignal,
      danceDriverInput,
      uTime,
      uOpen,
      uCutaway,
      uWriteProgress,
      uMaterialize,
      uMorphToFlower,
      uIsMobile,
      uCharge,
      uResonanceWave,
      uResonanceProg,
      uStartlePulse,
      uFilmShift,
      uAbsorption,
      uVeinTint,
      uCoreWarm,
      uCoreCool,
      uPollenCool,
      uPollenWarm,
      pedestalMetalMat,
      dynamicMetalMat,
      collarMetalMat,
      quartzMat,
      seedMat,
      pollenMat,
      plumbMat,
      armorInsts: [armorInst0, armorInst1, armorInst2] as const,
      crystalInsts: [crystalInst0, crystalInst1, crystalInst2] as const,
      outerCylInsts,
      pistonInsts,
      tierRetractLens,
    };
  }, []);

  useEffect(() => {
    bundle.pollenMat.uniforms.uPixelRatio.value = pixelRatio;
  }, [bundle, pixelRatio]);

  // 严格资源生命周期清理（零 GPU 内存泄漏）
  useEffect(
    () => () => {
      bundle.atlasTex.dispose();
      bundle.crystalTex.dispose();
      bundle.envIBL.dispose();
      bundle.sunShadow.target.dispose();
      bundle.skyShadow.target.dispose();
      bundle.pedestalGeo.dispose();
      bundle.actuatorCollarGeo.dispose();
      bundle.sunGearGeo.dispose();
      bundle.planetGearGeo.dispose();
      bundle.ringGearGeo.dispose();
      bundle.leadScrewGeo.dispose();
      bundle.escapeWheelGeo.dispose();
      bundle.palletForkGeo.dispose();
      bundle.balanceWheelGeo.dispose();
      bundle.escapeBridgeGeo.dispose();
      bundle.gimbalYokeGeo.dispose();
      bundle.gimbalOuterGeo.dispose();
      bundle.gimbalInnerGeo.dispose();
      bundle.seedCrystalGeo.dispose();
      bundle.seedGirdleGeo.dispose();
      bundle.tier0.armorGeo.dispose();
      bundle.tier0.crystalGeo.dispose();
      bundle.tier1.armorGeo.dispose();
      bundle.tier1.crystalGeo.dispose();
      bundle.tier2.armorGeo.dispose();
      bundle.tier2.crystalGeo.dispose();
      bundle.outerCylGeos.forEach((g) => g.dispose());
      bundle.pistonGeos.forEach((g) => g.dispose());
      bundle.pollenGeo.dispose();
      bundle.plumbGeo.dispose();
      bundle.pedestalMetalMat.dispose();
      bundle.dynamicMetalMat.dispose();
      bundle.collarMetalMat.dispose();
      bundle.quartzMat.dispose();
      bundle.seedMat.dispose();
      bundle.pollenMat.dispose();
      bundle.plumbMat.dispose();
      bundle.armorInsts.forEach((im) => im.dispose());
      bundle.crystalInsts.forEach((im) => im.dispose());
      bundle.outerCylInsts.forEach((im) => im.dispose());
      bundle.pistonInsts.forEach((im) => im.dispose());
    },
    [bundle],
  );

  // 18 瓣独立动力学 + 机械传动 + 五态生命状态缓存
  const kin = useRef({
    shadowBaked: false,
    simTime: 0,
    escapementTime: 0,
    masterOpen: liveTelemetry.targetOpenness,
    /** 18 枚花瓣各自独立的开合进度 [tier 0..2][petal 0..5]（初始 0.86 与粒子花表采样 1:1 对齐） */
    petalOpen: [
      [0.99, 0.99, 0.99, 0.99, 0.99, 0.99],
      [0.84, 0.84, 0.84, 0.84, 0.84, 0.84],
      [0.80, 0.80, 0.80, 0.80, 0.80, 0.80],
    ],
    /** 18 枚花瓣各自独立的指尖拨动涟漪倾角偏移 (rad) */
    petalRipple: [
      [0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0],
    ],
    lastStrumPetal: -1,
    prevCollarY: COLLAR_TOP_Y - COLLAR_STROKE * 0.86,
    screwAngle: (-COLLAR_STROKE * 0.86 * Math.PI * 2) / LEAD_SCREW_LEAD,
    lastToothStep: Math.floor(Math.abs((-COLLAR_STROKE * 0.86 * Math.PI * 2) / LEAD_SCREW_LEAD) / (Math.PI / 9)),
    rootYaw: -0.25,
    gimbalPitch: 0,
    gimbalRoll: 0,
    seedSpin: 0,
    lastSnapSeq: 0,
    lastJellyResetSeq: 0,
    lastIntroKey: 'blossom' as IntroGlyphKey,
    fpsAccumSec: 0,
    fpsFrames: 0,
    frameSamples: [] as number[],
  });

  // 零 GC 矩阵与射线解算临时对象
  const matRotY = useMemo(() => new THREE.Matrix4(), []);
  const matTransHinge = useMemo(() => new THREE.Matrix4(), []);
  const matRotTilt = useMemo(() => new THREE.Matrix4(), []);
  const matPetal = useMemo(() => new THREE.Matrix4(), []);
  const matOuterCyl = useMemo(() => new THREE.Matrix4(), []);
  const matPiston = useMemo(() => new THREE.Matrix4(), []);
  const vecLug = useMemo(() => new THREE.Vector3(), []);
  const vecCollarAnchor = useMemo(() => new THREE.Vector3(), []);
  const vecStrutDir = useMemo(() => new THREE.Vector3(), []);
  const vecPistonEnd = useMemo(() => new THREE.Vector3(), []);
  const quatStrut = useMemo(() => new THREE.Quaternion(), []);
  const unitScale = useMemo(() => new THREE.Vector3(1, 1, 1), []);
  const upAxis = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const pointerNdcVec = useMemo(() => new THREE.Vector2(), []);
  const focusPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.78), []);
  const focusWorld = useMemo(() => new THREE.Vector3(), []);
  const focusLocal = useMemo(() => new THREE.Vector3(0, 50, 50), []);
  const targetAbsVec = useMemo(() => new THREE.Vector3(), []);
  const targetVeinVec = useMemo(() => new THREE.Vector3(), []);
  const targetWarmVec = useMemo(() => new THREE.Vector3(), []);
  const targetCoolVec = useMemo(() => new THREE.Vector3(), []);
  const targetPollenCoolVec = useMemo(() => new THREE.Vector3(), []);
  const targetPollenWarmVec = useMemo(() => new THREE.Vector3(), []);
  const tmpPosA = useMemo(() => new THREE.Vector3(), []);
  const tmpPosB = useMemo(() => new THREE.Vector3(), []);
  const tmpQuatA = useMemo(() => new THREE.Quaternion(), []);
  const tmpQuatB = useMemo(() => new THREE.Quaternion(), []);
  const tmpQuatTarget = useMemo(() => new THREE.Quaternion(), []);
  const tmpScale = useMemo(() => new THREE.Vector3(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const tmpCamLocal = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const k = kin.current;
    const store = useBlossomStore.getState();
    const reduced = store.reducedMotion;

    // 统一无级动力学时间缩放 (0.25x ~ 3.0x)，保持全机构物理因果一致
    liveTelemetry.curSpeedScale = reduced
      ? liveTelemetry.motionSpeedScale
      : damp(liveTelemetry.curSpeedScale, liveTelemetry.motionSpeedScale, 6.0, dt);
    const simDt = reduced ? 0 : dt * liveTelemetry.curSpeedScale;

    if (!reduced) {
      k.simTime += simDt;
    }

    // 首帧一次性烘焙 2048x2048 静态基座/齿轮座双正交自阴影贴图
    if (!k.shadowBaked) {
      k.shadowBaked = true;
      const gl = state.gl;
      const depthScene = new THREE.Scene();
      const depthMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
      depthScene.add(new THREE.Mesh(bundle.pedestalGeo, depthMat));

      const prevTarget = gl.getRenderTarget();
      try {
        for (const sh of [bundle.sunShadow, bundle.skyShadow]) {
          gl.setRenderTarget(sh.target);
          gl.clear();
          gl.render(depthScene, sh.camera);
        }
      } finally {
        gl.setRenderTarget(prevTarget);
        depthMat.dispose();
      }
    }

    const root = rootRef.current;
    if (!root) return;

    // 0) V3 三幕虚实凝结状态机：纯黑果冻手写 → 真实花表粒子塑形 → 自底向上晶体扫光凝结实体
    bundle.uIsMobile.value = state.size.width < 768 ? 1.0 : 0.0;
    if (k.lastIntroKey !== store.giftIntroKey) {
      k.lastIntroKey = store.giftIntroKey;
      const nextWord = buildIntroWordData(store.giftIntroKey, 4200, {
        centerY: store.giftIntroKey === 'parents_en' ? 0.08 : 0.14,
        scale: store.giftIntroKey === 'parents_en' ? 1.0 : 1.02,
        depthZ: 0.32,
      });
      const posAttr = bundle.pollenGeo.getAttribute('aTextPos') as THREE.BufferAttribute;
      const progAttr = bundle.pollenGeo.getAttribute('aStrokeProgress') as THREE.BufferAttribute;
      (posAttr.array as Float32Array).set(nextWord.positions);
      (progAttr.array as Float32Array).set(nextWord.strokeProgress);
      posAttr.needsUpdate = true;
      progAttr.needsUpdate = true;
      bundle.jellyPhysics.basePos.set(nextWord.positions);
      resetJellyPhysics(bundle.jellyPhysics);
      const jellyAttr = bundle.pollenGeo.getAttribute('aJellyOffset') as THREE.BufferAttribute;
      (jellyAttr.array as Float32Array).fill(0);
      jellyAttr.needsUpdate = true;
    }
    if (k.lastJellyResetSeq !== liveTelemetry.jellyResetSeq) {
      k.lastJellyResetSeq = liveTelemetry.jellyResetSeq;
      resetJellyPhysics(bundle.jellyPhysics);
      const attr = bundle.pollenGeo.getAttribute('aJellyOffset') as THREE.BufferAttribute;
      (attr.array as Float32Array).fill(0);
      attr.needsUpdate = true;
    }

    const intro = store.introPhase;
    if (intro === 'hello') {
      liveTelemetry.morphToFlower = 0;
      liveTelemetry.materialize = 0;
      // 真实时间驱动（dt 积分，与帧率无关）：Blossom 约 2.25 秒，双行 To mummy and daddy 约 2.90 秒
      const WRITE_DUR = getIntroWriteDuration(store.giftIntroKey);
      if (reduced) {
        liveTelemetry.writeElapsed = WRITE_DUR;
        liveTelemetry.writeProgress = 1;
      } else {
        liveTelemetry.writeElapsed = Math.min(WRITE_DUR, liveTelemetry.writeElapsed + dt);
        const rawT = clamp(liveTelemetry.writeElapsed / WRITE_DUR, 0, 1);
        const easeInOut = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
        liveTelemetry.writeProgress = rawT * 0.42 + easeInOut * 0.58;
      }
      if (liveTelemetry.writeProgress >= 0.84 && !store.introWriteReady) {
        store.setIntroWriteReady(true);
      }
      const dirty = stepJellyPhysics(bundle.jellyPhysics, dt, {
        active: liveTelemetry.helloPointerActive && !reduced && liveTelemetry.writeProgress > 0.08,
        x: liveTelemetry.helloFocus[0],
        y: liveTelemetry.helloFocus[1],
        vx: liveTelemetry.helloVel[0],
        vy: liveTelemetry.helloVel[1],
        radius: 0.88,
        strength: 1.0,
      });
      if (dirty) {
        const attr = bundle.pollenGeo.getAttribute('aJellyOffset') as THREE.BufferAttribute;
        (attr.array as Float32Array).set(bundle.jellyPhysics.offsets);
        attr.needsUpdate = true;
      }
    } else if (intro === 'morphing') {
      liveTelemetry.writeProgress = 1;
      liveTelemetry.introTimer += dt;
      // 剩余果冻弹性平滑回弹归零
      if (bundle.jellyPhysics.activeEnergy > 1e-6) {
        const dirty = stepJellyPhysics(bundle.jellyPhysics, dt, {
          active: false,
          x: 99,
          y: 99,
          vx: 0,
          vy: 0,
        });
        if (dirty) {
          const attr = bundle.pollenGeo.getAttribute('aJellyOffset') as THREE.BufferAttribute;
          (attr.array as Float32Array).set(bundle.jellyPhysics.offsets);
          attr.needsUpdate = true;
        }
      }
      const dur = 1.38;
      const t = clamp(liveTelemetry.introTimer / dur, 0, 1);
      liveTelemetry.morphToFlower = reduced ? 1 : t;
      liveTelemetry.materialize = 0;
      if (t >= 1) {
        liveTelemetry.morphToFlower = 1;
        liveTelemetry.introTimer = 0;
        soundEngine.playEscapementTick(0.85, true);
        store.setIntroPhase('solidifying', '晶体正在凝结…');
      }
    } else if (intro === 'solidifying') {
      liveTelemetry.introTimer += dt;
      liveTelemetry.morphToFlower = 1;
      const dur = 1.18;
      const t = clamp(liveTelemetry.introTimer / dur, 0, 1);
      const eased = t * t * (3 - 2 * t);
      liveTelemetry.materialize = reduced ? 1 : eased;
      if (t >= 1) {
        liveTelemetry.materialize = 1;
        liveTelemetry.introTimer = 0;
        store.setIntroPhase('done', '');
        if (store.activeGift?.autoDance && !reduced) {
          store.setDanceMode(true);
        }
      }
    } else {
      liveTelemetry.morphToFlower = 1;
      liveTelemetry.materialize = 1;
    }

    if (mechanicalGroupRef.current) {
      mechanicalGroupRef.current.visible = intro === 'solidifying' || intro === 'done';
    }
    bundle.uWriteProgress.value = intro === 'hello' ? liveTelemetry.writeProgress : 1.0;
    bundle.uMorphToFlower.value = liveTelemetry.morphToFlower;
    bundle.uMaterialize.value = liveTelemetry.materialize;

    // 0.5) 四乐章精密机械编舞（96 BPM 无声虚拟节拍时钟，关闭态完全零写入，退出平滑 0.6s 阻尼收束）
    const danceActive =
      store.danceMode && intro === 'done' && liveTelemetry.startleLockTimer <= 0 && !reduced;
    if (danceActive) {
      liveTelemetry.danceWeight = Math.min(1, liveTelemetry.danceWeight + dt / 0.45);
      liveTelemetry.danceTimeSec += simDt;
    } else if (liveTelemetry.danceWeight > 0) {
      liveTelemetry.danceWeight = Math.max(0, liveTelemetry.danceWeight - dt / DANCE_SMOOTH_EXIT_SEC);
    }

    const danceW = liveTelemetry.danceWeight;
    const danceBlend = danceW * danceW * (3 - 2 * danceW);
    if (danceBlend > 1e-4) {
      const isSafeMicroMode =
        store.disassembled || store.followPetalId !== null || liveTelemetry.blueprintTarget > 0.5;
      bundle.danceDriverInput.bpm = liveTelemetry.danceBpm;
      bundle.danceDriverInput.beatTimeSec = liveTelemetry.danceTimeSec;
      bundle.danceDriverInput.amplitudeScale = isSafeMicroMode ? DANCE_SAFE_MICRO_SCALE : 1.0;
      evaluateDanceChoreography(bundle.danceDriverInput, bundle.danceSignal);
      liveTelemetry.danceMovementIndex = bundle.danceSignal.movementIndex;
      if (danceActive && !isSafeMicroMode) {
        liveTelemetry.targetOpenness = clamp(bundle.danceSignal.masterOpenness, 0, 1);
        store.syncUiOpenness(liveTelemetry.targetOpenness);
      }
    }

    // 1) 含羞应激护核状态机（高速突刺 -> 急速闭锁 0.85s -> 警觉试探微启 1.6s -> 恢复跟随）
    if (liveTelemetry.startleCooldown > 0) {
      liveTelemetry.startleCooldown = Math.max(0, liveTelemetry.startleCooldown - dt);
    }

    let effectiveGoal = liveTelemetry.targetOpenness;
    let openDampSpeed = danceActive ? 3.8 : 2.6;
    let closeDampSpeed = danceActive ? 3.6 : 2.2;
    let startlePulseTarget = 0;

    if (liveTelemetry.startleLockTimer > 0) {
      liveTelemetry.startleLockTimer = Math.max(0, liveTelemetry.startleLockTimer - dt);
      effectiveGoal = 0.0;
      closeDampSpeed = 9.5; // 装甲应激急速合拢
      startlePulseTarget = 0.65 + 0.35 * Math.sin(performance.now() * 0.012);
      store.setLifecycle('startled');
    } else if (liveTelemetry.startlePeekTimer > 0) {
      liveTelemetry.startlePeekTimer = Math.max(0, liveTelemetry.startlePeekTimer - dt);
      // 先小心翼翼微启至 0.24 停顿观察安全，再平滑回归目标开合度
      const peekPhase = clamp(1 - liveTelemetry.startlePeekTimer / 1.6, 0, 1);
      effectiveGoal =
        peekPhase < 0.62
          ? 0.24
          : THREE.MathUtils.lerp(0.24, liveTelemetry.targetOpenness, (peekPhase - 0.62) / 0.38);
      openDampSpeed = 3.4;
      startlePulseTarget = 0.32 * (1 - peekPhase);
      store.setLifecycle('peeking');
    }

    // 2) 发条/圣核捏合蓄能与黄金叶脉谐振波推进（无新增 Draw Call，与第三乐章弹性重拍光效无缝融合）
    if (liveTelemetry.isChargingInput && liveTelemetry.startleLockTimer <= 0) {
      const prevCharge = liveTelemetry.chargeLevel;
      liveTelemetry.chargeLevel = clamp(prevCharge + dt * 0.88, 0, 1);
      // 上弦蓄能期间每增加 12% 触发一次精密上弦棘轮微响
      if (Math.floor(liveTelemetry.chargeLevel * 9) > Math.floor(prevCharge * 9)) {
        soundEngine.playEscapementTick(0.6 + 0.4 * liveTelemetry.chargeLevel, true);
      }
      store.setLifecycle('charging');
    }

    if (liveTelemetry.resonanceWave > 0.005) {
      if (liveTelemetry.resonanceProgress === 0) {
        soundEngine.playResonanceBurst(liveTelemetry.resonanceWave);
      }
      liveTelemetry.resonanceProgress = Math.min(1.35, liveTelemetry.resonanceProgress + dt * 1.15);
      liveTelemetry.resonanceWave = damp(liveTelemetry.resonanceWave, 0, 1.85, dt);
      if (liveTelemetry.resonanceWave <= 0.015) {
        liveTelemetry.resonanceWave = 0;
      }
    }

    const danceResWave = danceBlend > 1e-4 ? bundle.danceSignal.resonanceWave * danceBlend : 0;
    const effectiveResWave = Math.max(liveTelemetry.resonanceWave, danceResWave);
    const effectiveResProg =
      liveTelemetry.resonanceWave >= danceResWave
        ? liveTelemetry.resonanceProgress
        : bundle.danceSignal.resonanceProgress;

    bundle.uCharge.value = damp(bundle.uCharge.value, liveTelemetry.chargeLevel, 8.0, dt);
    bundle.uResonanceWave.value = effectiveResWave;
    bundle.uResonanceProg.value = effectiveResProg;
    bundle.uStartlePulse.value = damp(bundle.uStartlePulse.value, startlePulseTarget, 7.5, dt);

    // 3) 主开合度与 18 瓣独立螺旋微相位阻尼解算
    const kinDt = liveTelemetry.startleLockTimer > 0 ? dt : simDt;
    const snapNow = k.lastSnapSeq !== liveTelemetry.snapOpennessSeq;
    if (snapNow) {
      k.lastSnapSeq = liveTelemetry.snapOpennessSeq;
      k.masterOpen = effectiveGoal;
    } else {
      const masterLambda = effectiveGoal >= k.masterOpen ? openDampSpeed : closeDampSpeed;
      k.masterOpen = reduced ? effectiveGoal : damp(k.masterOpen, effectiveGoal, masterLambda, kinDt);
    }
    liveTelemetry.masterOpenness = k.masterOpen;

    // 4) 三大矿物光学主题与传动舱点阵透视连续阻尼过渡（零 Shader 重编译）
    const th = MINERAL_THEMES[store.theme];
    targetAbsVec.set(...th.absorption);
    targetVeinVec.set(...th.veinTint);
    targetWarmVec.set(...th.coreWarm);
    targetCoolVec.set(...th.coreCool);
    targetPollenCoolVec.set(...th.pollenCool);
    targetPollenWarmVec.set(...th.pollenWarm);

    const themeAlpha = reduced ? 1 : 1 - Math.exp(-dt * 4.5);
    bundle.uAbsorption.value.lerp(targetAbsVec, themeAlpha);
    bundle.uVeinTint.value.lerp(targetVeinVec, themeAlpha);
    bundle.uCoreWarm.value.lerp(targetWarmVec, themeAlpha);
    bundle.uCoreCool.value.lerp(targetCoolVec, themeAlpha);
    bundle.uPollenCool.value.lerp(targetPollenCoolVec, themeAlpha);
    bundle.uPollenWarm.value.lerp(targetPollenWarmVec, themeAlpha);
    bundle.uFilmShift.value = reduced ? th.filmShift : damp(bundle.uFilmShift.value, th.filmShift, 4.5, dt);
    bundle.uCutaway.value = reduced ? (store.cutaway ? 1 : 0) : damp(bundle.uCutaway.value, store.cutaway ? 1 : 0, 6.5, dt);

    // 5) 指尖 / 鼠标三维焦点解算（驱动 4,200 颗花粉旋涡与 18 瓣花琴单瓣微倾）
    const hand = liveTelemetry.hand;
    let activeFocus = false;
    let focusNdcX = 0;
    let focusNdcY = 0;
    if (hand.detected) {
      activeFocus = true;
      focusNdcX = hand.indexNdcX;
      focusNdcY = hand.indexNdcY;
    } else if (liveTelemetry.pointerActive) {
      activeFocus = true;
      focusNdcX = liveTelemetry.pointerNdcX;
      focusNdcY = liveTelemetry.pointerNdcY;
    }

    if (activeFocus && k.masterOpen > 0.20) {
      pointerNdcVec.set(focusNdcX, focusNdcY);
      raycaster.setFromCamera(pointerNdcVec, state.camera);
      const hit = raycaster.ray.intersectPlane(focusPlane, focusWorld);
      if (hit && focusWorld.length() < 9.0) {
        focusLocal.copy(focusWorld);
        root.worldToLocal(focusLocal);
      } else {
        focusLocal.set(0, 50, 50);
      }
    } else {
      focusLocal.set(0, 50, 50);
    }
    (bundle.pollenMat.uniforms.uFocusLocal.value as THREE.Vector3).lerp(
      focusLocal,
      reduced ? 1 : 1 - Math.exp(-dt * 12),
    );

    const focusHorizR = Math.hypot(focusLocal.x, focusLocal.z);
    const focusAz = Math.atan2(focusLocal.x, focusLocal.z); // 与花瓣方位角 sin(az), cos(az) 严格同系！
    const isStrummingCorolla =
      activeFocus && k.masterOpen > 0.35 && focusHorizR > 0.45 && focusHorizR < 3.65;

    if (
      liveTelemetry.startleLockTimer <= 0 &&
      liveTelemetry.startlePeekTimer <= 0 &&
      !liveTelemetry.isChargingInput &&
      liveTelemetry.resonanceWave <= 0.02
    ) {
      if (liveTelemetry.blueprintTarget > 0.5) store.setLifecycle('blueprint');
      else if (liveTelemetry.disassembledCount > 0) store.setLifecycle('disassembled');
      else if (danceActive) store.setLifecycle('dancing');
      else if (isStrummingCorolla) store.setLifecycle('strum');
      else if (hand.detected || liveTelemetry.pointerActive) store.setLifecycle('symbiotic');
      else store.setLifecycle('dormant');
    }

    // 6) 逐瓣更新 18 枚花瓣的螺旋相位阻尼 + 花琴微浪 + 谐振舒展波
    let tier0Sum = 0;
    let tier2Sum = 0;
    let strongestPetalIdx = -1;
    let strongestWave = 0;

    for (let tIdx = 0; tIdx < 3; tIdx++) {
      const baseGoal =
        tIdx === 0
          ? clamp(k.masterOpen * 1.16, 0, 1)
          : tIdx === 1
            ? clamp((k.masterOpen - 0.14) / 0.86, 0, 1)
            : clamp((k.masterOpen - 0.28) / 0.72, 0, 1);

      const spec = LOTUS_TIERS[tIdx];
      for (let i = 0; i < spec.count; i++) {
        // 顺时针虹膜光圈式微螺旋相位差：展开时逐瓣次第舒展，应激护核时由内向外急速锁死
        const irisShift = (i / spec.count) * 0.055;
        const petalGoal = clamp(
          baseGoal >= k.petalOpen[tIdx][i]
            ? (baseGoal - irisShift * (1 - baseGoal)) / Math.max(1 - irisShift * 0.2, 0.8)
            : baseGoal * (1 - irisShift * 0.35),
          0,
          1,
        );

        const tierSpeedOpen = tIdx === 0 ? 2.5 : tIdx === 1 ? 2.15 : 1.85;
        const tierSpeedClose =
          liveTelemetry.startleLockTimer > 0
            ? tIdx === 2
              ? 12.5
              : tIdx === 1
                ? 10.5
                : 8.8
            : tIdx === 2
              ? 2.6
              : tIdx === 1
                ? 2.1
                : 1.65;

        const lam = petalGoal >= k.petalOpen[tIdx][i] ? tierSpeedOpen : tierSpeedClose;
        k.petalOpen[tIdx][i] =
          snapNow || reduced ? baseGoal : damp(k.petalOpen[tIdx][i], petalGoal, lam, kinDt);

        if (tIdx === 0) tier0Sum += k.petalOpen[0][i];
        if (tIdx === 2) tier2Sum += k.petalOpen[2][i];

        // 计算指尖掠过花冠时的单瓣琴键微倾偏移
        const az = spec.azimuthOffset + (i / spec.count) * Math.PI * 2;
        let targetRipple = 0;
        if (isStrummingCorolla && !reduced) {
          let dAng = Math.atan2(Math.sin(az - focusAz), Math.cos(az - focusAz));
          dAng = Math.abs(dAng);
          const tierRadCenter = spec.hingeR + spec.length * 0.52 * Math.sin(0.35 + k.petalOpen[tIdx][i] * 0.8);
          const dRad = Math.abs(focusHorizR - tierRadCenter);
          const angWeight = Math.exp(-(dAng * dAng) / 0.14);
          const radWeight = Math.exp(-(dRad * dRad) / 0.95);
          targetRipple = 0.082 * angWeight * radWeight * k.petalOpen[tIdx][i];

          if (targetRipple > strongestWave) {
            strongestWave = targetRipple;
            strongestPetalIdx = tIdx * 6 + i;
          }
        }

        // 叠加捏合释放时的三层向外舒展谐振涟漪
        if (liveTelemetry.resonanceWave > 0.01 && !reduced) {
          const tierWaveCenter = 0.25 + (2 - tIdx) * 0.28;
          const pulse = Math.exp(-Math.pow((liveTelemetry.resonanceProgress - tierWaveCenter) / 0.22, 2));
          targetRipple += 0.052 * pulse * liveTelemetry.resonanceWave * k.petalOpen[tIdx][i];
        }

        k.petalRipple[tIdx][i] = reduced ? 0 : damp(k.petalRipple[tIdx][i], targetRipple, 10.5, dt);
      }
    }

    if (strongestWave > 0.036 && strongestPetalIdx !== k.lastStrumPetal) {
      k.lastStrumPetal = strongestPetalIdx;
      soundEngine.playPetalHarmonic(strongestPetalIdx, clamp(strongestWave / 0.082, 0.3, 1.0));
    } else if (strongestWave < 0.015) {
      k.lastStrumPetal = -1;
    }

    const avgTier0 = tier0Sum / 6;
    const avgTier2 = tier2Sum / 6;

    bundle.uTime.value = k.simTime;
    bundle.uOpen.value = avgTier0;

    // 7) 全总成工程爆炸图分层阻尼 + 中央滑动驱动环 + 行星齿轮组 + 螺旋丝杠严格因果相位联动
    liveTelemetry.blueprintBlend = reduced
      ? liveTelemetry.blueprintTarget
      : damp(liveTelemetry.blueprintBlend, liveTelemetry.blueprintTarget, 3.8, dt);
    if (liveTelemetry.blueprintTarget === 0 && liveTelemetry.blueprintBlend < 0.002) {
      liveTelemetry.blueprintBlend = 0;
    }
    const bp = liveTelemetry.blueprintBlend;
    const bpEase = bp * bp * (3 - 2 * bp);

    const collarY = COLLAR_TOP_Y - COLLAR_STROKE * avgTier0;
    const collarVisualY = collarY + 0.26 * bpEase;
    if (pedestalRef.current) {
      pedestalRef.current.position.y = -0.58 * bpEase;
    }
    if (collarMeshRef.current) {
      collarMeshRef.current.position.y = collarVisualY;
    }
    if (gimbalRootRef.current) {
      gimbalRootRef.current.position.y = GIMBAL_CENTER_Y + 0.68 * bpEase;
    }

    const dy = collarY - k.prevCollarY;
    k.prevCollarY = collarY;
    k.screwAngle += (dy * Math.PI * 2) / LEAD_SCREW_LEAD;

    const toothStep = Math.floor(Math.abs(k.screwAngle) / (Math.PI / 9));
    if (toothStep !== k.lastToothStep) {
      k.lastToothStep = toothStep;
      const speedNorm = clamp(Math.abs(dy / Math.max(dt, 1e-3)) / 0.65, 0.15, 1.0);
      soundEngine.playEscapementTick(speedNorm, toothStep % 6 === 0);
    }

    // 爆炸图分离仅用于工程透视展示，保持正确运动相位与 18T/12T/42T 传动比
    if (sunRef.current) {
      sunRef.current.rotation.y = -k.screwAngle * (GEAR_PLANET_Z / GEAR_SUN_Z);
      sunRef.current.position.y = GEAR_PLANE_Y + 0.08 * bpEase;
    }
    if (ringRef.current) {
      ringRef.current.rotation.y = RING_INITIAL_PHASE + k.screwAngle * (GEAR_PLANET_Z / GEAR_RING_Z);
      ringRef.current.position.y = GEAR_PLANE_Y - 0.34 * bpEase;
    }
    for (let i = 0; i < 3; i++) {
      const phi = PLANET_AZIMUTHS[i];
      const grp = planetGroupRefs.current[i];
      if (grp) {
        const rExplode = GEAR_ORBIT_R + 0.36 * bpEase;
        grp.position.set(Math.sin(phi) * rExplode, 0, Math.cos(phi) * rExplode);
      }
      const planet = planetRefs.current[i];
      if (planet) {
        planet.rotation.y = PLANET_INITIAL_PHASES[i] + k.screwAngle;
        planet.position.y = GEAR_PLANE_Y - 0.12 * bpEase;
      }
      const screw = screwRefs.current[i];
      if (screw) {
        screw.rotation.y = k.screwAngle;
        screw.position.y = LEAD_SCREW_BASE_Y + 0.34 * bpEase;
      }
      const escGrp = escapementGroupRefs.current[i];
      if (escGrp) {
        const az = ESCAPEMENT_AZIMUTHS[i];
        const escR = ESCAPEMENT_RAD + 0.62 * bpEase;
        escGrp.position.set(Math.sin(az) * escR, ESCAPEMENT_Y + 0.18 * bpEase, Math.cos(az) * escR);
      }
    }

    // 8) 3 组 15 齿瑞士钟表擒纵轮与游丝摆轮（独立机械心跳，按动力学倍率因果同步）
    if (!reduced) {
      const beatRate =
        2.5 *
        liveTelemetry.curSpeedScale *
        (1 + liveTelemetry.chargeLevel * 0.85 + liveTelemetry.resonanceWave * 0.5);
      k.escapementTime += dt * beatRate;
      for (let i = 0; i < 3; i++) {
        const phaseOffset = i * 0.333;
        const cycle = k.escapementTime + phaseOffset;
        const bal = balanceWheelRefs.current[i];
        const sinWave = Math.sin(cycle * Math.PI * 2);
        if (bal) {
          bal.rotation.z = 0.68 * sinWave;
        }
        const fork = palletForkRefs.current[i];
        if (fork) {
          // 瑞士杠杆擒纵叉随摆轮过零点快速双稳态扳动 (±10.5°)
          fork.rotation.z = 0.185 * Math.tanh(sinWave * 4.2);
        }
        const esc = escapeWheelRefs.current[i];
        if (esc) {
          const halfBeats = cycle * 2;
          const whole = Math.floor(halfBeats);
          const frac = halfBeats - whole;
          const stepEase = clamp((frac - 0.72) / 0.18, 0, 1);
          const smoothStep = stepEase * stepEase * (3 - 2 * stepEase);
          // 瑞士杠杆擒纵机构每半拍前进半个齿距 (π/15)，完整一次摆动前进 1 齿 (2π/15)
          esc.rotation.z = -((whole + smoothStep) * Math.PI) / 15;
        }
      }
    }

    // 8.5) 更新 18 枚拆解花瓣的空间轨道推进、四元数姿态插值与两两防穿模斥力
    const petals = liveTelemetry.petals;
    const detachDt = dt * clamp(liveTelemetry.curSpeedScale, 0.55, 2.2);
    const quatAlpha = reduced ? 1 : 1 - Math.exp(-dt * 5.2);
    for (let id = 0; id < 18; id++) {
      const p = petals[id];
      // 马克机甲式序列合体错峰倒计时：未到自身归位时序前保持悬浮待命
      if (!p.detached && p.reassembleDelaySec > 0) {
        p.reassembleDelaySec = Math.max(0, p.reassembleDelaySec - dt);
      }
      const canDock = p.detached || p.reassembleDelaySec <= 0;
      const targetBlend = p.detached ? 1 : 0;
      if (reduced) {
        p.detachBlend = targetBlend;
        if (!p.detached) p.reassembleDelaySec = 0;
      } else if (canDock) {
        const prevBlend = p.detachBlend;
        p.detachBlend = damp(p.detachBlend, targetBlend, p.detached ? 3.2 : 5.4, detachDt);
        if (!p.detached && prevBlend >= 0.16 && p.detachBlend < 0.16 && !p.latchPlayed) {
          p.latchPlayed = true;
          soundEngine.playSequentialLock(p.tier, p.slot);
          liveTelemetry.cameraImpulse = Math.min(1.0, liveTelemetry.cameraImpulse + 0.36);
        }
        if (!p.detached && p.detachBlend < 0.002) p.detachBlend = 0;
        if (p.detached && p.detachBlend > 0.998) p.detachBlend = 1;
      }

      if (p.detached) {
        if (p.flightMode === 'orbiting') {
          p.orbitAngle += p.orbitSpeed * simDt;
          const ox = Math.sin(p.orbitAngle) * p.orbitRadius;
          const oz = Math.cos(p.orbitAngle) * p.orbitRadius;
          p.targetPos[0] = ox;
          p.targetPos[1] = p.orbitHeight;
          p.targetPos[2] = oz;
          const tiltAngle = p.tier === 0 ? 0.72 : p.tier === 1 ? 0.56 : 0.42;
          tmpEuler.set(tiltAngle, p.orbitAngle, 0, 'YXZ');
          tmpQuatTarget.setFromEuler(tmpEuler);
          p.targetQuat[0] = tmpQuatTarget.x;
          p.targetQuat[1] = tmpQuatTarget.y;
          p.targetQuat[2] = tmpQuatTarget.z;
          p.targetQuat[3] = tmpQuatTarget.w;
        }

        if (reduced) {
          p.pos[0] = p.targetPos[0];
          p.pos[1] = p.targetPos[1];
          p.pos[2] = p.targetPos[2];
          p.quat[0] = p.targetQuat[0];
          p.quat[1] = p.targetQuat[1];
          p.quat[2] = p.targetQuat[2];
          p.quat[3] = p.targetQuat[3];
        } else {
          p.pos[0] = damp(p.pos[0], p.targetPos[0], 4.2, dt);
          p.pos[1] = damp(p.pos[1], p.targetPos[1], 4.2, dt);
          p.pos[2] = damp(p.pos[2], p.targetPos[2], 4.2, dt);
          tmpQuatB.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
          tmpQuatTarget.set(p.targetQuat[0], p.targetQuat[1], p.targetQuat[2], p.targetQuat[3]);
          tmpQuatB.slerp(tmpQuatTarget, quatAlpha);
          p.quat[0] = tmpQuatB.x;
          p.quat[1] = tmpQuatB.y;
          p.quat[2] = tmpQuatB.z;
          p.quat[3] = tmpQuatB.w;
        }
      }
    }

    // 两两柔和排斥，避免多枚悬浮或定向飞行花瓣在空间中互相穿模
    if (liveTelemetry.disassembledCount > 1) {
      const minD = PETAL_SAFE_BOUNDS.minPairDist;
      const minD2 = minD * minD;
      for (let a = 0; a < 18; a++) {
        const pa = petals[a];
        if (pa.detachBlend < 0.15) continue;
        for (let b = a + 1; b < 18; b++) {
          const pb = petals[b];
          if (pb.detachBlend < 0.15) continue;
          const dx = pa.pos[0] - pb.pos[0];
          const dy = pa.pos[1] - pb.pos[1];
          const dz = pa.pos[2] - pb.pos[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < minD2 && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = (minD - d) * 0.25;
            const inv = push / d;
            pa.pos[0] += dx * inv;
            pa.pos[1] = clamp(pa.pos[1] + dy * inv, PETAL_SAFE_BOUNDS.minY, PETAL_SAFE_BOUNDS.maxY);
            pa.pos[2] += dz * inv;
            pb.pos[0] -= dx * inv;
            pb.pos[1] = clamp(pb.pos[1] - dy * inv, PETAL_SAFE_BOUNDS.minY, PETAL_SAFE_BOUNDS.maxY);
            pb.pos[2] -= dz * inv;
          }
        }
      }
    }

    // 9) 实时解算 18 枚复合花瓣 + 18 组不缩放两段式液压推拉套筒矩阵 + 选中金脉微光
    const selTarget = store.selectedPetal;
    for (let tIdx = 0; tIdx < 3; tIdx++) {
      const spec = LOTUS_TIERS[tIdx];
      const armorInst = bundle.armorInsts[tIdx];
      const crystalInst = bundle.crystalInsts[tIdx];
      const outerInst = bundle.outerCylInsts[tIdx];
      const pistonInst = bundle.pistonInsts[tIdx];
      const retractLen = bundle.tierRetractLens[tIdx];
      let colorDirty = false;

      for (let i = 0; i < spec.count; i++) {
        const id = tIdx * 6 + i;
        const p = petals[id];
        const openFrac = k.petalOpen[tIdx][i];
        const az = spec.azimuthOffset + (i / spec.count) * Math.PI * 2;
        const quietMicroWave = reduced
          ? 0
          : Math.sin(k.simTime * 0.85 + i * 1.0472 + tIdx * 0.7) * 0.008 * openFrac * (1 - danceBlend);
        const danceTiltOffset = danceBlend > 1e-4 ? bundle.danceSignal.petalTiltOffsets[id] * danceBlend : 0;
        const rawTilt =
          spec.closedAngle +
          (spec.openAngle - spec.closedAngle) * openFrac +
          quietMicroWave +
          danceTiltOffset +
          k.petalRipple[tIdx][i];
        const tilt = clamp(rawTilt, spec.closedAngle, spec.openAngle + 0.105);

        matRotY.makeRotationY(az);
        matTransHinge.makeTranslation(0, spec.hingeY, spec.hingeR);
        matRotTilt.makeRotationX(tilt);
        matPetal.copy(matRotY).multiply(matTransHinge).multiply(matRotTilt);

        // 先按原铰链附着矩阵计算液压推拉耳片坐标（确保拆解后液压杆平滑回缩锁定于萼座耳片内，零脱缸穿模）
        vecLug.set(spec.lugLocal[0], spec.lugLocal[1], spec.lugLocal[2]).applyMatrix4(matPetal);
        vecCollarAnchor.set(
          Math.sin(az) * spec.collarR,
          collarVisualY + COLLAR_ANCHOR_OFFSET,
          Math.cos(az) * spec.collarR,
        );

        vecStrutDir.subVectors(vecLug, vecCollarAnchor);
        const fullLen = Math.max(vecStrutDir.length(), 1e-4);
        vecStrutDir.divideScalar(fullLen);
        quatStrut.setFromUnitVectors(upAxis, vecStrutDir);

        const blend = p.detachBlend;
        const smoothBlend = blend * blend * (3 - 2 * blend);
        const effLen = smoothBlend > 0.001 ? THREE.MathUtils.lerp(fullLen, retractLen, smoothBlend) : fullLen;
        vecPistonEnd.copy(vecCollarAnchor).addScaledVector(vecStrutDir, effLen);

        matOuterCyl.compose(vecCollarAnchor, quatStrut, unitScale);
        matPiston.compose(vecPistonEnd, quatStrut, unitScale);
        outerInst.setMatrixAt(i, matOuterCyl);
        pistonInst.setMatrixAt(i, matPiston);

        // 若花瓣处于拆解/悬浮/归位过渡态，执行位置插值与四元数 SLERP 合成
        if (smoothBlend > 0.001) {
          matPetal.decompose(tmpPosA, tmpQuatA, tmpScale);
          const floatY = reduced ? 0 : Math.sin(k.simTime * 0.92 + id * 0.75) * 0.045 * smoothBlend;
          tmpPosB.set(p.pos[0], p.pos[1] + floatY, p.pos[2]);
          tmpQuatB.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
          tmpPosA.lerp(tmpPosB, smoothBlend);
          tmpQuatA.slerp(tmpQuatB, smoothBlend);
          matPetal.compose(tmpPosA, tmpQuatA, unitScale);
        }

        armorInst.setMatrixAt(i, matPetal);
        crystalInst.setMatrixAt(i, matPetal);

        // 单瓣点名选中 / 指哪拆哪光标悬停时通过内部激光蚀刻金脉微光反馈（零新增 Draw Call）
        const isSelected = selTarget === id || (selTarget === 'all' && p.detached);
        const isHovered = store.hoveredPetal === id;
        const wantGlow = isSelected ? 1.0 : isHovered ? 0.58 : 0.0;
        const prevGlow = p.selectGlow;
        p.selectGlow = reduced ? wantGlow : damp(p.selectGlow, wantGlow, 7.5, dt);
        if (Math.abs(p.selectGlow - prevGlow) > 0.001 || (wantGlow > 0 && p.selectGlow > 0.01)) {
          tmpColor.setRGB(p.selectGlow, 0, 0);
          crystalInst.setColorAt(i, tmpColor);
          colorDirty = true;
        }
      }

      armorInst.instanceMatrix.needsUpdate = true;
      crystalInst.instanceMatrix.needsUpdate = true;
      outerInst.instanceMatrix.needsUpdate = true;
      pistonInst.instanceMatrix.needsUpdate = true;
      if (colorDirty && crystalInst.instanceColor) {
        crystalInst.instanceColor.needsUpdate = true;
      }
    }

    // 10) 三轴 Cardan 万向节圣核“灵犀凝视”追随（优先凝视选中飞行的单瓣，兼顾物理轴承净空限幅 ±0.46 rad）
    let wantPitch = reduced ? 0 : 0.24 * avgTier2 * Math.sin(k.simTime * 0.31) * (1 - danceBlend);
    let wantRoll = reduced ? 0 : 0.28 * avgTier2 * Math.sin(k.simTime * 0.23 + 1.0) * (1 - danceBlend);
    if (danceBlend > 1e-4) {
      wantPitch += bundle.danceSignal.gimbalPitch * danceBlend;
      wantRoll += bundle.danceSignal.gimbalRoll * danceBlend;
    }

    const trackedPetal =
      typeof selTarget === 'number' && petals[selTarget]?.detachBlend > 0.08 ? petals[selTarget] : null;
    if (trackedPetal) {
      const gx = trackedPetal.pos[0];
      const gy = trackedPetal.pos[1] - GIMBAL_CENTER_Y;
      const gz = trackedPetal.pos[2];
      const gLen = Math.max(Math.hypot(gx, gy, gz), 0.25);
      wantPitch = clamp(-gy / gLen * 0.55, -0.46, 0.46);
      wantRoll = clamp(-gx / gLen * 0.52, -0.46, 0.46);
    } else if (avgTier2 > 0.08) {
      if (hand.detected) {
        wantPitch = clamp(hand.palmPitch * 0.85, -0.46, 0.46) * avgTier2;
        wantRoll = clamp(hand.palmRoll * 0.85, -0.46, 0.46) * avgTier2;
      } else if (liveTelemetry.pointerActive && !danceActive) {
        wantPitch = clamp(-liveTelemetry.pointerNdcY * 0.40, -0.45, 0.45) * avgTier2;
        wantRoll = clamp(liveTelemetry.pointerNdcX * 0.44, -0.45, 0.45) * avgTier2;
      }
    }

    wantPitch = clamp(wantPitch, -0.46, 0.46);
    wantRoll = clamp(wantRoll, -0.46, 0.46);
    k.gimbalPitch = damp(k.gimbalPitch, wantPitch, 4.8, dt);
    k.gimbalRoll = damp(k.gimbalRoll, wantRoll, 4.8, dt);
    if (!reduced) {
      const danceSeedBoost = danceBlend > 1e-4 ? bundle.danceSignal.seedSpinBoost * danceBlend : 0;
      k.seedSpin +=
        simDt * (0.32 + danceSeedBoost + liveTelemetry.chargeLevel * 1.65 + effectiveResWave * 1.1);
    }

    if (outerGimbalRef.current) outerGimbalRef.current.rotation.x = k.gimbalPitch;
    if (innerGimbalRef.current) innerGimbalRef.current.rotation.z = k.gimbalRoll;
    if (seedGroupRef.current) seedGroupRef.current.rotation.y = k.seedSpin;

    // 11) 圣柜整体深空微自旋 + 四乐章底座仪式旋转 + 声控持续自旋 + 挥手角动量惯性拨转
    liveTelemetry.spinImpulseVel = damp(liveTelemetry.spinImpulseVel, 0, 1.85, dt);
    liveTelemetry.curVoiceSpinVel = reduced
      ? liveTelemetry.voiceSpinTargetVel
      : damp(liveTelemetry.curVoiceSpinVel, liveTelemetry.voiceSpinTargetVel, 3.8, dt);
    const baseSpin = reduced || intro !== 'done' ? 0 : 0.032 * (1 - danceBlend);
    const danceYawContrib = danceBlend > 1e-4 ? bundle.danceSignal.baseYawRate * danceBlend : 0;
    const voiceSpinContrib = liveTelemetry.curVoiceSpinVel * liveTelemetry.curSpeedScale;
    k.rootYaw +=
      ((baseSpin + danceYawContrib) * liveTelemetry.curSpeedScale + voiceSpinContrib + liveTelemetry.spinImpulseVel) *
      dt;
    root.rotation.y = k.rootYaw;
    bundle.pollenMat.uniforms.uInvRootYaw.value = -k.rootYaw;
    root.position.y = reduced || intro !== 'done' ? 0 : Math.sin(k.simTime * 0.65) * (0.045 + 0.025 * danceBlend);

    // 计算当前最正对镜头的可见花瓣（供语音“把这片拆下来”在无悬停/选中时确定性默认选择）
    tmpCamLocal.copy(state.camera.position);
    root.worldToLocal(tmpCamLocal);
    const camHorizLen = Math.hypot(tmpCamLocal.x, tmpCamLocal.z);
    if (camHorizLen > 1e-4) {
      const cx = tmpCamLocal.x / camHorizLen;
      const cz = tmpCamLocal.z / camHorizLen;
      let bestId = 0;
      let bestDot = -Infinity;
      for (let slot = 0; slot < 6; slot++) {
        const az = LOTUS_TIERS[0].azimuthOffset + (slot / 6) * Math.PI * 2;
        const dot = Math.sin(az) * cx + Math.cos(az) * cz;
        if (dot > bestDot) {
          bestDot = dot;
          bestId = slot;
        }
      }
      liveTelemetry.frontPetalId = bestId;
    }

    // 12) 性能指标与渲染器遥测采样（每 0.65s 更新一次 UI FPS，零高频重渲染）
    const frameMs = rawDelta * 1000;
    k.frameSamples.push(frameMs);
    if (k.frameSamples.length > 120) k.frameSamples.shift();
    k.fpsAccumSec += rawDelta;
    k.fpsFrames++;
    if (k.fpsAccumSec >= 0.65) {
      const fps = Math.round(k.fpsFrames / k.fpsAccumSec);
      const sorted = [...k.frameSamples].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 16.7;
      // 统计真实三维场景 Draw Calls 与几何三角形总数（避免被 EffectComposer 全屏后处理重置覆盖）
      let sceneDraws = 0;
      let sceneTris = 0;
      state.scene.traverseVisible((obj) => {
        const anyObj = obj as THREE.Mesh & THREE.InstancedMesh & THREE.Points;
        const geo = anyObj.geometry as THREE.BufferGeometry | undefined;
        if (!geo) return;
        if ((anyObj as THREE.InstancedMesh).isInstancedMesh) {
          const cnt = (anyObj as THREE.InstancedMesh).count || 1;
          const triPer = geo.index ? geo.index.count / 3 : (geo.getAttribute('position')?.count || 0) / 3;
          sceneDraws += 1;
          sceneTris += Math.round(triPer * cnt);
        } else if ((anyObj as THREE.Mesh).isMesh) {
          const triPer = geo.index ? geo.index.count / 3 : (geo.getAttribute('position')?.count || 0) / 3;
          sceneDraws += 1;
          sceneTris += Math.round(triPer);
        } else if ((anyObj as THREE.Points).isPoints) {
          sceneDraws += 1;
        }
      });

      liveTelemetry.fps = fps;
      liveTelemetry.p95FrameMs = Number(p95.toFixed(2));
      liveTelemetry.drawCalls = sceneDraws;
      liveTelemetry.triangles = sceneTris;
      liveTelemetry.geometries = state.gl.info.memory.geometries;
      liveTelemetry.textures = state.gl.info.memory.textures;
      store.setFpsDisplay(fps);
      k.fpsAccumSec = 0;
      k.fpsFrames = 0;
    }
  });

  return (
    <group ref={rootRef} rotation={[0.08, -0.25, 0.04]}>
      <group ref={mechanicalGroupRef} visible={false}>
      {/* A. 航天流线镂空萼壳、12 段径向开槽铰链甲板、18 双耳铰链座与倒置钛金尖碑 */}
      <mesh ref={pedestalRef} geometry={bundle.pedestalGeo} material={bundle.pedestalMetalMat} />

      {/* 底部正交十字引力铅垂微光基准针 */}
      <mesh geometry={bundle.plumbGeo} material={bundle.plumbMat} />
      <mesh geometry={bundle.plumbGeo} material={bundle.plumbMat} rotation={[0, Math.PI * 0.5, 0]} />

      {/* B. 行星齿轮组 (18T 太阳轮 / 3×12T 行星轮 / 42T 内齿圈) + 3 根同轴螺旋丝杠 */}
      <mesh
        ref={sunRef}
        geometry={bundle.sunGearGeo}
        material={bundle.dynamicMetalMat}
        position={[0, GEAR_PLANE_Y, 0]}
      />
      <mesh
        ref={ringRef}
        geometry={bundle.ringGearGeo}
        material={bundle.dynamicMetalMat}
        position={[0, GEAR_PLANE_Y, 0]}
      />
      {PLANET_AZIMUTHS.map((phi, i) => {
        const px = Math.sin(phi) * GEAR_ORBIT_R;
        const pz = Math.cos(phi) * GEAR_ORBIT_R;
        return (
          <group
            key={`pl-${i}`}
            ref={(el) => {
              planetGroupRefs.current[i] = el;
            }}
            position={[px, 0, pz]}
          >
            <mesh
              ref={(el) => {
                planetRefs.current[i] = el;
              }}
              geometry={bundle.planetGearGeo}
              material={bundle.dynamicMetalMat}
              position={[0, GEAR_PLANE_Y, 0]}
            />
            <mesh
              ref={(el) => {
                screwRefs.current[i] = el;
              }}
              geometry={bundle.leadScrewGeo}
              material={bundle.dynamicMetalMat}
              position={[0, LEAD_SCREW_BASE_Y, 0]}
            />
          </group>
        );
      })}

      {/* H. 3 组 15 齿瑞士钟表擒纵轮与配重游丝摆轮（正对 75°/195°/315° 观察狭缝） */}
      {ESCAPEMENT_AZIMUTHS.map((az, i) => {
        const ex = Math.sin(az) * ESCAPEMENT_RAD;
        const ez = Math.cos(az) * ESCAPEMENT_RAD;
        return (
          <group
            key={`esc-${i}`}
            ref={(el) => {
              escapementGroupRefs.current[i] = el;
            }}
            position={[ex, ESCAPEMENT_Y, ez]}
            rotation={[0, az, 0]}
          >
            <mesh geometry={bundle.escapeBridgeGeo} material={bundle.dynamicMetalMat} />
            <mesh
              ref={(el) => {
                escapeWheelRefs.current[i] = el;
              }}
              geometry={bundle.escapeWheelGeo}
              material={bundle.dynamicMetalMat}
              position={[0, 0.068, 0]}
            />
            <mesh
              ref={(el) => {
                palletForkRefs.current[i] = el;
              }}
              geometry={bundle.palletForkGeo}
              material={bundle.dynamicMetalMat}
              position={[0, 0.0, 0.002]}
            />
            <mesh
              ref={(el) => {
                balanceWheelRefs.current[i] = el;
              }}
              geometry={bundle.balanceWheelGeo}
              material={bundle.dynamicMetalMat}
              position={[0, -0.088, 0.010]}
            />
          </group>
        );
      })}

      {/* B2. 中央轴向滑动驱动套环 + 18 组两段式不缩放液压推拉套筒 */}
      <mesh
        ref={collarMeshRef}
        geometry={bundle.actuatorCollarGeo}
        material={bundle.collarMetalMat}
        position={[0, COLLAR_TOP_Y - COLLAR_STROKE * 0.14, 0]}
      />
      {bundle.outerCylInsts.map((inst, i) => (
        <primitive key={`oc-${i}`} object={inst} />
      ))}
      {bundle.pistonInsts.map((inst, i) => (
        <primitive key={`pi-${i}`} object={inst} />
      ))}

      {/* C/D/E. 外、中、内三层共 18 枚一体成型曲面复合花瓣（支持 3D 点击选中 + 悬停「指哪拆哪」） */}
      {[0, 1, 2].map((tierIdx) => {
        const handlePetalClick = (e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 6 || typeof e.instanceId !== 'number') return;
          e.stopPropagation();
          const petalId = tierIdx * 6 + e.instanceId;
          useBlossomStore.getState().selectPetal(petalId);
        };
        const handlePetalOver = (e: ThreeEvent<PointerEvent>) => {
          if (typeof e.instanceId !== 'number') return;
          e.stopPropagation();
          useBlossomStore.getState().setHoveredPetal(tierIdx * 6 + e.instanceId);
        };
        const handlePetalOut = () => {
          useBlossomStore.getState().setHoveredPetal(null);
        };
        return (
          <group key={`petal-tier-${tierIdx}`}>
            <primitive
              object={bundle.armorInsts[tierIdx]}
              onClick={handlePetalClick}
              onPointerOver={handlePetalOver}
              onPointerOut={handlePetalOut}
            />
            <primitive
              object={bundle.crystalInsts[tierIdx]}
              onClick={handlePetalClick}
              onPointerOver={handlePetalOver}
              onPointerOut={handlePetalOut}
            />
          </group>
        );
      })}

      {/* F. 固定支架承托三轴 Cardan 万向节与 14 切面体全息双锥圣核 */}
      <group ref={gimbalRootRef} position={[0, GIMBAL_CENTER_Y, 0]}>
        <mesh geometry={bundle.gimbalYokeGeo} material={bundle.dynamicMetalMat} />
        <group ref={outerGimbalRef}>
          <mesh geometry={bundle.gimbalOuterGeo} material={bundle.dynamicMetalMat} />
          <group ref={innerGimbalRef}>
            <mesh geometry={bundle.gimbalInnerGeo} material={bundle.dynamicMetalMat} />
            <group ref={seedGroupRef} scale={GIMBAL_SEED_SCALE}>
              <mesh geometry={bundle.seedGirdleGeo} material={bundle.dynamicMetalMat} />
              <mesh geometry={bundle.seedCrystalGeo} material={bundle.seedMat} renderOrder={1} />
            </group>
          </group>
        </group>
      </group>
      </group>

      {/* G. 4,200 颗 V3 虚实凝结粒子（Hello → 粒子莲花 → 外围轻盈星尘） */}
      <points geometry={bundle.pollenGeo} material={bundle.pollenMat} frustumCulled={false} renderOrder={5} />
    </group>
  );
}
