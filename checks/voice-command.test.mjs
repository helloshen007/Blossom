import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function loadTsModule(relPath) {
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
    throw new Error(`Unexpected require in pure test module: ${id}`);
  }, mod);
  return mod.exports;
}

const {
  parseVoiceCommand,
  parseVoiceCandidates,
  correctAsrHomophones,
  createVoiceCommandDeduper,
  extractPetalTarget,
} = loadTsModule('src/voice/voiceCommands.ts');

test('V3 NLU: parses all 6 orthogonal atomic domains + synonyms, degree adverbs & Chinese numerals', () => {
  // Aperture
  const openHalf = parseVoiceCommand('花瓣开到七成');
  assert.deepEqual(openHalf?.actions, [{ domain: 'aperture', op: 'set', value: 0.7 }]);

  const openMore = parseVoiceCommand('再开大一点');
  assert.equal(openMore?.actions[0].domain, 'aperture');
  assert.equal(openMore?.actions[0].op, 'delta');
  assert.ok(openMore?.actions[0].delta > 0);

  // Kinetics
  const spinRight = parseVoiceCommand('顺时针慢转');
  assert.deepEqual(spinRight?.actions, [{ domain: 'kinetics', op: 'spin', vel: -0.45 }]);

  const speed2x = parseVoiceCommand('两倍速');
  assert.deepEqual(speed2x?.actions, [{ domain: 'kinetics', op: 'speed_set', scale: 2 }]);

  // Assembly: Engineering Blueprint + Mark Sequential Reassembly
  const bp = parseVoiceCommand('打开工程爆炸图');
  assert.deepEqual(bp?.actions, [{ domain: 'assembly', op: 'blueprint' }]);

  const seq = parseVoiceCommand('像马克机甲一样序列合体');
  assert.deepEqual(seq?.actions, [{ domain: 'assembly', op: 'reassemble', target: 'all', style: 'sequential' }]);

  // Petal: Chinese numeral + inspect flip
  const fly12 = parseVoiceCommand('第十二号花瓣向上飞高一点');
  assert.equal(fly12?.actions[0].domain, 'petal');
  assert.equal(fly12?.actions[0].op, 'fly');
  assert.equal(fly12?.actions[0].target, 11);
  assert.equal(fly12?.actions[0].direction, 'up');

  // Optics (direct + colloquial next theme)
  assert.deepEqual(parseVoiceCommand('换成琥珀金')?.actions, [{ domain: 'optics', op: 'theme', theme: 'amber' }]);
  assert.deepEqual(parseVoiceCommand('换个颜色')?.actions, [{ domain: 'optics', op: 'theme_next' }]);

  // Camera: Macro Focus + Follow Cam
  assert.deepEqual(parseVoiceCommand('看齿轮')?.actions, [{ domain: 'camera', op: 'preset', preset: 'gears' }]);
  assert.deepEqual(parseVoiceCommand('看擒纵')?.actions, [{ domain: 'camera', op: 'preset', preset: 'escapement' }]);
  assert.deepEqual(parseVoiceCommand('看丝杠')?.actions, [{ domain: 'camera', op: 'preset', preset: 'screws' }]);
  assert.deepEqual(parseVoiceCommand('看液压杆')?.actions, [{ domain: 'camera', op: 'preset', preset: 'hydraulics' }]);
  assert.deepEqual(parseVoiceCommand('俯视')?.actions, [{ domain: 'camera', op: 'preset', preset: 'top' }]);
  assert.deepEqual(parseVoiceCommand('仰视')?.actions, [{ domain: 'camera', op: 'preset', preset: 'low' }]);

  // System: Undo & Replay Intro
  assert.deepEqual(parseVoiceCommand('撤销上一步')?.actions, [{ domain: 'system', op: 'undo' }]);
  assert.deepEqual(parseVoiceCommand('重新开场')?.actions, [{ domain: 'system', op: 'replay_intro' }]);
});

test('V3 NLU: context-aware ASR homophone correction & multi-candidate scoring (1 to 5 alternatives)', () => {
  // Context-aware homophone corrections
  assert.match(correctAsrHomophones('看情宗'), /擒纵/);
  assert.match(correctAsrHomophones('看禽纵'), /擒纵/);
  assert.match(correctAsrHomophones('看丝港'), /丝杠/);
  assert.match(correctAsrHomophones('换成护薄金'), /琥珀金/);
  assert.match(correctAsrHomophones('打开工程暴炸图'), /工程爆炸图/);

  // Must NOT blindly corrupt unrelated normal Chinese words
  assert.equal(correctAsrHomophones('今天天气不错'), '今天天气不错');

  // 5-candidate joint scoring picks best valid mechanical command even if candidate #1 is garbled
  const picked5 = parseVoiceCandidates([
    { text: '看看青葱', confidence: 0.88 },
    { text: '看青松', confidence: 0.75 },
    { text: '看擒纵', confidence: 0.62 },
    { text: '看琴童', confidence: 0.4 },
    { text: '看清总', confidence: 0.3 },
  ]);
  assert.ok(picked5);
  assert.deepEqual(picked5.actions, [{ domain: 'camera', op: 'preset', preset: 'escapement' }]);

  // Gracefully handles fewer than 5 candidates (e.g., 1 or 2 returned by browser)
  const picked2 = parseVoiceCandidates([
    { text: '嗯', confidence: 0.9 },
    { text: '拆开看看里面', confidence: 0.55 },
  ]);
  assert.ok(picked2);
  assert.equal(picked2.actions[0].domain, 'assembly');

  const picked1 = parseVoiceCandidates([{ text: '花开大点', confidence: 0.7 }]);
  assert.ok(picked1);
  assert.equal(picked1.actions[0].domain, 'aperture');
});

