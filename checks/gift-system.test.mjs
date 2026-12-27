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
  validateGiftConfig,
} from '../src/gift/giftConfig.ts';
import { buildIntroWordData, getIntroWriteDuration } from '../src/utils/helloParticles.ts';
import { parseVoiceCandidates } from '../src/voice/voiceCommands.ts';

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

test('GiftConfigV1: 五类预设合法、压缩无损往返且完整分享链接 <= 1200 字符', async () => {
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
});

test('GiftConfigV1: 严格拦截脚本/HTML/外链注入、未知版本、额外字段与损坏链接', async () => {
  const malicious = createPresetGiftConfig('custom');
  malicious.letterTitle = '<script>alert(1)</script>';
  assert.equal(validateGiftConfig(malicious).valid, false);

  const linkInjected = createPresetGiftConfig('custom');
  linkInjected.letterBody = '点击 https://evil.example.com 查看';
  assert.equal(validateGiftConfig(linkInjected).valid, false);

  // 未知版本 v: 2
  const futurePayload = Buffer.from(JSON.stringify({ v: 2, l: '测试' })).toString('base64url');
  const futureRes = await decodeGiftPayload(`u1.${futurePayload}`);
  assert.equal(futureRes.ok, false);
  if (!futureRes.ok) assert.equal(futureRes.errorCode, 'UNSUPPORTED_VERSION');

  // 异常未授权字段
  const extraFieldPayload = Buffer.from(JSON.stringify({ v: 1, l: '测试', evil: 'x' })).toString('base64url');
  const extraRes = await decodeGiftPayload(`u1.${extraFieldPayload}`);
  assert.equal(extraRes.ok, false);
  if (!extraRes.ok) assert.equal(extraRes.errorCode, 'UNKNOWN_FIELD');

  // 截断/损坏链接
  const corruptRes = await decodeGiftPayload('z1.not_valid_deflate_stream_abc');
  assert.equal(corruptRes.ok, false);

  // 缺失可选字段自动回退默认值（旧版兼容）
  const minimalWire = Buffer.from(JSON.stringify({ v: 1, l: '见字如晤' })).toString('base64url');
  const minRes = await decodeGiftPayload(`u1.${minimalWire}`);
  assert.equal(minRes.ok, true);
  if (minRes.ok) {
    assert.equal(minRes.config.signature, 'helloshen007');
    assert.equal(minRes.config.theme, 'ocean');
    assert.equal(minRes.config.introKey, 'blossom');
    assert.equal(minRes.config.clueText, '对着屏幕说暗号即可解锁彩蛋');
  }

  // JSON 导入校验
  const badJson = importGiftJson('{bad');
  assert.equal(badJson.ok, false);
});

test('三态路由解析与三份虚构赠礼连续切换零串联', async () => {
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
  const giftC = {
    ...createPresetGiftConfig('mentor'),
    letterTitle: '虚构标题丙',
    passphrase: '致敬',
    theme: 'ocean',
  };

  const store = useBlossomStore.getState();

  // 连续切换 A → B → C → 损坏链接 → 返回原版主站
  store.applyRouteState('gift', giftA, null);
  assert.equal(useBlossomStore.getState().theme, 'amber');
  assert.equal(useBlossomStore.getState().giftIntroKey, 'parents_en');
  assert.equal(useBlossomStore.getState().activeGift?.letterTitle, '虚构标题甲');

  // 触发礼卡幂等性检查（重复调用不会产生重入冲突）
  useBlossomStore.getState().skipIntro();
  assert.equal(useBlossomStore.getState().triggerGiftCard(), true);
  assert.equal(useBlossomStore.getState().triggerGiftCard(), false);
  assert.equal(useBlossomStore.getState().giftCardStage, 'transitioning');

  // 切换到礼物 B：必须彻底清空 A 的礼卡状态与主题
  useBlossomStore.getState().applyRouteState('gift', giftB, null);
  assert.equal(useBlossomStore.getState().giftCardStage, 'closed');
  assert.equal(useBlossomStore.getState().theme, 'rose');
  assert.equal(useBlossomStore.getState().giftIntroKey, 'blossom');
  assert.equal(useBlossomStore.getState().activeGift?.letterTitle, '虚构标题乙');

  // 切换到礼物 C
  useBlossomStore.getState().applyRouteState('gift', giftC, null);
  assert.equal(useBlossomStore.getState().theme, 'ocean');
  assert.equal(useBlossomStore.getState().activeGift?.letterTitle, '虚构标题丙');

  // 切换到损坏链接：绝不保留上一份礼物 C 的内容
  useBlossomStore.getState().applyRouteState('gift', null, '链接已损坏', { skipIntro: true });
  assert.equal(useBlossomStore.getState().activeGift, null);
  assert.equal(useBlossomStore.getState().giftError, '链接已损坏');

  // 返回原版主站：恢复纯净 Blossom
  useBlossomStore.getState().applyRouteState('main', null, null);
  assert.equal(useBlossomStore.getState().appMode, 'main');
  assert.equal(useBlossomStore.getState().activeGift, null);
  assert.equal(useBlossomStore.getState().giftError, null);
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
  // 1. 急停优先于暗号
  const urgent = parseVoiceCandidates(['停'], { giftPassphrase: '星河' });
  assert.ok(urgent?.isUrgent);
  assert.equal(urgent?.actions[0].op, 'freeze');

  // 2. 精确暗号命中并优先于普通指令
  const exact = parseVoiceCandidates(['星河'], { giftPassphrase: '星河' });
  assert.equal(exact?.actions[0].domain, 'system');
  assert.equal(exact?.actions[0].op, 'open_gift_card');

  // 3. 呼唤句式 + 通用同音容错命中（虚构暗号「星河」的同音「兴河」）
  const homophone = parseVoiceCandidates(['喊一声兴河'], { giftPassphrase: '星河' });
  assert.equal(homophone?.actions[0].op, 'open_gift_card');

  // 4. 否定句必须拒绝
  const negated = parseVoiceCandidates(['不要说星河'], { giftPassphrase: '星河' });
  assert.notEqual(negated?.actions[0]?.op, 'open_gift_card');

  // 5. 无关长闲聊必须拒绝
  const chatter = parseVoiceCandidates(['今天晚上去公园散步顺便看看天上的星河真漂亮啊'], {
    giftPassphrase: '星河',
  });
  assert.notEqual(chatter?.actions[0]?.op, 'open_gift_card');

  // 6. 未传入暗号（原版主站）时绝不触发礼卡
  const mainMode = parseVoiceCandidates(['星河']);
  assert.equal(mainMode, null);
});
