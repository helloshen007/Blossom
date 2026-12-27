import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('行星齿轮组 (18T/12T/42T) 节圆几何、装配条件与齿-谷相位精确啮合', async () => {
  const b = await loadModule('src/utils/lotusReliquaryBuilder.ts');
  const rSun = (b.GEAR_SUN_Z * b.GEAR_MODULE) / 2;
  const rPlanet = (b.GEAR_PLANET_Z * b.GEAR_MODULE) / 2;
  const rRing = (b.GEAR_RING_Z * b.GEAR_MODULE) / 2;

  assert.ok(Math.abs(rSun + rPlanet - b.GEAR_ORBIT_R) < 1e-9, 'rSun + rPlanet must equal GEAR_ORBIT_R');
  assert.ok(Math.abs(rRing - rPlanet - b.GEAR_ORBIT_R) < 1e-9, 'rRing - rPlanet must equal GEAR_ORBIT_R');
  assert.equal((b.GEAR_SUN_Z + b.GEAR_RING_Z) % 3, 0, '3-planet equal spacing assembly condition');

  const ringInit = Math.PI / b.GEAR_RING_Z;
  const planetInits = b.PLANET_AZIMUTHS.map(
    (phi) => ((b.GEAR_SUN_Z + b.GEAR_PLANET_Z) / b.GEAR_PLANET_Z) * (phi - Math.PI / 2) + Math.PI / b.GEAR_PLANET_Z,
  );

  // 在任意丝杠转角下验证 3 颗行星轮与太阳轮/内齿圈均严格齿顶对齿谷（相位和/差为 0.5000）
  for (const screwAngle of [0, 0.73, -1.91, 4.25, 11.4]) {
    const sunRot = -screwAngle * (b.GEAR_PLANET_Z / b.GEAR_SUN_Z);
    const ringRot = ringInit + screwAngle * (b.GEAR_PLANET_Z / b.GEAR_RING_Z);
    for (let i = 0; i < 3; i++) {
      const phi = b.PLANET_AZIMUTHS[i];
      const planetRot = planetInits[i] + screwAngle;
      // 齿轮经 rotateX(-π/2) 映射后，世界接触点 (sin phi, cos phi) 对应局部极角 (phi - π/2)
      const contactAng = phi - Math.PI / 2;
      const sunPhase = ((((contactAng - sunRot) / ((Math.PI * 2) / b.GEAR_SUN_Z)) % 1) + 1) % 1;
      const pSunPhase = ((((contactAng + Math.PI - planetRot) / ((Math.PI * 2) / b.GEAR_PLANET_Z)) % 1) + 1) % 1;
      const sumMod = (sunPhase + pSunPhase) % 1;
      assert.ok(Math.abs(sumMod - 0.5) < 1e-6, `Sun-Planet ${i} phase mismatch: ${sumMod}`);

      const pRingPhase = ((((contactAng - planetRot) / ((Math.PI * 2) / b.GEAR_PLANET_Z)) % 1) + 1) % 1;
      const ringPhase = ((((contactAng - ringRot) / ((Math.PI * 2) / b.GEAR_RING_Z)) % 1) + 1) % 1;
      const diffMod = (((pRingPhase - ringPhase) % 1) + 1) % 1;
      assert.ok(Math.abs(diffMod - 0.5) < 1e-6, `Planet-Ring ${i} phase mismatch: ${diffMod}`);
    }
  }
});

test('P1 修复验证：三丝杠滚珠螺母在满行程内与上下轴承均具正净空零干涉', async () => {
  const b = await loadModule('src/utils/lotusReliquaryBuilder.ts');
  const collarTopY = -0.66;
  const collarStroke = 0.44;
  const collarBotY = collarTopY - collarStroke; // -1.10
  const nutHalfH = 0.13 / 2; // 0.065

  const screwBot = b.LEAD_SCREW_BASE_Y; // -1.20
  const screwTop = b.LEAD_SCREW_BASE_Y + b.LEAD_SCREW_LENGTH; // -0.55
  const lowerBearingTop = screwBot + 0.015 + 0.013; // -1.172
  const upperBearingBot = screwTop - 0.015 - 0.013; // -0.578
  const deckUndersideY = -0.52;

  const botClearance = collarBotY - nutHalfH - lowerBearingTop;
  const topClearance = upperBearingBot - (collarTopY + nutHalfH);
  const deckClearance = deckUndersideY - screwTop;

  assert.ok(botClearance > 0.005, `Lower bearing clearance must be positive, got ${botClearance}`);
  assert.ok(topClearance > 0.010, `Upper bearing clearance must be positive, got ${topClearance}`);
  assert.ok(deckClearance > 0.020, `Deck underside clearance must be positive, got ${deckClearance}`);
});

test('P1 修复验证：15 齿瑞士杠杆擒纵轮每半拍推进半齿 (π/15)，每完整摆动前进 1 齿', () => {
  const src = fs.readFileSync(path.join(rootDir, 'src/scene/LotusReliquary.tsx'), 'utf8');
  assert.ok(
    src.includes('esc.rotation.z = -((whole + smoothStep) * Math.PI) / 15;'),
    'Escapement wheel must advance by Math.PI / 15 per half-beat (1 tooth per full oscillation)',
  );
});

