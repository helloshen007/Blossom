import type { MineralThemeId } from '../types/blossom';

export const GIFT_SCHEMA_VERSION = 1 as const;
export const GIFT_LINK_MAX_CHARS = 1200;
export const GIFT_MAX_COMPRESSED_BYTES = 1400;
export const GIFT_MAX_DECOMPRESSED_BYTES = 4096;
export const STUDIO_DRAFT_STORAGE_KEY = 'blossom.gift.studio.draft.v1';

export type GiftPresetId = 'parents' | 'friend' | 'mentor' | 'executive' | 'custom';
export type GiftIntroKey = 'blossom' | 'parents_en';
export type AppRouteMode = 'main' | 'gift' | 'studio';

export interface GiftConfigV1 {
  v: 1;
  preset: GiftPresetId;
  introKey: GiftIntroKey;
  theme: MineralThemeId;
  autoDance: boolean;
  clueText: string;
  passphrase: string;
  letterTitle: string;
  letterBody: string;
  signature: string;
  dateText: string;
  engraving: string;
}

export const GIFT_FIELD_LIMITS = Object.freeze({
  clueText: 30,
  passphrase: 8,
  letterTitle: 20,
  letterBody: 300,
  signature: 24,
  dateText: 16,
  engraving: 36,
});

export interface GiftPresetMeta {
  id: GiftPresetId;
  label: string;
  summary: string;
  defaults: GiftConfigV1;
}

/**
 * 五类通用对象预设：仅包含通用布局、主题与仪式参数及中性占位文案，
 * 绝不写入任何真实收礼人姓名、私密留言或真实暗号。
 */
export const GIFT_PRESETS: Record<GiftPresetId, GiftPresetMeta> = {
  parents: {
    id: 'parents',
    label: '父母',
    summary: '双行英文手写开场 · 晨曦曜金青铜 · 柔和潮汐初绽',
    defaults: {
      v: 1,
      preset: 'parents',
      introKey: 'parents_en',
      theme: 'amber',
      autoDance: true,
      clueText: '对着屏幕说暗号即可解锁彩蛋',
      passphrase: '星河',
      letterTitle: '岁岁安康',
      letterBody: '',
      signature: 'helloshen007',
      dateText: '',
      engraving: '致最珍贵的家人 · helloshen007',
    },
  },
  friend: {
    id: 'friend',
    label: '朋友',
    summary: '经典 Blossom 开场 · 星云粉玫瑰晶 · 灵动律动',
    defaults: {
      v: 1,
      preset: 'friend',
      introKey: 'blossom',
      theme: 'rose',
      autoDance: true,
      clueText: '对着屏幕说暗号即可解锁彩蛋',
      passphrase: '花开',
      letterTitle: '常乐长安',
      letterBody: '愿这朵悬浮在深空里的机械莲花，陪你度过每一个闪闪发光的日子。',
      signature: 'helloshen007',
      dateText: '',
      engraving: '致挚友 · 愿永远自由热烈',
    },
  },
  mentor: {
    id: 'mentor',
    label: '老师',
    summary: '经典 Blossom 开场 · 月光蓝冰晶钛金 · 克制礼赞',
    defaults: {
      v: 1,
      preset: 'mentor',
      introKey: 'blossom',
      theme: 'ocean',
      autoDance: false,
      clueText: '对着屏幕说暗号即可解锁彩蛋',
      passphrase: '致敬',
      letterTitle: '桃李春风',
      letterBody: '感谢一路以来的悉心指点与包容，谨以此机械冰晶莲华聊表谢意。',
      signature: 'helloshen007',
      dateText: '',
      engraving: '感念师恩 · helloshen007',
    },
  },
  executive: {
    id: 'executive',
    label: '老板',
    summary: '经典 Blossom 开场 · 月光蓝冰晶钛金 · 静谧精密',
    defaults: {
      v: 1,
      preset: 'executive',
      introKey: 'blossom',
      theme: 'ocean',
      autoDance: false,
      clueText: '轻触此处或说出暗号查看致意',
      passphrase: '顺遂',
      letterTitle: '万事胜意',
      letterBody: '感谢一直以来的信任与支持，祝事业长虹，顺遂安康。',
      signature: 'helloshen007',
      dateText: '',
      engraving: '谨呈致意 · helloshen007',
    },
  },
  custom: {
    id: 'custom',
    label: '自定义',
    summary: '自由搭配开场字形、光学主题、暗号与信笺',
    defaults: {
      v: 1,
      preset: 'custom',
      introKey: 'blossom',
      theme: 'ocean',
      autoDance: false,
      clueText: '对着屏幕说暗号即可解锁彩蛋',
      passphrase: '绽放',
      letterTitle: '见字如晤',
      letterBody: '',
      signature: 'helloshen007',
      dateText: '',
      engraving: '',
    },
  },
};

