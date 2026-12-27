import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useBlossomStore } from '../store/useBlossomStore';
import { createVoiceCommandDeduper, parseVoiceCandidates } from './voiceCommands';
import { WebSpeechVoiceEngine, type VoiceCandidate, type VoiceEngine } from './voiceEngine';

export interface VoiceControlHandle {
  supported: boolean;
  listening: boolean;
  start: () => void;
  stop: (reason?: string) => void;
  toggle: () => void;
  startPtt: () => void;
  stopPtt: () => void;
  execTranscript: (
    rawText: string,
    opts?: { isFinal?: boolean; utteranceId?: number; alternatives?: VoiceCandidate[] },
  ) => boolean;
}

export function useVoiceControl(engineOverride?: VoiceEngine): VoiceControlHandle {
  const engineRef = useRef<VoiceEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = engineOverride ?? new WebSpeechVoiceEngine();
  }
  const deduperRef = useRef(createVoiceCommandDeduper(450));
  const manualUtteranceRef = useRef(10000);
  const runningRef = useRef(false);
  const pttActiveRef = useRef(false);

  const supported = engineRef.current.isSupported();

  const execTranscript = useCallback(
    (
      rawText: string,
      opts?: { isFinal?: boolean; utteranceId?: number; alternatives?: VoiceCandidate[] },
    ): boolean => {
      const text = rawText.trim();
      const candidates: (string | VoiceCandidate)[] =
        opts?.alternatives && opts.alternatives.length > 0 ? opts.alternatives : text ? [text] : [];
      if (candidates.length === 0) return false;

      const isFinal = opts?.isFinal ?? true;
      const utteranceId = opts?.utteranceId ?? ++manualUtteranceRef.current;

      const st = useBlossomStore.getState();
      const giftPassphrase =
        st.appMode !== 'main' &&
        st.introPhase === 'done' &&
        (st.giftCardStage === 'closed' || st.giftCardStage === 'passphrase')
          ? st.activeGift?.passphrase
          : undefined;
      const parsed = parseVoiceCandidates(candidates, { giftPassphrase });
      if (!parsed) {
        if (isFinal && st.giftCardStage !== 'passphrase') {
          st.pushVoiceEcho(text || parsedTextFallback(candidates), '没太听清，试试说「打开」「拆开」「看齿轮」「换个颜色」');
        }
        return false;
      }

      const nowMs = performance.now();
      if (!deduperRef.current.shouldAccept(parsed, nowMs, utteranceId, isFinal)) {
        return false;
      }

      useBlossomStore
        .getState()
        .executeAtomicActions(parsed.actions, parsed.label, parsed.matchedText || text, parsed.parseMs);
      return true;
    },
    [],
  );

  const stop = useCallback((reason = '语音控制已关闭，麦克风已释放。') => {
    runningRef.current = false;
    pttActiveRef.current = false;
    engineRef.current?.stop();
    deduperRef.current.reset();
    useBlossomStore.getState().setVoiceStatus({
      voicePhase: 'off',
      voiceMessage: reason,
    });
  }, []);

  const start = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || runningRef.current) return;

    if (!engine.isSupported()) {
      useBlossomStore.getState().setVoiceStatus({
        voicePhase: 'unsupported',
        voiceMessage: '当前浏览器不支持原生语音识别，已可通过右上角「设置」触控完成全部操作。',
      });
      useBlossomStore.getState().setCommandDrawerOpen(true);
      return;
    }

    if (!window.isSecureContext) {
      useBlossomStore.getState().setVoiceStatus({
        voicePhase: 'error',
        voiceMessage: '请通过 HTTPS 或 localhost 访问以开启麦克风；也可以直接用触控操作。',
      });
      useBlossomStore.getState().setCommandDrawerOpen(true);
      return;
    }

    runningRef.current = true;
    deduperRef.current.reset();
    const isPtt = useBlossomStore.getState().voiceListenMode === 'ptt';
    useBlossomStore.getState().setVoiceStatus({
      voicePhase: 'permission',
      voiceMessage: '正在开启麦克风…（语义解析本地完成，语音转文字依赖浏览器联网服务）',
    });

    engine.start({
      onStart: () => {
        if (!runningRef.current) return;
        useBlossomStore.getState().setVoiceStatus({
          voicePhase: 'listening',
          voiceMessage: isPtt
            ? '按住说话中 · 松开执行'
            : '正在聆听 · 试试说「把花打开」「拆开」「看齿轮」「换个颜色」',
        });
      },
      onTranscript: (ev) => {
        if (!runningRef.current) return;
        const matched = execTranscript(ev.text, {
          isFinal: ev.isFinal,
          utteranceId: ev.utteranceId,
          alternatives: ev.alternatives,
        });
        if (!matched && !ev.isFinal) {
          useBlossomStore.getState().setVoiceStatus({
            voiceTranscript: ev.text,
          });
        }
      },
      onError: (code, message) => {
        runningRef.current = false;
        pttActiveRef.current = false;
        useBlossomStore.getState().setVoiceStatus({
          voicePhase: code === 'unsupported' ? 'unsupported' : 'error',
          voiceMessage: message,
        });
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'unsupported' || code === 'network') {
          useBlossomStore.getState().setCommandDrawerOpen(true);
        }
      },
      onStop: (reason) => {
        if (!runningRef.current) return;
        runningRef.current = false;
        pttActiveRef.current = false;
        useBlossomStore.getState().setVoiceStatus({
          voicePhase: 'off',
          voiceMessage: reason || '语音控制已停止。',
        });
      },
    });
  }, [execTranscript]);

  const startPtt = useCallback(() => {
    useBlossomStore.getState().setVoiceListenMode('ptt');
    pttActiveRef.current = true;
    start();
  }, [start]);

  const stopPtt = useCallback(() => {
    if (!pttActiveRef.current) return;
    pttActiveRef.current = false;
    stop('按住说话已结束，麦克风已释放。');
  }, [stop]);

  const toggle = useCallback(() => {
    if (runningRef.current) {
      stop();
    } else {
      useBlossomStore.getState().setVoiceListenMode('continuous');
      start();
    }
  }, [start, stop]);

  useEffect(() => {
    const onPageHide = () => {
      if (runningRef.current) stop('页面离开，麦克风已自动释放。');
    };
    const onVisibility = () => {
      if (document.hidden && runningRef.current) {
        stop('页面切至后台，语音控制已自动关闭。');
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      engineRef.current?.stop();
    };
  }, [stop]);

  return useMemo(
    () => ({
      supported,
      get listening() {
        return runningRef.current;
      },
      start,
      stop,
      toggle,
      startPtt,
      stopPtt,
      execTranscript,
    }),
    [supported, start, stop, toggle, startPtt, stopPtt, execTranscript],
  );
}

function parsedTextFallback(candidates: readonly (string | VoiceCandidate)[]): string {
  const first = candidates[0];
  return typeof first === 'string' ? first : first?.text ?? '';
}