test('18 组两段式液压推拉套筒在全开合 + 四乐章编舞 ±0.042 rad 包络下零脱缸零触底', async () => {
  const b = await loadModule('src/utils/lotusReliquaryBuilder.ts');
  const d = await loadModule('src/utils/danceChoreography.ts');

  const collarTopY = -0.66;
  const collarStroke = 0.44;
  const collarAnchorOffset = 0.045;

  for (let tIdx = 0; tIdx < 3; tIdx++) {
    const spec = b.LOTUS_TIERS[tIdx];
    const [lx, ly, lz] = spec.lugLocal;

    const strutLenAt = (tilt, collarY) => {
      const yLug = spec.hingeY + ly * Math.cos(tilt) - lz * Math.sin(tilt);
      const zLug = spec.hingeR + ly * Math.sin(tilt) + lz * Math.cos(tilt);
      const yAnc = collarY + collarAnchorOffset;
      const zAnc = spec.collarR;
      return Math.hypot(lx, yLug - yAnc, zLug - zAnc);
    };

    // 标称全行程计算出的缸筒/活塞长度（与 buildHydraulicCylinderGeos 严格同式）
    let lMinNom = Infinity;
    let lMaxNom = 0;
    for (let s = 0; s <= 100; s++) {
      const f = s / 100;
      const tilt = spec.closedAngle + (spec.openAngle - spec.closedAngle) * f;
      const collarY = collarTopY - collarStroke * f;
      const len = strutLenAt(tilt, collarY);
      lMinNom = Math.min(lMinNom, len);
      lMaxNom = Math.max(lMaxNom, len);
    }
    const pistonLen = Math.max(0.28, lMinNom * 0.90);
    const cylLen = Math.max(0.26, lMaxNom - pistonLen + 0.085);

    // 在完整开合 + 四乐章最大液压偏置 (±0.042 rad) 极端组合下验证重合度与缸底净空
    let worstOverlap = Infinity;
    let worstBottomClearance = Infinity;
    for (let s = 0; s <= 40; s++) {
      const f = s / 40;
      const collarY = collarTopY - collarStroke * f;
      const baseTilt = spec.closedAngle + (spec.openAngle - spec.closedAngle) * f;
      for (const offset of [-d.DANCE_MAX_HYDRAULIC_OFFSET_RAD, 0, d.DANCE_MAX_HYDRAULIC_OFFSET_RAD]) {
        const tilt = Math.max(spec.closedAngle, Math.min(spec.openAngle + 0.105, baseTilt + offset));
        const len = strutLenAt(tilt, collarY);
        const overlap = cylLen + pistonLen - len;
        const botClear = len - pistonLen;
        worstOverlap = Math.min(worstOverlap, overlap);
        worstBottomClearance = Math.min(worstBottomClearance, botClear);
      }
    }

    assert.ok(worstOverlap > 0.070, `Tier ${tIdx} hydraulic overlap too small under dance: ${worstOverlap}`);
    assert.ok(worstBottomClearance > 0.065, `Tier ${tIdx} hydraulic bottom clearance too small: ${worstBottomClearance}`);
  }
});

test('三轴 Cardan 万向节净空与 85ms 内→中→外序列合体顺序验证', async () => {
  const b = await loadModule('src/utils/lotusReliquaryBuilder.ts');
  const storeMod = await loadModule('src/store/useBlossomStore.ts');

  const outerInnerClear = b.GIMBAL_OUTER_R - 0.015 - (b.GIMBAL_INNER_R + 0.015);
  const innerSeedClear = b.GIMBAL_INNER_R - 0.015 - 0.68 * b.GIMBAL_SEED_SCALE;
  assert.ok(outerInnerClear > 0.035, `Gimbal outer-inner clearance: ${outerInnerClear}`);
  assert.ok(innerSeedClear > 0.015, `Gimbal inner-seed clearance: ${innerSeedClear}`);

  const { useBlossomStore, liveTelemetry } = storeMod;
  const st = useBlossomStore.getState();
  st.setExplodedBlueprint();
  st.reassemblePetals('all', 'sequential');

  // 内层(12..17) 延迟 < 中层(6..11) 延迟 < 外层(0..5) 延迟，且相邻步进严格 85ms
  const inner0 = liveTelemetry.petals[12].reassembleDelaySec;
  const inner5 = liveTelemetry.petals[17].reassembleDelaySec;
  const mid0 = liveTelemetry.petals[6].reassembleDelaySec;
  const outer0 = liveTelemetry.petals[0].reassembleDelaySec;
  assert.ok(Math.abs(inner5 - inner0 - 5 * 0.085) < 1e-6);
  assert.ok(Math.abs(mid0 - inner5 - 0.085) < 1e-6);
  assert.ok(Math.abs(outer0 - (mid0 + 6 * 0.085)) < 1e-6);
});
