import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function loadModule(entryRelPath) {
  const result = await build({
    entryPoints: [path.join(rootDir, entryRelPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  return import(dataUrl);
}

test('四乐章时间结构严格为 96 BPM / 52 拍 / 13 小节 (3+3+3+4) / 32.5 秒循环', async () => {
  const mod = await loadModule('src/utils/danceChoreography.ts');
  assert.equal(mod.DANCE_DEFAULT_BPM, 96);
  assert.equal(mod.DANCE_TOTAL_BARS, 13);
  assert.equal(mod.DANCE_TOTAL_BEATS, 52);
  assert.equal(mod.DANCE_CYCLE_SECONDS, 32.5);
  assert.deepEqual([...mod.DANCE_MOVEMENT_BARS], [3, 3, 3, 4]);

  const sig = mod.createDanceFrameSignal();
  assert.equal(sig.petalTiltOffsets.length, 18);

  const probeTimes = [
    { t: 1.0, expectedId: 'tidal', expectedIdx: 0 },
    { t: 7.49, expectedId: 'tidal', expectedIdx: 0 },
    { t: 7.51, expectedId: 'spiral', expectedIdx: 1 },
    { t: 14.99, expectedId: 'spiral', expectedIdx: 1 },
    { t: 15.01, expectedId: 'pulse', expectedIdx: 2 },
    { t: 22.49, expectedId: 'pulse', expectedIdx: 2 },
    { t: 22.51, expectedId: 'celestial', expectedIdx: 3 },
    { t: 32.49, expectedId: 'celestial', expectedIdx: 3 },
    { t: 32.51, expectedId: 'tidal', expectedIdx: 0 },
  ];

  for (const p of probeTimes) {
    mod.evaluateDanceChoreography({ bpm: 96, beatTimeSec: p.t, amplitudeScale: 1, audioFeatures: null }, sig);
    assert.equal(sig.movementId, p.expectedId, `t=${p.t}s should be ${p.expectedId}`);
    assert.equal(sig.movementIndex, p.expectedIdx);
  }
});

test('四乐章艺术差异性与机械边界约束：螺旋行波、弹性重拍光脉与星轨万向节', async () => {
  const mod = await loadModule('src/utils/danceChoreography.ts');
  const sig = mod.createDanceFrameSignal();

  let maxHydraulicAbs = 0;
  let maxGimbalAbs = 0;
  let tidalOpenMin = 1;
  let tidalOpenMax = 0;
  let spiralMaxSlotSpread = 0;
  let pulseMaxResonance = 0;
  let pulseMaxCore = 0;
  let pulseMinOpen = 1;
  let pulseMaxOpen = 0;
  let celestialMaxGimbal = 0;
  let celestialMaxPetalShimmer = 0;

  const dt = 0.02;
  for (let t = 0; t <= mod.DANCE_CYCLE_SECONDS; t += dt) {
    mod.evaluateDanceChoreography({ bpm: 96, beatTimeSec: t, amplitudeScale: 1, audioFeatures: null }, sig);

    for (let i = 0; i < 18; i++) {
      maxHydraulicAbs = Math.max(maxHydraulicAbs, Math.abs(sig.petalTiltOffsets[i]));
    }
    maxGimbalAbs = Math.max(maxGimbalAbs, Math.abs(sig.gimbalPitch), Math.abs(sig.gimbalRoll));

    if (sig.movementId === 'tidal') {
      tidalOpenMin = Math.min(tidalOpenMin, sig.masterOpenness);
      tidalOpenMax = Math.max(tidalOpenMax, sig.masterOpenness);
    } else if (sig.movementId === 'spiral') {
      // 同层 6 瓣之间必须存在明显方位角行波差（禁止死板同步）
      let lo = Infinity;
      let hi = -Infinity;
      for (let slot = 0; slot < 6; slot++) {
        lo = Math.min(lo, sig.petalTiltOffsets[slot]);
        hi = Math.max(hi, sig.petalTiltOffsets[slot]);
      }
      spiralMaxSlotSpread = Math.max(spiralMaxSlotSpread, hi - lo);
    } else if (sig.movementId === 'pulse') {
      pulseMaxResonance = Math.max(pulseMaxResonance, sig.resonanceWave);
      pulseMaxCore = Math.max(pulseMaxCore, sig.corePulse);
      pulseMinOpen = Math.min(pulseMinOpen, sig.masterOpenness);
      pulseMaxOpen = Math.max(pulseMaxOpen, sig.masterOpenness);
    } else if (sig.movementId === 'celestial') {
      celestialMaxGimbal = Math.max(celestialMaxGimbal, Math.abs(sig.gimbalPitch), Math.abs(sig.gimbalRoll));
      for (let i = 0; i < 18; i++) {
        celestialMaxPetalShimmer = Math.max(celestialMaxPetalShimmer, Math.abs(sig.petalTiltOffsets[i]));
      }
    }
  }

  // 严格机械自由度红线
  assert.ok(maxHydraulicAbs <= mod.DANCE_MAX_HYDRAULIC_OFFSET_RAD + 1e-6, `hydraulic offset ${maxHydraulicAbs} exceeds 0.042 rad`);
  assert.ok(maxGimbalAbs <= mod.DANCE_MAX_GIMBAL_RAD + 1e-6, `gimbal angle ${maxGimbalAbs} exceeds 0.36 rad`);

  // 四乐章鲜明差异性验证
  assert.ok(tidalOpenMax - tidalOpenMin >= 0.35, `Tidal Swell range too small: ${tidalOpenMin}..${tidalOpenMax}`);
  assert.ok(spiralMaxSlotSpread >= 0.055, `Spiral Ripple azimuthal spread too small: ${spiralMaxSlotSpread}`);
  assert.ok(pulseMaxResonance >= 0.70, `Kinetic Pulse gold-vein resonance wave too weak: ${pulseMaxResonance}`);
  assert.ok(pulseMaxCore >= 0.75, `Kinetic Pulse core pulse too weak: ${pulseMaxCore}`);
  assert.ok(pulseMaxOpen - pulseMinOpen >= 0.32, `Kinetic Pulse gather-to-strike contrast too small: ${pulseMinOpen}..${pulseMaxOpen}`);
  assert.ok(celestialMaxGimbal >= 0.25, `Celestial Poise gimbal sway too weak: ${celestialMaxGimbal}`);
  assert.ok(celestialMaxPetalShimmer <= 0.015, `Celestial Poise shimmer should stay restrained: ${celestialMaxPetalShimmer}`);
});

test('四乐章接缝与 32.5s → 0.0s 首尾循环严格 C1 连续无跳变', async () => {
  const mod = await loadModule('src/utils/danceChoreography.ts');
  const sigA = mod.createDanceFrameSignal();
  const sigB = mod.createDanceFrameSignal();

  const seams = [0, 7.5, 15.0, 22.5, 32.5];
  const eps = 0.002;
  for (const s of seams) {
    const tBefore = s === 0 ? mod.DANCE_CYCLE_SECONDS - eps : s - eps;
    const tAfter = s === mod.DANCE_CYCLE_SECONDS ? eps : s + eps;
    mod.evaluateDanceChoreography({ bpm: 96, beatTimeSec: tBefore, amplitudeScale: 1, audioFeatures: null }, sigA);
    mod.evaluateDanceChoreography({ bpm: 96, beatTimeSec: tAfter, amplitudeScale: 1, audioFeatures: null }, sigB);

    assert.ok(Math.abs(sigA.masterOpenness - sigB.masterOpenness) < 0.002, `openness jump at seam ${s}s`);
    assert.ok(Math.abs(sigA.baseYawRate - sigB.baseYawRate) < 0.002, `yaw jump at seam ${s}s`);
    assert.ok(Math.abs(sigA.gimbalPitch - sigB.gimbalPitch) < 0.002, `pitch jump at seam ${s}s`);
    assert.ok(Math.abs(sigA.gimbalRoll - sigB.gimbalRoll) < 0.002, `roll jump at seam ${s}s`);
    for (let i = 0; i < 18; i++) {
      assert.ok(Math.abs(sigA.petalTiltOffsets[i] - sigB.petalTiltOffsets[i]) < 0.002, `petal ${i} jump at seam ${s}s`);
    }
  }
});

test('拆解/特写安全微律动倍率 (<=25%) 与控制权仲裁验证', async () => {
  const danceMod = await loadModule('src/utils/danceChoreography.ts');
  const storeMod = await loadModule('src/store/useBlossomStore.ts');

  // 1. 25% 安全微律动包络验证
  const sigMicro = danceMod.createDanceFrameSignal();
  let maxMicroTilt = 0;
  for (let t = 0; t < danceMod.DANCE_CYCLE_SECONDS; t += 0.1) {
    danceMod.evaluateDanceChoreography(
      { bpm: 96, beatTimeSec: t, amplitudeScale: danceMod.DANCE_SAFE_MICRO_SCALE, audioFeatures: null },
      sigMicro,
    );
    for (let i = 0; i < 18; i++) {
      maxMicroTilt = Math.max(maxMicroTilt, Math.abs(sigMicro.petalTiltOffsets[i]));
    }
  }
  assert.ok(maxMicroTilt <= danceMod.DANCE_MAX_HYDRAULIC_OFFSET_RAD * 0.25 + 1e-6);

  // 2. 状态管理与控制权仲裁验证
  const { useBlossomStore, liveTelemetry } = storeMod;
  const st = useBlossomStore.getState();

  // 默认安静稳态，律动关闭
  assert.equal(st.danceMode, false);
  assert.equal(st.autoBloom, false);

  // 开启律动不破坏手势待命模式（mode === 'gesture' 保持）
  st.setMode('gesture');
  st.setDanceMode(true);
  assert.equal(useBlossomStore.getState().danceMode, true);
  assert.equal(useBlossomStore.getState().mode, 'gesture');

  // 手动滑块显式设定开度自动退出律动
  st.setOpennessUnified(0.55, { manual: true });
  assert.equal(useBlossomStore.getState().danceMode, false);
  assert.equal(useBlossomStore.getState().uiOpenness, 0.55);

  // 拆解与工程爆炸图自动退出律动
  st.setDanceMode(true);
  st.setExplodedBlueprint();
  assert.equal(useBlossomStore.getState().danceMode, false);
  assert.equal(useBlossomStore.getState().disassembled, true);

  // 急停最高优先级：立刻归零 danceWeight 与自旋
  st.setDanceMode(true);
  liveTelemetry.danceWeight = 0.9;
  st.setVoiceSpin(1.2);
  st.emergencyStop();
  assert.equal(useBlossomStore.getState().danceMode, false);
  assert.equal(liveTelemetry.danceWeight, 0);
  assert.equal(liveTelemetry.voiceSpinTargetVel, 0);
  assert.equal(useBlossomStore.getState().voiceSpinVel, 0);

  // 重置恢复
  st.reassemblePetals('all', 'sync');
});
