import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function loadVoiceModule() {
  const result = await build({
    entryPoints: [path.join(rootDir, 'src/voice/voiceCommands.ts')],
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

test('独立未见中文自然语言测试集：意图精度、复合句指代、否定排除、误识别纠错与 <2ms 耗时', async () => {
  const { parseVoiceCommand, parseVoiceCandidates } = await loadVoiceModule();

  // 1. 核心未见指令用例（含审计要求的全部代表句）
  const commandCases = [
    {
      text: '稍微打开一点',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'delta' && a.delta > 0 && a.delta < 0.2),
    },
    {
      text: '别往左转了',
      check: (r) => r.actions.some((a) => a.domain === 'kinetics' && a.op === 'stop_spin'),
    },
    {
      text: '看看里面那组齿轮',
      check: (r) =>
        r.actions.some((a) => a.domain === 'camera' && a.op === 'preset' && a.preset === 'gears') &&
        r.actions.some((a) => a.domain === 'optics' && a.op === 'cutaway' && a.enabled === true),
    },
    {
      text: '把这片翻过来再放回去',
      check: (r) =>
        r.actions.some((a) => a.domain === 'petal' && a.op === 'inspect' && a.target === 'deictic' && a.flip === true) &&
        r.actions.some((a) => a.domain === 'assembly' && a.op === 'reassemble' && a.target === 'deictic'),
    },
    {
      text: '恢复刚才状态',
      check: (r) => r.actions.length === 1 && r.actions[0].domain === 'system' && r.actions[0].op === 'undo',
    },
    {
      text: '开始舞动',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === true),
    },
    {
      text: '停止舞动',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === false),
    },
    {
      text: '开启律动',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === true),
    },
    {
      text: '别跳了',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === false),
    },
    {
      text: '稍微合拢一点点',
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'delta' && a.delta < 0),
    },
    {
      text: '不要往右转了',
      check: (r) => r.actions.some((a) => a.domain === 'kinetics' && a.op === 'stop_spin'),
    },
    {
      text: '把第8号花瓣拆下来然后向上飞一点',
      check: (r) =>
        r.actions.some((a) => a.domain === 'assembly' && a.op === 'disassemble' && a.target === 7) &&
        r.actions.some((a) => a.domain === 'petal' && a.op === 'fly' && a.direction === 'up' && a.target === 7),
    },
    {
      text: '先切到琥珀金再开启律动',
      check: (r) =>
        r.actions.some((a) => a.domain === 'optics' && a.op === 'theme' && a.theme === 'amber') &&
        r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === true),
    },
    {
      text: '立刻停下来',
      check: (r) => r.isUrgent === true && r.actions.some((a) => a.domain === 'kinetics' && a.op === 'freeze'),
    },
    {
      text: '按顺序装回去',
      check: (r) => r.actions.some((a) => a.domain === 'assembly' && a.op === 'reassemble' && a.style === 'sequential'),
    },
  ];

  // 2. ASR 同音误识别与多候选联合评分用例
  const asrCases = [
    {
      candidates: [
        { text: '开始午动', confidence: 0.72 },
        { text: '开始无动', confidence: 0.55 },
      ],
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === true),
    },
    {
      candidates: [
        { text: '关闭绿动', confidence: 0.78 },
      ],
      check: (r) => r.actions.some((a) => a.domain === 'aperture' && a.op === 'dance' && a.enabled === false),
    },
    {
      candidates: [
        { text: '看一下青铜机构', confidence: 0.68 },
        { text: '看琴宗', confidence: 0.64 },
      ],
      check: (r) => r.actions.some((a) => a.domain === 'camera' && a.op === 'preset' && a.preset === 'escapement'),
    },
    {
      candidates: [
        { text: '工程包扎图', confidence: 0.81 },
      ],
      check: (r) => r.actions.some((a) => a.domain === 'assembly' && a.op === 'blueprint'),
    },
    {
      candidates: [
        { text: '换成幸运粉', confidence: 0.75 },
      ],
      check: (r) => r.actions.some((a) => a.domain === 'optics' && a.op === 'theme' && a.theme === 'rose'),
    },
  ];

  // 3. 闲聊、噪声与否定误触排除用例（必须全部返回 null，零误触）
  const negativeCases = [
    '今天天气真不错',
    '你好呀请问你是谁',
    '嗯嗯好的我知道了',
    '帮我点一份咖啡',
    '别停继续就好',
    '不要停下啊',
    '最近工作有点忙',
    '这朵花做得挺精致的',
    '哈哈哈哈',
    '测试一下麦克风有没有声音',
  ];

  // 预热 V8 JIT（避免首次正则编译计入稳态解析耗时）
  parseVoiceCommand('开始舞动');
  parseVoiceCommand('稍微打开一点');
  parseVoiceCandidates([{ text: '工程包扎图', confidence: 0.8 }]);

  const latencies = [];
  let commandPassed = 0;
  for (const tc of commandCases) {
    const res = parseVoiceCommand(tc.text);
    assert.ok(res !== null, `Expected command match for "${tc.text}"`);
    latencies.push(res.parseMs);
    assert.ok(tc.check(res), `Unexpected parse for "${tc.text}": ${JSON.stringify(res.actions)}`);
    commandPassed++;
  }

  let asrPassed = 0;
  for (const tc of asrCases) {
    const res = parseVoiceCandidates(tc.candidates);
    assert.ok(res !== null, `Expected ASR candidate match for ${JSON.stringify(tc.candidates)}`);
    latencies.push(res.parseMs);
    assert.ok(tc.check(res), `Unexpected ASR parse: ${JSON.stringify(res.actions)}`);
    asrPassed++;
  }

  let falsePositives = 0;
  for (const txt of negativeCases) {
    const res = parseVoiceCommand(txt);
    if (res !== null) {
      falsePositives++;
      assert.fail(`False positive on chitchat/negation "${txt}": ${JSON.stringify(res.actions)}`);
    }
  }

  latencies.sort((a, b) => a - b);
  const avgMs = latencies.reduce((s, v) => s + v, 0) / latencies.length;
  const p95Ms = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))];

  assert.equal(commandPassed, commandCases.length);
  assert.equal(asrPassed, asrCases.length);
  assert.equal(falsePositives, 0);
  assert.ok(p95Ms < 2.0, `NLU p95 latency ${p95Ms}ms exceeds 2ms redline`);
  console.log(
    `[Unseen Chinese NLU Audit] commands=${commandPassed}/${commandCases.length}, asr=${asrPassed}/${asrCases.length}, falsePositives=${falsePositives}/${negativeCases.length}, avg=${avgMs.toFixed(4)}ms, p95=${p95Ms.toFixed(4)}ms`,
  );
});
