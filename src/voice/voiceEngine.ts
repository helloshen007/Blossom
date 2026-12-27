/**
 * 独立语音引擎抽象接口（VoiceEngine · V3）：
 * - 默认使用浏览器原生 Web Speech API（$0 零费用、流式低延迟；需联网调用浏览器语音服务，非纯离线）
 * - 开启 maxAlternatives = 5，向本地 NLU 同时输出最多 5 个识别候选及置信度，大幅提升中文口语识别率
 * - 保留清晰抽象边界，后续可无痛接入纯离线 WASM 语音引擎
 */

export interface VoiceCandidate {
  text: string;
  confidence: number;
}

export interface VoiceTranscriptEvent {
  text: string;
  alternatives: VoiceCandidate[];
  isFinal: boolean;
  utteranceId: number;
}

export interface VoiceEngineCallbacks {
  onStart?: () => void;
  onStop?: (reason?: string) => void;
  onTranscript?: (ev: VoiceTranscriptEvent) => void;
  onError?: (code: string, message: string) => void;
}

export interface VoiceEngine {
  readonly id: string;
  readonly requiresNetwork: boolean;
  isSupported(): boolean;
  start(callbacks: VoiceEngineCallbacks): void;
  stop(): void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const FATAL_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '麦克风权限未开启，可点击右上角「设置」用触控完成全部操作。',
  'service-not-allowed': '当前浏览器禁止调用语音服务，可通过右上角「设置」触控操作。',
  'audio-capture': '未检测到可用麦克风设备，可通过右上角「设置」触控操作。',
  network: '浏览器语音转写需要联网（Edge/Safari 可直连，Chrome 需可访问 Google 语音服务）。',
  'no-speech': '暂未听到声音，仍在继续聆听…',
};

const MAX_AUTO_RESTARTS = 5;

export class WebSpeechVoiceEngine implements VoiceEngine {
  readonly id = 'web-speech-api';
  readonly requiresNetwork = true;

  private recognition: SpeechRecognitionLike | null = null;
  private active = false;
  private restartCount = 0;
  private restartTimer: number | null = null;
  private callbacks: VoiceEngineCallbacks = {};
  private utteranceSeq = 0;

  isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  start(callbacks: VoiceEngineCallbacks): void {
    this.stop();
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError?.(
        'unsupported',
        '当前浏览器不支持原生语音识别，可通过右上角「设置」触控完成全部操作。',
      );
      return;
    }

    this.callbacks = callbacks;
    this.active = true;
    this.restartCount = 0;
    this.launchSession(Ctor);
  }

  private launchSession(Ctor: SpeechRecognitionCtor): void {
    if (!this.active) return;

    const rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    this.recognition = rec;

    const sessionBaseUtterance = this.utteranceSeq;

    rec.onstart = () => {
      if (!this.active) {
        try {
          rec.abort();
        } catch {}
        return;
      }
      this.callbacks.onStart?.();
    };

    rec.onresult = (ev) => {
      if (!this.active) return;
      this.restartCount = 0;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (!res || res.length === 0) continue;

        const alternatives: VoiceCandidate[] = [];
        const limit = Math.min(5, res.length);
        for (let k = 0; k < limit; k++) {
          const item = res[k];
          const txt = item?.transcript?.trim();
          if (!txt) continue;
          const conf = typeof item.confidence === 'number' && Number.isFinite(item.confidence) ? item.confidence : 0.7;
          alternatives.push({ text: txt, confidence: conf });
        }
        if (alternatives.length === 0) continue;

        const uid = sessionBaseUtterance + i + 1;
        this.utteranceSeq = Math.max(this.utteranceSeq, uid);
        this.callbacks.onTranscript?.({
          text: alternatives[0].text,
          alternatives,
          isFinal: Boolean(res.isFinal),
          utteranceId: uid,
        });
      }
    };

    rec.onerror = (ev) => {
      if (!this.active) return;
      const code = ev?.error || 'unknown';
      if (code === 'aborted') return;

      if (FATAL_ERRORS.has(code) || code === 'network') {
        this.active = false;
        this.cleanupInstance();
        this.callbacks.onError?.(code, ERROR_MESSAGES[code] || `语音识别异常 (${code})`);
        return;
      }

      if (code === 'no-speech') {
        return;
      }

      this.callbacks.onError?.(code, ERROR_MESSAGES[code] || `语音识别提示 (${code})`);
    };

    rec.onend = () => {
      this.cleanupInstance();
      if (!this.active) {
        this.callbacks.onStop?.();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.active = false;
        this.callbacks.onStop?.('页面切至后台，语音控制已自动关闭。');
        return;
      }
      if (this.restartCount >= MAX_AUTO_RESTARTS) {
        this.active = false;
        this.callbacks.onStop?.('长时间未说话，语音控制已休眠；需要时再次点击开启。');
        return;
      }

      this.restartCount++;
      const delayMs = Math.min(1800, 260 * this.restartCount);
      this.restartTimer = window.setTimeout(() => {
        this.restartTimer = null;
        if (!this.active) return;
        const NextCtor = getSpeechRecognitionCtor();
        if (NextCtor) {
          this.launchSession(NextCtor);
        }
      }, delayMs);
    };

    try {
      rec.start();
    } catch (err) {
      this.active = false;
      this.cleanupInstance();
      this.callbacks.onError?.(
        'start-failed',
        `无法启动语音识别（${String((err as { message?: string })?.message || err)}）。`,
      );
    }
  }

  private cleanupInstance(): void {
    if (this.recognition) {
      this.recognition.onstart = null;
      this.recognition.onend = null;
      this.recognition.onerror = null;
      this.recognition.onresult = null;
      this.recognition = null;
    }
  }

  stop(): void {
    this.active = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const rec = this.recognition;
    this.cleanupInstance();
    if (rec) {
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {}
      }
    }
  }
}