export const GIFT_PRESET_ORDER: readonly GiftPresetId[] = ['parents', 'friend', 'mentor', 'executive', 'custom'];

const VALID_PRESETS = new Set<string>(GIFT_PRESET_ORDER);
const VALID_INTROS = new Set<string>(['blossom', 'parents_en']);
const VALID_THEMES = new Set<string>(['ocean', 'rose', 'amber']);

const FORBIDDEN_INPUT_RE = /(?:<[^>]*>|javascript:|data:|vbscript:|https?:\/\/|file:\/\/)/i;
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export interface GiftValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function cleanTextField(raw: unknown, allowNewlines = false): string {
  if (typeof raw !== 'string') return '';
  let s = raw.replace(CONTROL_CHAR_RE, '');
  if (!allowNewlines) {
    s = s.replace(/[\r\n]+/g, ' ');
  } else {
    s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }
  return s.trim();
}

export function hasForbiddenMarkup(value: string): boolean {
  return FORBIDDEN_INPUT_RE.test(value);
}

export function validateGiftConfig(config: GiftConfigV1): GiftValidationResult {
  const errors: Record<string, string> = {};

  if (config.v !== GIFT_SCHEMA_VERSION) {
    errors.v = '不支持的赠礼协议版本。';
  }
  if (!VALID_PRESETS.has(config.preset)) {
    errors.preset = '无效的对象预设类型。';
  }
  if (!VALID_INTROS.has(config.introKey)) {
    errors.introKey = '无效的开场手写字形。';
  }
  if (!VALID_THEMES.has(config.theme)) {
    errors.theme = '无效的矿物光学主题。';
  }

  const checkStr = (key: keyof typeof GIFT_FIELD_LIMITS, required: boolean, label: string) => {
    const val = config[key];
    const maxLen = GIFT_FIELD_LIMITS[key];
    if (required && val.trim().length === 0) {
      errors[key] = `${label}不能为空。`;
      return;
    }
    if ([...val].length > maxLen) {
      errors[key] = `${label}不能超过 ${maxLen} 字。`;
      return;
    }
    if (hasForbiddenMarkup(val)) {
      errors[key] = `${label}包含不允许的标签、脚本或链接格式。`;
    }
  };

  checkStr('clueText', true, '彩蛋提示语');
  checkStr('passphrase', false, '语音暗号');
  checkStr('letterTitle', true, '信笺主大字');
  checkStr('letterBody', false, '信笺正文');
  checkStr('signature', true, '落款');
  checkStr('dateText', false, '日期');
  checkStr('engraving', false, '隐藏铭文');

  return { valid: Object.keys(errors).length === 0, errors };
}

export function createPresetGiftConfig(preset: GiftPresetId): GiftConfigV1 {
  const meta = GIFT_PRESETS[preset] ?? GIFT_PRESETS.custom;
  return { ...meta.defaults };
}

/** 紧凑传输结构（单/双字母键名，最小化 URL 长度） */
interface GiftWireV1 {
  v: 1;
  p?: GiftPresetId;
  i?: GiftIntroKey;
  t?: MineralThemeId;
  d?: 0 | 1;
  c?: string;
  w?: string;
  l: string;
  b?: string;
  s?: string;
  dt?: string;
  e?: string;
}

