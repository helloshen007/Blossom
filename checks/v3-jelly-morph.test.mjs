import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function loadTsModuleWithMocks(relPath, mocks = {}) {
  const fullPath = path.resolve(relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled);
  fn(mod.exports, (id) => {
    if (id in mocks) return mocks[id];
    throw new Error(`Unexpected require "${id}" from ${relPath}`);
  }, mod);
  return mod.exports;
}

const helloMod = loadTsModuleWithMocks('src/utils/helloParticles.ts');
const proceduralMod = loadTsModuleWithMocks('src/utils/procedural.ts', { three: THREE });
const builderMod = loadTsModuleWithMocks('src/utils/lotusReliquaryBuilder.ts', {
  three: THREE,
  'three/examples/jsm/utils/BufferGeometryUtils.js': BufferGeometryUtils,
  './procedural': proceduralMod,
  './helloParticles': helloMod,
});

const {
  buildBlossomWordData,
  buildHelloTextPositions,
  createJellyPhysics,
  stepJellyPhysics,
  resetJellyPhysics,
} = helloMod;
const { sampleMechanicalFlowerSurface } = builderMod;

test('V3 Cursive Blossom: 4,200 particles 100% on strokes (zero halo outliers), valid cumulative arc-length [0..1] & viewport-safe bounds', () => {
  const { positions, strokeProgress } = buildBlossomWordData(4200);
  assert.equal(positions.length, 4200 * 3);
  assert.equal(strokeProgress.length, 4200);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minP = Infinity;
  let maxP = -Infinity;

  for (let i = 0; i < 4200; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const p = strokeProgress[i];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(p));
    assert.ok(p >= 0 && p <= 1, `strokeProgress out of [0,1] at ${i}: ${p}`);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;

    // 确认无外围散点离群：全部粒子严格位于 Blossom 紧凑字形包络内（Round 2 舒展间距包络 |x| < 2.95）
    assert.ok(Math.abs(x) < 2.95, `Outlier halo particle X=${x.toFixed(2)}`);
    assert.ok(y > -0.55 && y < 1.20, `Outlier halo particle Y=${y.toFixed(2)}`);
  }

  // 验证完整 7 字母 Blossom 横向与纵向合理比例（桌面/手机竖屏均安全不裁切）
  assert.ok(minX < -2.0 && maxX > 2.0, `Unexpected Blossom X span [${minX.toFixed(2)}, ${maxX.toFixed(2)}]`);
  assert.ok(minY < -0.2 && maxY > 0.75, `Unexpected Blossom Y span [${minY.toFixed(2)}, ${maxY.toFixed(2)}]`);
  // 书写进度完整覆盖 [0, 1] 起笔到收笔
  assert.ok(minP < 0.01 && maxP > 0.99, `strokeProgress span incomplete: [${minP}, ${maxP}]`);

  // 确认书写进度按真实笔画顺序非递减
  let inversions = 0;
  for (let i = 1; i < 4200; i++) {
    if (strokeProgress[i] + 1e-4 < strokeProgress[i - 1]) inversions++;
  }
  assert.equal(inversions, 0, `Found ${inversions} strokeProgress order inversions`);
});

test('V3 Jelly Physics: real underdamped spring-damper produces >= 2 overshoot oscillations and stays stable at 20fps', () => {
  const basePos = buildHelloTextPositions(4200);
  const jelly = createJellyPhysics(basePos);

  let probeIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 4200; i++) {
    const d = Math.hypot(basePos[i * 3] - 0.0, basePos[i * 3 + 1] - 0.14);
    if (d < bestDist) {
      bestDist = d;
      probeIdx = i;
    }
  }

  for (let f = 0; f < 6; f++) {
    stepJellyPhysics(jelly, 1 / 60, {
      active: true,
      x: basePos[probeIdx * 3] + (f - 2) * 0.08,
      y: basePos[probeIdx * 3 + 1],
      vx: 3.6,
      vy: 0.4,
      radius: 0.88,
      strength: 1.0,
    });
  }

  const peakAfterSwipe = Math.hypot(
    jelly.offsets[probeIdx * 3],
    jelly.offsets[probeIdx * 3 + 1],
  );
  assert.ok(peakAfterSwipe > 0.05, `Expected clear displacement after swipe, got ${peakAfterSwipe.toFixed(4)}`);

  let zeroCrossings = 0;
  let prevSign = Math.sign(jelly.offsets[probeIdx * 3]);
  for (let f = 0; f < 120; f++) {
    stepJellyPhysics(jelly, 1 / 60, { active: false, x: 0, y: 0, vx: 0, vy: 0 });
    const ox = jelly.offsets[probeIdx * 3];
    const sign = Math.abs(ox) > 1e-4 ? Math.sign(ox) : 0;
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign) {
      zeroCrossings++;
      prevSign = sign;
    } else if (prevSign === 0 && sign !== 0) {
      prevSign = sign;
    }
  }
  assert.ok(
    zeroCrossings >= 2,
    `Expected >= 2 overshoot zero-crossings for jelly bounce, got ${zeroCrossings}`,
  );

  // 20fps 低帧率数值稳定测试
  for (let f = 0; f < 40; f++) {
    stepJellyPhysics(jelly, 0.05, {
      active: f < 5,
      x: 0.2 * f,
      y: 0.14,
      vx: 4.5,
      vy: -1.2,
    });
  }
  for (let i = 0; i < jelly.offsets.length; i++) {
    assert.ok(Number.isFinite(jelly.offsets[i]), 'Offset diverged to NaN/Inf at 20fps');
    assert.ok(Math.abs(jelly.offsets[i]) < 5.0, `Offset blew up at 20fps: ${jelly.offsets[i]}`);
  }

  resetJellyPhysics(jelly);
  assert.equal(jelly.activeEnergy, 0);
  assert.equal(jelly.offsets[probeIdx * 3], 0);
});

test('V3 Surface Morph: 4,200 coordinates sampled from real mechanical flower geometry (petals + gimbal + pedestal)', () => {
  const flowerPos = sampleMechanicalFlowerSurface(4200, 0.86);
  assert.equal(flowerPos.length, 4200 * 3);

  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0;
  let petalRegionCount = 0;
  let pedestalRegionCount = 0;
  let coreRegionCount = 0;

  for (let i = 0; i < 4200; i++) {
    const x = flowerPos[i * 3];
    const y = flowerPos[i * 3 + 1];
    const z = flowerPos[i * 3 + 2];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    const r = Math.hypot(x, z);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (r > maxR) maxR = r;

    if (y < -0.5) pedestalRegionCount++;
    else if (r < 0.65 && y > 0.35 && y < 1.25) coreRegionCount++;
    else petalRegionCount++;
  }

  assert.ok(minY < -1.1, `Expected pedestal sampling below y=-1.1, got minY=${minY.toFixed(2)}`);
  assert.ok(maxY > 1.0, `Expected petal tips above y=1.0, got maxY=${maxY.toFixed(2)}`);
  assert.ok(maxR > 1.6, `Expected open lotus radius > 1.6, got maxR=${maxR.toFixed(2)}`);
  assert.ok(petalRegionCount > 2800, `Expected majority of samples on 18 petals, got ${petalRegionCount}`);
  assert.ok(pedestalRegionCount > 200, `Expected pedestal samples, got ${pedestalRegionCount}`);
  assert.ok(coreRegionCount > 150, `Expected gimbal/core samples, got ${coreRegionCount}`);
});
