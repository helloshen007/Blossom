import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import ts from 'typescript';
import { create } from 'zustand';
import {
  GIFT_LINK_MAX_CHARS,
  GIFT_PRESET_ORDER,
  buildGiftShareUrl,
  createPresetGiftConfig,
  decodeGiftPayload,
  encodeGiftPayload,
  importGiftJson,
  parseRouteFromHash,
  resolveEmbeddedGiftFromEnv,
  validateGiftConfig,
} from '../src/gift/giftConfig.ts';
import { buildIntroWordData, getIntroWriteDuration } from '../src/utils/helloParticles.ts';
import { matchGiftPassphrase, parseVoiceCandidates } from '../src/voice/voiceCommands.ts';

function loadStoreModule() {
  const fullPath = path.resolve(process.cwd(), 'src/store/useBlossomStore.ts');
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const noop = () => {};
  const mockSound = {
    soundEngine: {
      setEnabled: noop,
      playResonanceBurst: noop,
      playEscapementTick: noop,
      playPneumaticUnlock: noop,
      playReassembleLatch: noop,
      playPetalFlightGlide: noop,
      playStartleLatch: noop,
    },
  };
  const customRequire = (id) => {
    if (id === 'three') return THREE;
    if (id === 'zustand') return { create };
    if (id === '../utils/soundEngine') return mockSound;
    throw new Error(`Unexpected require "${id}"`);
  };
  const fn = new Function('require', 'module', 'exports', outputText);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

const { useBlossomStore } = loadStoreModule();

test('GiftConfigV1: 五类预设差分编码无损往返、历史旧链接兼容且分享链接 <= 1200 字符', async () => {
  assert.deepEqual([...GIFT_PRESET_ORDER], ['parents', 'friend', 'mentor', 'executive', 'custom']);

  for (const presetId of GIFT_PRESET_ORDER) {
    const cfg = createPresetGiftConfig(presetId);
    assert.equal(cfg.v, 1);
    assert.equal(cfg.signature, 'helloshen007');
    assert.equal(validateGiftConfig(cfg).valid, true, `preset ${presetId} should be valid`);

    const encoded = await encodeGiftPayload(cfg);
    assert.equal(encoded.ok, true);
    if (!encoded.ok) continue;

    const built = buildGiftShareUrl('https://helloshen007.github.io/Blossom/', encoded.token);
    assert.equal(
      built.withinLimit,
      true,
      `preset ${presetId} url length ${built.length} must be <= ${GIFT_LINK_MAX_CHARS}`,
    );

    const decoded = await decodeGiftPayload(encoded.token);
    assert.equal(decoded.ok, true);
    if (decoded.ok) {
      assert.deepEqual(decoded.config, cfg);
    }
  }

  // 兼容不带 pv 字段的历史 v: 1 链接
  const legacyWire = Buffer.from(
    JSON.stringify({ v: 1, p: 'parents', i: 'parents_en', t: 'amber', d: 1, w: '星河', l: '岁岁安康' }),
  ).toString('base64url');
  const legacyDecoded = await decodeGiftPayload(`u1.${legacyWire}`);
  assert.equal(legacyDecoded.ok, true);
  if (legacyDecoded.ok) {
    assert.equal(legacyDecoded.config.introKey, 'parents_en');
    assert.equal(legacyDecoded.config.theme, 'amber');
    assert.equal(legacyDecoded.config.autoDance, true);
  }
});

test('GiftConfigV1: 严格拦截脚本/HTML/外链注入、未知协议/预设版本、额外字段与损坏链接', async () => {
  const malicious = createPresetGiftConfig('custom');
  malicious.letterTitle = '<script>alert(1)</script>';
  assert.equal(validateGiftConfig(malicious).valid, false);

  const linkInjected = createPresetGiftConfig('custom');
  linkInjected.letterBody = '点击 https://evil.example.com 查看';
  assert.equal(validateGiftConfig(linkInjected).valid, false);

  const futurePayload = Buffer.from(JSON.stringify({ v: 2, l: '测试' })).toString('base64url');
  const futureRes = await decodeGiftPayload(`u1.${futurePayload}`);
  assert.equal(futureRes.ok, false);
  if (!futureRes.ok) assert.equal(futureRes.errorCode, 'UNSUPPORTED_VERSION');

  const badPvPayload = Buffer.from(JSON.stringify({ v: 1, pv: 99, p: 'parents', l: '测试' })).toString('base64url');
  const badPvRes = await decodeGiftPayload(`u1.${badPvPayload}`);
  assert.equal(badPvRes.ok, false);
  if (!badPvRes.ok) assert.equal(badPvRes.errorCode, 'UNSUPPORTED_PRESET_VERSION');

  const extraFieldPayload = Buffer.from(JSON.stringify({ v: 1, l: '测试', evil: 'x' })).toString('base64url');
  const extraRes = await decodeGiftPayload(`u1.${extraFieldPayload}`);
  assert.equal(extraRes.ok, false);
  if (!extraRes.ok) assert.equal(extraRes.errorCode, 'UNKNOWN_FIELD');

  const corruptRes = await decodeGiftPayload('z1.not_valid_deflate_stream_abc');
  assert.equal(corruptRes.ok, false);

  const badJson = importGiftJson('{bad');
  assert.equal(badJson.ok, false);
});

test('方案 2 独立部署环境变量解析：未配置保持原版、有效 Token 与分字段均无损还原', async () => {
  const empty = await resolveEmbeddedGiftFromEnv({});
  assert.deepEqual(empty, { configured: false });

  const sample = {
    ...createPresetGiftConfig('parents'),
    passphrase: '星河',
    letterTitle: '岁岁安康',
    dateText: '2026.12',
    engraving: '虚构铭文 · helloshen007',
  };
  const encoded = await encodeGiftPayload(sample);
  assert.equal(encoded.ok, true);
  if (encoded.ok) {
    const byToken = await resolveEmbeddedGiftFromEnv({ VITE_GIFT_TOKEN: encoded.token });
    assert.equal(byToken.configured, true);
    if (byToken.configured && byToken.ok) {
      assert.deepEqual(byToken.config, sample);
    }
  }

  const byFields = await resolveEmbeddedGiftFromEnv({
    VITE_GIFT_PRESET: 'parents',
    VITE_GIFT_PASSPHRASE: '星河',
    VITE_GIFT_TITLE: '岁岁安康',
    VITE_GIFT_DATE: '2026.12',
  });
  assert.equal(byFields.configured, true);
  if (byFields.configured && byFields.ok) {
    assert.equal(byFields.config.theme, 'amber');
    assert.equal(byFields.config.introKey, 'parents_en');
    assert.equal(byFields.config.letterTitle, '岁岁安康');
  }

  const badEnv = await resolveEmbeddedGiftFromEnv({ VITE_GIFT_TOKEN: 'z1.broken_stream' });
  assert.equal(badEnv.configured, true);
  if (badEnv.configured) assert.equal(badEnv.ok, false);
});

test('严格暗号门禁状态机与跨礼物零串联：未对上暗号绝不跳过、无限重试且入口永驻', async () => {
  assert.deepEqual(parseRouteFromHash(''), { mode: 'main' });
  assert.deepEqual(parseRouteFromHash('#/'), { mode: 'main' });
  assert.deepEqual(parseRouteFromHash('#studio'), { mode: 'studio' });
  assert.deepEqual(parseRouteFromHash('#gift=z1.abc'), { mode: 'gift', rawToken: 'z1.abc' });

  const giftA = {
    ...createPresetGiftConfig('parents'),
    letterTitle: '虚构标题甲',
    passphrase: '星河',
    theme: 'amber',
  };
  const giftB = {
    ...createPresetGiftConfig('friend'),
    letterTitle: '虚构标题乙',
    passphrase: '花开',
    theme: 'rose',
  };

  useBlossomStore.getState().applyRouteState('gift', giftA, null);
  useBlossomStore.getState().skipIntro();

  // 1. 点击底部火漆（triggerGiftCard / openPassphraseGate）必须进入暗号门禁，绝不直接开信封
  assert.equal(useBlossomStore.getState().triggerGiftCard(), true);
  assert.equal(useBlossomStore.getState().giftCardStage, 'passphrase');

  // 2. 非法来源（studio_preview / no_passphrase）在收礼模式有暗号时必须拒绝
  assert.equal(useBlossomStore.getState().unlockGiftCard('no_passphrase'), false);
  assert.equal(useBlossomStore.getState().unlockGiftCard('studio_preview'), false);
  assert.equal(useBlossomStore.getState().giftCardStage, 'passphrase');

  // 3. 多次错误暗号不匹配且不关闭门禁
  assert.equal(matchGiftPassphrase(['不对'], giftA.passphrase), null);
  assert.equal(matchGiftPassphrase(['不要星河'], giftA.passphrase), null);
  assert.equal(useBlossomStore.getState().giftCardStage, 'passphrase');

  // 4. 对上暗号（manual / voice）方能进入 transitioning，且严格幂等防双触发
  assert.ok(matchGiftPassphrase(['星河'], giftA.passphrase));
  assert.equal(useBlossomStore.getState().unlockGiftCard('manual'), true);
  assert.equal(useBlossomStore.getState().giftCardStage, 'transitioning');
  assert.equal(useBlossomStore.getState().unlockGiftCard('voice'), false);

  // 5. 收起信笺后入口保持常驻（seal_only），再次点击仍需重新过暗号门禁
  useBlossomStore.getState().closeGiftCard();
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');
  assert.equal(useBlossomStore.getState().giftClueState, 'seal_only');
  assert.equal(useBlossomStore.getState().openPassphraseGate(), true);
  assert.equal(useBlossomStore.getState().giftCardStage, 'passphrase');

  // 6. 切换至礼物 B：彻底清空状态与门禁，零串联
  useBlossomStore.getState().applyRouteState('gift', giftB, null);
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');
  assert.equal(useBlossomStore.getState().theme, 'rose');
  assert.equal(useBlossomStore.getState().activeGift?.letterTitle, '虚构标题乙');

  // 7. 返回原版主站：恢复纯净 Blossom
  useBlossomStore.getState().applyRouteState('main', null, null);
  assert.equal(useBlossomStore.getState().appMode, 'main');
  assert.equal(useBlossomStore.getState().activeGift, null);
  assert.equal(useBlossomStore.getState().giftIntroKey, 'blossom');
  assert.equal(useBlossomStore.getState().theme, 'ocean');
});

test('双行连笔手写 parents_en：4,200 颗粒子 100% 落于笔画、无越界且书写时长 2.90s', () => {
  assert.equal(getIntroWriteDuration('blossom'), 2.25);
  assert.equal(getIntroWriteDuration('parents_en'), 2.9);

  const data = buildIntroWordData('parents_en', 4200);
  assert.equal(data.positions.length, 4200 * 3);
  assert.equal(data.strokeProgress.length, 4200);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let prevProg = -1;
  let monotonicDecreases = 0;

  for (let i = 0; i < 4200; i++) {
    const x = data.positions[i * 3];
    const y = data.positions[i * 3 + 1];
    const z = data.positions[i * 3 + 2];
    const p = data.strokeProgress[i];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'finite coords');
    assert.ok(p >= 0 && p <= 1, 'strokeProgress in [0, 1]');
    if (p < prevProg - 0.02) monotonicDecreases++;
    prevProg = p;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  assert.equal(monotonicDecreases, 0, 'stroke progress must advance monotonically along strokes');
  assert.ok(minX > -2.65 && maxX < 2.65, `X bounds [${minX.toFixed(2)}, ${maxX.toFixed(2)}] must fit mobile & desktop`);
  assert.ok(minY > -1.25 && maxY < 1.38, `Y bounds [${minY.toFixed(2)}, ${maxY.toFixed(2)}] must fit cleanly`);
  assert.ok(Math.abs(minX + maxX) < 0.25, 'horizontally balanced around x=0');
});

test('语音暗号匹配：急停最高优先、同音容错生效、否定与长闲聊零误触发', () => {
  const urgent = parseVoiceCandidates(['停'], { giftPassphrase: '星河' });
  assert.ok(urgent?.isUrgent);
  assert.equal(urgent?.actions[0].op, 'freeze');

  const exact = parseVoiceCandidates(['星河'], { giftPassphrase: '星河' });
  assert.equal(exact?.actions[0].domain, 'system');
  assert.equal(exact?.actions[0].op, 'open_gift_card');

  const homophone = parseVoiceCandidates(['喊一声兴河'], { giftPassphrase: '星河' });
  assert.equal(homophone?.actions[0].op, 'open_gift_card');

  const negated = parseVoiceCandidates(['不要说星河'], { giftPassphrase: '星河' });
  assert.notEqual(negated?.actions[0]?.op, 'open_gift_card');

  const chatter = parseVoiceCandidates(['今天晚上去公园散步顺便看看天上的星河真漂亮啊'], {
    giftPassphrase: '星河',
  });
  assert.notEqual(chatter?.actions[0]?.op, 'open_gift_card');

  const mainMode = parseVoiceCandidates(['星河']);
  assert.equal(mainMode, null);
});

test('3D 拆封八阶连续状态机：里程碑单向有序推进与中途 Esc 安全中断恢复', () => {
  const testGift = {
    ...createPresetGiftConfig('parents'),
    letterTitle: '虚构展信测试',
    passphrase: '流光',
  };

  useBlossomStore.getState().applyRouteState('gift', testGift, null);
  useBlossomStore.getState().skipIntro();
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');

  assert.equal(useBlossomStore.getState().openPassphraseGate(), true);
  assert.equal(useBlossomStore.getState().giftCardStage, 'passphrase');

  assert.equal(useBlossomStore.getState().unlockGiftCard('manual'), true);
  assert.equal(useBlossomStore.getState().giftCardStage, 'transitioning');

  for (const stage of ['envelope', 'unsealing', 'flapping', 'extracting', 'letter']) {
    useBlossomStore.getState().setGiftCardStage(stage);
    assert.equal(useBlossomStore.getState().giftCardStage, stage);
  }

  // 收起重开并在拆蜡/掀盖中途触发关闭（Esc 安全中断）：必须归位 closed 且保留常驻火漆入口
  useBlossomStore.getState().closeGiftCard();
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');
  assert.equal(useBlossomStore.getState().giftClueState, 'seal_only');

  assert.equal(useBlossomStore.getState().openPassphraseGate(), true);
  assert.equal(useBlossomStore.getState().unlockGiftCard('voice'), true);
  useBlossomStore.getState().setGiftCardStage('flapping');
  useBlossomStore.getState().closeGiftCard();
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');
  assert.equal(useBlossomStore.getState().giftClueState, 'seal_only');

  useBlossomStore.getState().applyRouteState('main', null, null);
});

test('单行连笔 for_you 开场与无落款无日期配置：4,200 颗粒子无越界且空落款无损往返', async () => {
  const data = buildIntroWordData('for_you', 4200);
  assert.equal(data.positions.length, 4200 * 3);
  assert.equal(data.strokeProgress.length, 4200);
  assert.equal(getIntroWriteDuration('for_you'), 2.35);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let prevProg = -1;
  let decreases = 0;

  for (let i = 0; i < 4200; i++) {
    const x = data.positions[i * 3];
    const y = data.positions[i * 3 + 1];
    const p = data.strokeProgress[i];
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
    if (p < prevProg - 1e-6) decreases++;
    prevProg = p;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  assert.equal(decreases, 0, 'for_you stroke progress must advance monotonically');
  assert.ok(minX > -2.65 && maxX < 2.65, `X bounds [${minX.toFixed(2)}, ${maxX.toFixed(2)}] must fit cleanly`);
  assert.ok(minY > -1.25 && maxY < 1.38, `Y bounds [${minY.toFixed(2)}, ${maxY.toFixed(2)}] must fit cleanly`);
  assert.ok(Math.abs(minX + maxX) < 0.25, 'horizontally balanced around x=0');

  const cfg = {
    ...createPresetGiftConfig('friend'),
    introKey: 'for_you',
    theme: 'rose',
    autoDance: true,
    clueText: '说对暗号，解锁隐藏彩蛋',
    passphrase: '示例',
    letterTitle: '虚构彩蛋测试',
    letterBody: '',
    signature: '',
    dateText: '',
    engraving: 'neutral sample',
  };
  const encoded = await encodeGiftPayload(cfg);
  assert.equal(encoded.ok, true);
  const decoded = await decodeGiftPayload(encoded.token);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.config.introKey, 'for_you');
  assert.equal(decoded.config.signature, '');
  assert.equal(decoded.config.dateText, '');
  assert.equal(decoded.config.engraving, 'neutral sample');
});