const ALLOWED_WIRE_KEYS = new Set(['v', 'p', 'i', 't', 'd', 'c', 'w', 'l', 'b', 's', 'dt', 'e']);

function toWire(cfg: GiftConfigV1): GiftWireV1 {
  const wire: GiftWireV1 = {
    v: 1,
    l: cleanTextField(cfg.letterTitle),
  };
  if (cfg.preset !== 'custom') wire.p = cfg.preset;
  if (cfg.introKey !== 'blossom') wire.i = cfg.introKey;
  if (cfg.theme !== 'ocean') wire.t = cfg.theme;
  if (cfg.autoDance) wire.d = 1;
  const clue = cleanTextField(cfg.clueText);
  if (clue && clue !== '对着屏幕说暗号即可解锁彩蛋') wire.c = clue;
  const pass = cleanTextField(cfg.passphrase);
  if (pass) wire.w = pass;
  const body = cleanTextField(cfg.letterBody, true);
  if (body) wire.b = body;
  const sig = cleanTextField(cfg.signature);
  if (sig && sig !== 'helloshen007') wire.s = sig;
  const dt = cleanTextField(cfg.dateText);
  if (dt) wire.dt = dt;
  const eng = cleanTextField(cfg.engraving);
  if (eng) wire.e = eng;
  return wire;
}

function fromWire(raw: unknown): { ok: true; config: GiftConfigV1 } | { ok: false; errorCode: string; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errorCode: 'INVALID_STRUCTURE', message: '赠礼链接内容格式无效。' };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_WIRE_KEYS.has(key)) {
      return { ok: false, errorCode: 'UNKNOWN_FIELD', message: '赠礼链接包含不受支持的字段，已拒绝加载。' };
    }
  }
  if (obj.v !== GIFT_SCHEMA_VERSION) {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_VERSION',
      message: '该赠礼链接的版本不受当前页面支持。',
    };
  }

  const presetRaw = obj.p ?? 'custom';
  if (typeof presetRaw !== 'string' || !VALID_PRESETS.has(presetRaw)) {
    return { ok: false, errorCode: 'INVALID_PRESET', message: '赠礼链接中的对象预设无效。' };
  }
  const preset = presetRaw as GiftPresetId;

  const introRaw = obj.i ?? 'blossom';
  if (typeof introRaw !== 'string' || !VALID_INTROS.has(introRaw)) {
    return { ok: false, errorCode: 'INVALID_INTRO', message: '赠礼链接中的开场字形不受支持。' };
  }
  const introKey = introRaw as GiftIntroKey;

  const themeRaw = obj.t ?? 'ocean';
  if (typeof themeRaw !== 'string' || !VALID_THEMES.has(themeRaw)) {
    return { ok: false, errorCode: 'INVALID_THEME', message: '赠礼链接中的光学主题无效。' };
  }
  const theme = themeRaw as MineralThemeId;

  if (obj.d !== undefined && obj.d !== 0 && obj.d !== 1 && typeof obj.d !== 'boolean') {
    return { ok: false, errorCode: 'INVALID_FLAG', message: '赠礼链接参数格式错误。' };
  }
  const autoDance = obj.d === 1 || obj.d === true;

  const config: GiftConfigV1 = {
    v: 1,
    preset,
    introKey,
    theme,
    autoDance,
    clueText: obj.c !== undefined ? cleanTextField(obj.c) : '对着屏幕说暗号即可解锁彩蛋',
    passphrase: obj.w !== undefined ? cleanTextField(obj.w) : '',
    letterTitle: cleanTextField(obj.l),
    letterBody: obj.b !== undefined ? cleanTextField(obj.b, true) : '',
    signature: obj.s !== undefined ? cleanTextField(obj.s) : 'helloshen007',
    dateText: obj.dt !== undefined ? cleanTextField(obj.dt) : '',
    engraving: obj.e !== undefined ? cleanTextField(obj.e) : '',
  };

  const check = validateGiftConfig(config);
  if (!check.valid) {
    const firstMsg = Object.values(check.errors)[0] ?? '赠礼配置校验未通过。';
    return { ok: false, errorCode: 'VALIDATION_FAILED', message: firstMsg };
  }

  return { ok: true, config };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(bin);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function readStreamWithLimit(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function deflateRawBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(input as unknown as BufferSource);
    await writer.close();
    return await readStreamWithLimit(cs.readable, GIFT_MAX_COMPRESSED_BYTES + 256);
  } catch {
    return null;
  }
}