test('V3 NLU: negated stop exclusion & interim safety', () => {
  // Negated stop phrases must NOT trigger emergency freeze
  const neg1 = parseVoiceCommand('别停');
  assert.ok(!neg1 || !neg1.actions.some((a) => a.domain === 'kinetics' && a.op === 'freeze'));

  const neg2 = parseVoiceCommand('不要停下来');
  assert.ok(!neg2 || !neg2.actions.some((a) => a.domain === 'kinetics' && a.op === 'freeze'));

  // Positive stop overrides conflicting motion
  const conflict = parseVoiceCommand('向左转然后急停');
  assert.ok(conflict);
  assert.equal(conflict.isUrgent, true);
  assert.deepEqual(conflict.actions, [{ domain: 'kinetics', op: 'freeze' }]);

  const deduper = createVoiceCommandDeduper(450);
  const nonUrgent = parseVoiceCommand('打开工程爆炸图');
  assert.equal(nonUrgent?.isUrgent, false);
  // 非急停指令在 interim 阶段必须被拦截
  assert.equal(deduper.shouldAccept(nonUrgent, 1000, 1, false), false);
  assert.equal(deduper.shouldAccept(nonUrgent, 1080, 1, true), true);
  assert.equal(deduper.shouldAccept(nonUrgent, 1120, 1, true), false);

  // 急停口令允许在 interim 抢先触发并在 final 去重
  const urgent = parseVoiceCommand('停下');
  assert.equal(urgent?.isUrgent, true);
  assert.equal(deduper.shouldAccept(urgent, 2000, 2, false), true);
  assert.equal(deduper.shouldAccept(urgent, 2100, 2, true), false);
});

test('V3 NLU: multi-clause dependency ordering & deictic extraction', () => {
  const multi = parseVoiceCommand('打开工程爆炸图，然后看擒纵，顺便换成星云玫瑰');
  assert.ok(multi);
  assert.equal(multi.actions.length, 3);
  assert.equal(multi.actions[0].domain, 'assembly');
  assert.equal(multi.actions[1].domain, 'optics');
  assert.equal(multi.actions[2].domain, 'camera');

  const deictic = parseVoiceCommand('把这片拉过来看背面');
  assert.deepEqual(deictic?.actions, [{ domain: 'petal', op: 'inspect', target: 'deictic', flip: true }]);
  assert.equal(extractPetalTarget('把它归位'), 'deictic');
  assert.equal(extractPetalTarget('第十八瓣'), 17);
  assert.equal(extractPetalTarget('19号花瓣'), undefined);
});

test('V3 NLU: local multi-candidate parse latency benchmark stays strictly < 2ms', () => {
  const corpus = [
    ['打开工程暴炸图然后看情宗', '打开工程爆炸图然后看擒纵'],
    ['把3号花瓣拉过来看背面，顺便换成护薄金', '把3号花瓣拉过来看背面，顺便换成琥珀金'],
    ['第十二号花瓣向上飞高一点'],
    ['顺时针慢转并且开到七成'],
    ['像马克机甲一样序列合体'],
    ['把这片拆下来然后跟着它拍'],
    ['换个颜色'],
    ['停下'],
  ];
  const samples = [];
  const iterations = 500;
  for (let i = 0; i < iterations; i++) {
    const q = corpus[i % corpus.length];
    const t0 = performance.now();
    const res = parseVoiceCandidates(q);
    const dt = performance.now() - t0;
    assert.ok(res && res.actions.length > 0);
    samples.push(dt);
  }
  samples.sort((a, b) => a - b);
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  const p95 = samples[Math.floor(samples.length * 0.95)];
  assert.ok(avg < 2.0, `Expected avg NLU parse < 2.0ms, got ${avg.toFixed(3)}ms`);
  assert.ok(p95 < 2.0, `Expected p95 NLU parse < 2.0ms, got ${p95.toFixed(3)}ms`);
  console.log(`V3 NLU benchmark (${iterations} runs): avg=${avg.toFixed(4)}ms, p95=${p95.toFixed(4)}ms`);
});
