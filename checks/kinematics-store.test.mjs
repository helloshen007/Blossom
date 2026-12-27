import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as THREE from 'three';
import { create } from 'zustand';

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

const voiceCmdMod = loadTsModuleWithMocks('src/voice/voiceCommands.ts');
const soundMock = {
  soundEngine: {
    setEnabled() {},
    playPetalHarmonic() {},
    playPneumaticUnlock() {},
    playReassembleLatch() {},
    playEscapementTick() {},
    playBreathBloom() {},
    playSequentialLock() {},
    playStartleLatch() {},
    playResonanceBurst() {},
    playPetalFlightGlide() {},
  },
};

const storeMod = loadTsModuleWithMocks('src/store/useBlossomStore.ts', {
  three: THREE,
  zustand: { create },
  '../utils/soundEngine': soundMock,
  '../voice/voiceCommands': voiceCmdMod,
});

const { useBlossomStore, liveTelemetry } = storeMod;
const { parseVoiceCommand } = voiceCmdMod;

test('V3 Stage A: 3-act intro lifecycle (hello -> morphing -> solidifying -> done -> replay zero residue)', () => {
  const s = useBlossomStore.getState();
  const seqBefore = liveTelemetry.jellyResetSeq;
  s.replayIntro();
  assert.equal(useBlossomStore.getState().introPhase, 'hello');
  assert.equal(liveTelemetry.morphToFlower, 0);
  assert.equal(liveTelemetry.materialize, 0);
  assert.ok(liveTelemetry.jellyResetSeq > seqBefore);

  // Act 2: Awaken triggers morphing
  s.awakenMechanicalFlower();
  assert.equal(useBlossomStore.getState().introPhase, 'morphing');
  assert.equal(liveTelemetry.targetOpenness, 0.86);

  // Repeated trigger during morphing is safely ignored (idempotent)
  s.awakenMechanicalFlower();
  assert.equal(useBlossomStore.getState().introPhase, 'morphing');

  // Skip jumps cleanly to done with full materialization
  s.skipIntro();
  assert.equal(useBlossomStore.getState().introPhase, 'done');
  assert.equal(liveTelemetry.morphToFlower, 1);
  assert.equal(liveTelemetry.materialize, 1);

  // Replay resets blueprint, detached petals, and intro phase cleanly
  s.setExplodedBlueprint();
  s.replayIntro();
  const afterReplay = useBlossomStore.getState();
  assert.equal(afterReplay.introPhase, 'hello');
  assert.equal(afterReplay.disassembled, false);
  assert.equal(afterReplay.assemblyLayout, 'attached');
  assert.equal(liveTelemetry.blueprintTarget, 0);
  assert.equal(liveTelemetry.disassembledCount, 0);
});

test('V3 Stage B: Engineering Blueprint + planetary gear math + Mark-style 85ms sequential assembly order', () => {
  const GEAR_MODULE = 0.024;
  const GEAR_SUN_Z = 18;
  const GEAR_PLANET_Z = 12;
  const GEAR_RING_Z = 42;
  assert.equal(GEAR_SUN_Z + 2 * GEAR_PLANET_Z, GEAR_RING_Z);
  const rSunPlanet = ((GEAR_SUN_Z + GEAR_PLANET_Z) * GEAR_MODULE) / 2;
  const rRingPlanet = ((GEAR_RING_Z - GEAR_PLANET_Z) * GEAR_MODULE) / 2;
  assert.ok(Math.abs(rSunPlanet - rRingPlanet) < 1e-9);
  assert.ok(Math.abs(rSunPlanet - 0.36) < 1e-9);

  const s = useBlossomStore.getState();
  s.skipIntro();
  s.setExplodedBlueprint();
  assert.equal(useBlossomStore.getState().assemblyLayout, 'blueprint');
  assert.equal(useBlossomStore.getState().cutaway, true);
  assert.equal(liveTelemetry.blueprintTarget, 1);
  assert.equal(liveTelemetry.disassembledCount, 18);

  s.reassemblePetals('all', 'sequential');
  assert.equal(liveTelemetry.blueprintTarget, 0);
  assert.equal(useBlossomStore.getState().assemblyLayout, 'attached');
  assert.equal(liveTelemetry.disassembledCount, 0);

  const innerDelay0 = liveTelemetry.petals[12].reassembleDelaySec;
  const innerDelay5 = liveTelemetry.petals[17].reassembleDelaySec;
  const midDelay0 = liveTelemetry.petals[6].reassembleDelaySec;
  const outerDelay0 = liveTelemetry.petals[0].reassembleDelaySec;
  const outerDelay5 = liveTelemetry.petals[5].reassembleDelaySec;

  assert.ok(innerDelay0 < innerDelay5 && innerDelay5 < midDelay0 && midDelay0 < outerDelay0 && outerDelay0 < outerDelay5);
  assert.ok(Math.abs((innerDelay5 - innerDelay0) - 5 * 0.085) < 1e-6);
  assert.ok(Math.abs((midDelay0 - innerDelay5) - 0.085) < 1e-6);
  assert.ok(Math.abs((outerDelay0 - midDelay0) - 6 * 0.085) < 1e-6);
});

test('V3 Stage C: Smart deictic fallback to frontPetalId + explicit hover precision + Undo stack', () => {
  const s = useBlossomStore.getState();
  s.replayIntro();
  s.skipIntro();
  s.selectPetal(null);
  s.setHoveredPetal(null);

  // V3 规则：未选中且未悬停时，自动选择最正对镜头的可见花瓣（liveTelemetry.frontPetalId）
  liveTelemetry.frontPetalId = 4;
  const deicticFront = parseVoiceCommand('把这片拆下来');
  s.executeAtomicActions(deicticFront.actions, deicticFront.label, '把这片拆下来', deicticFront.parseMs);
  assert.equal(liveTelemetry.petals[4].detached, true);
  assert.equal(liveTelemetry.petals[0].detached, false);

  // 撤销恢复
  const undoFront = parseVoiceCommand('撤销');
  s.executeAtomicActions(undoFront.actions, undoFront.label, '撤销', undoFront.parseMs);
  assert.equal(liveTelemetry.petals[4].detached, false);

  // 悬停 8 号花瓣 (id=7) 优先级高于 frontPetalId
  s.setHoveredPetal(7);
  const inspectCmd = parseVoiceCommand('把这片拉过来看背面');
  s.executeAtomicActions(inspectCmd.actions, inspectCmd.label, '把这片拉过来看背面', inspectCmd.parseMs);
  assert.equal(liveTelemetry.petals[7].detached, true);
  assert.equal(liveTelemetry.petals[7].flipped, true);
  assert.equal(useBlossomStore.getState().followPetalId, 7);

  // 撤销精确回退
  s.executeAtomicActions(undoFront.actions, undoFront.label, '撤销', undoFront.parseMs);
  assert.equal(liveTelemetry.petals[7].detached, false);
  assert.equal(useBlossomStore.getState().followPetalId, null);
});