async function inflateRawBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DECOMPRESSION_UNSUPPORTED');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  // Fire-and-forget write while concurrently draining readable to avoid backpressure deadlock
  const writePromise = writer.write(input as unknown as BufferSource).then(() => writer.close());
  const readPromise = readStreamWithLimit(ds.readable, GIFT_MAX_DECOMPRESSED_BYTES);
  const [, output] = await Promise.all([writePromise, readPromise]);
  return output;
}

export async function encodeGiftPayload(config: GiftConfigV1): Promise<{
  ok: true;
  token: string;
  compressed: boolean;
} | {
  ok: false;
  errorCode: string;
  message: string;
}> {
  const check = validateGiftConfig(config);
  if (!check.valid) {
    return {
      ok: false,
      errorCode: 'VALIDATION_FAILED',
      message: Object.values(check.errors)[0] ?? '赠礼配置存在错误。',
    };
  }

  const json = JSON.stringify(toWire(config));
  const rawBytes = new TextEncoder().encode(json);
  if (rawBytes.byteLength > GIFT_MAX_DECOMPRESSED_BYTES) {
    return { ok: false, errorCode: 'TOO_LONG', message: '赠礼内容超出大小限制，请精简文字。' };
  }

  const deflated = await deflateRawBytes(rawBytes);
  if (deflated && deflated.byteLength < rawBytes.byteLength) {
    const token = `z1.${bytesToBase64Url(deflated)}`;
    return { ok: true, token, compressed: true };
  }

  const token = `u1.${bytesToBase64Url(rawBytes)}`;
  return { ok: true, token, compressed: false };
}

export async function decodeGiftPayload(tokenRaw: string): Promise<
  | { ok: true; config: GiftConfigV1 }
  | { ok: false; errorCode: string; message: string }
> {
  const token = tokenRaw.trim();
  if (!token) {
    return { ok: false, errorCode: 'EMPTY_TOKEN', message: '赠礼链接缺少有效内容。' };
  }
  if (token.length > GIFT_LINK_MAX_CHARS) {
    return { ok: false, errorCode: 'TOKEN_TOO_LONG', message: '赠礼链接长度异常，已拒绝解析。' };
  }

  const dotIdx = token.indexOf('.');
  if (dotIdx !== 2) {
    return { ok: false, errorCode: 'MALFORMED_PREFIX', message: '赠礼链接格式损坏或已被截断。' };
  }

  const prefix = token.slice(0, 2);
  const body = token.slice(3);
  const bytes = base64UrlToBytes(body);
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, errorCode: 'INVALID_BASE64', message: '赠礼链接编码已损坏，无法还原。' };
  }
  if (bytes.byteLength > GIFT_MAX_COMPRESSED_BYTES) {
    return { ok: false, errorCode: 'PAYLOAD_TOO_LARGE', message: '赠礼数据体积超出安全上限。' };
  }

  let jsonBytes: Uint8Array;
  if (prefix === 'z1') {
    try {
      jsonBytes = await inflateRawBytes(bytes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'PAYLOAD_TOO_LARGE') {
        return { ok: false, errorCode: 'DECOMPRESSED_TOO_LARGE', message: '赠礼数据解压后超出安全限制。' };
      }
      if (msg === 'DECOMPRESSION_UNSUPPORTED') {
        return { ok: false, errorCode: 'BROWSER_UNSUPPORTED', message: '当前浏览器版本过旧，不支持解析压缩赠礼链接。' };
      }
      return { ok: false, errorCode: 'CORRUPT_DEFLATE', message: '赠礼链接不完整或已损坏，请向送礼人确认完整链接。' };
    }
  } else if (prefix === 'u1') {
    if (bytes.byteLength > GIFT_MAX_DECOMPRESSED_BYTES) {
      return { ok: false, errorCode: 'DECOMPRESSED_TOO_LARGE', message: '赠礼数据超出安全限制。' };
    }
    jsonBytes = bytes;
  } else {
    return { ok: false, errorCode: 'UNKNOWN_CODEC', message: '不支持的赠礼链接编码版本。' };
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errorCode: 'INVALID_JSON', message: '赠礼链接内容损坏，无法读取。' };
  }

  return fromWire(parsed);
}

export function buildGiftShareUrl(baseUrl: string, token: string): {
  url: string;
  length: number;
  withinLimit: boolean;
} {
  const cleanBase = baseUrl.split('#')[0].split('?')[0];
  const url = `${cleanBase}#gift=${token}`;
  return {
    url,
    length: url.length,
    withinLimit: url.length <= GIFT_LINK_MAX_CHARS,
  };
}

export function parseRouteFromHash(hashRaw: string): {
  mode: AppRouteMode;
  rawToken?: string;
} {
  const hash = (hashRaw || '').trim();
  if (!hash || hash === '#' || hash === '#/') {
    return { mode: 'main' };
  }
  const normalized = hash.replace(/^#\/?/, '');
  if (normalized === 'studio' || normalized.startsWith('studio?')) {
    return { mode: 'studio' };
  }
  if (normalized.startsWith('gift=')) {
    return { mode: 'gift', rawToken: normalized.slice(5) };
  }
  return { mode: 'main' };
}

/* ============================================================================
 * 赠礼工坊独立草稿与 JSON 导入导出（仅由 GiftStudio 调用，主站与收礼态绝不读取）
 * ============================================================================ */
export function loadStudioDraft(): GiftConfigV1 | null {
  try {
    const raw = window.localStorage.getItem(STUDIO_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const res = importGiftJson(JSON.stringify(parsed));
    return res.ok ? res.config : null;
  } catch {
    return null;
  }
}

export function saveStudioDraft(config: GiftConfigV1): void {
  try {
    window.localStorage.setItem(STUDIO_DRAFT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // 隐私模式或配额不足时静默忽略
  }
}

export function clearStudioDraft(): void {
  try {
    window.localStorage.removeItem(STUDIO_DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function exportGiftJson(config: GiftConfigV1): string {
  return JSON.stringify(config, null, 2);
}

export function importGiftJson(
  jsonStr: string,
): { ok: true; config: GiftConfigV1 } | { ok: false; message: string } {
  try {
    const raw = JSON.parse(jsonStr) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, message: '配置 JSON 格式无效。' };
    }
    const candidate: GiftConfigV1 = {
      v: raw.v === 1 ? 1 : (Number(raw.v) as 1),
      preset: (raw.preset as GiftPresetId) ?? 'custom',
      introKey: (raw.introKey as GiftIntroKey) ?? 'blossom',
      theme: (raw.theme as MineralThemeId) ?? 'ocean',
      autoDance: Boolean(raw.autoDance),
      clueText: cleanTextField(raw.clueText ?? '对着屏幕说暗号即可解锁彩蛋'),
      passphrase: cleanTextField(raw.passphrase ?? ''),
      letterTitle: cleanTextField(raw.letterTitle ?? ''),
      letterBody: cleanTextField(raw.letterBody ?? '', true),
      signature: cleanTextField(raw.signature ?? 'helloshen007'),
      dateText: cleanTextField(raw.dateText ?? ''),
      engraving: cleanTextField(raw.engraving ?? ''),
    };
    const check = validateGiftConfig(candidate);
    if (!check.valid) {
      return { ok: false, message: Object.values(check.errors)[0] ?? '导入配置校验失败。' };
    }
    return { ok: true, config: candidate };
  } catch {
    return { ok: false, message: '无法解析 JSON 文件，请检查格式。' };
  }
}
