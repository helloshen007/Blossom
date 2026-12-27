import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useBlossomStore, type GiftCardStage } from '../store/useBlossomStore';
import type { VoiceControlHandle } from '../voice/useVoiceControl';
import { matchGiftPassphrase } from '../voice/voiceCommands';
import { ensureXingkaiFontLoaded } from './giftFontLoader';
import type { MeasuredLetterRect } from './CoutureEnvelopeStage';
import { envelopeFoley } from './envelopeAudio';

// 按需懒加载 3D PBR 拆封舞台：主站（/）与未通过暗号门禁前零加载、零实例化
const CoutureEnvelopeStage = lazy(() => import('./CoutureEnvelopeStage'));

interface GiftExperienceOverlayProps {
  voiceControl?: VoiceControlHandle;
}

/**
 * 个性化数字赠礼收礼与彩蛋交互层（按需懒加载，原版主站零开销）：
 * 1) 损坏链接克制降级提示
 * 2) 凝结后 4s 浮现底部中央微光莲花火漆入口 + 提示文案（8s 后提示淡出，火漆永久常驻）
 * 3) 严格暗号门禁（语音与手动输入共用同一验证逻辑，未通过前绝不渲染任何信封或信笺，错输无限重试）
 * 4) 实时 3D PBR 拆蜡、掀盖、袋口抽信、空中折纸展开与 DOM 高清行楷信笺 1:1 零跳变交接
 */
export function GiftExperienceOverlay({ voiceControl }: GiftExperienceOverlayProps) {
  const appMode = useBlossomStore((s) => s.appMode);
  const activeGift = useBlossomStore((s) => s.activeGift);
  const giftError = useBlossomStore((s) => s.giftError);
  const introPhase = useBlossomStore((s) => s.introPhase);
  const giftCardStage = useBlossomStore((s) => s.giftCardStage);
  const giftClueState = useBlossomStore((s) => s.giftClueState);
  const giftEngravingSeq = useBlossomStore((s) => s.giftEngravingSeq);
  const reducedMotion = useBlossomStore((s) => s.reducedMotion);
  const pureView = useBlossomStore((s) => s.pureView);
  const voicePhase = useBlossomStore((s) => s.voicePhase);

  const openPassphraseGate = useBlossomStore((s) => s.openPassphraseGate);
  const unlockGiftCard = useBlossomStore((s) => s.unlockGiftCard);
  const setGiftCardStage = useBlossomStore((s) => s.setGiftCardStage);
  const closeGiftCard = useBlossomStore((s) => s.closeGiftCard);
  const setGiftClueState = useBlossomStore((s) => s.setGiftClueState);

  const [engravingVisible, setEngravingVisible] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [passError, setPassError] = useState('');
  const [shakeSeq, setShakeSeq] = useState(0);
  const [handoffOpacity, setHandoffOpacity] = useState(0);
  const [keep3DDuringCrossfade, setKeep3DDuringCrossfade] = useState(false);
  const [measuredLetterRect, setMeasuredLetterRect] = useState<MeasuredLetterRect | null>(null);

  const passInputRef = useRef<HTMLInputElement | null>(null);
  const sealActionBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const letterSheetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    void ensureXingkaiFontLoaded();
  }, []);

  // 门禁与关闭态重置所有拆封及交接临时状态
  useEffect(() => {
    if (giftCardStage === 'passphrase') {
      setPassInput('');
      setPassError('');
      setHandoffOpacity(0);
      setKeep3DDuringCrossfade(false);
      window.setTimeout(() => passInputRef.current?.focus(), 60);
    } else if (giftCardStage === 'closed') {
      envelopeFoley.cancelScheduled();
      setPassInput('');
      setPassError('');
      setHandoffOpacity(0);
      setKeep3DDuringCrossfade(false);
    } else if (giftCardStage === 'envelope' || giftCardStage === 'transitioning') {
      setHandoffOpacity(0);
      setKeep3DDuringCrossfade(false);
    }
  }, [giftCardStage]);

  // 凝结完成约 4 秒后浮现莲花火漆微标与提示，8 秒后提示语淡出仅保留微光火漆永久常驻
  useEffect(() => {
    if (!activeGift || introPhase !== 'done' || giftCardStage !== 'closed') {
      return;
    }
    if (appMode === 'studio') {
      setGiftClueState('full');
      return;
    }
    if (giftClueState !== 'hidden') {
      return;
    }
    const showTimer = window.setTimeout(() => {
      setGiftClueState('full');
    }, 4000);
    return () => window.clearTimeout(showTimer);
  }, [activeGift, appMode, giftCardStage, giftClueState, introPhase, setGiftClueState]);

  useEffect(() => {
    if (appMode !== 'gift' || giftClueState !== 'full' || giftCardStage !== 'closed') {
      return;
    }
    const fadeTimer = window.setTimeout(() => {
      setGiftClueState('seal_only');
    }, 8000);
    return () => window.clearTimeout(fadeTimer);
  }, [appMode, giftCardStage, giftClueState, setGiftClueState]);

  // transitioning -> envelope 柔焦过渡；reducedMotion 模式下点击拆封直接克制淡入信笺
  useEffect(() => {
    if (giftCardStage === 'transitioning') {
      const t = window.setTimeout(() => setGiftCardStage('envelope'), reducedMotion ? 60 : 420);
      return () => window.clearTimeout(t);
    }
    if (reducedMotion && giftCardStage === 'unsealing') {
      const t = window.setTimeout(() => {
        setHandoffOpacity(1);
        setGiftCardStage('letter');
      }, 160);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [giftCardStage, reducedMotion, setGiftCardStage]);

  // 键盘焦点管理与 Esc 随时安全中断并释放 3D 资源
  useEffect(() => {
    if (giftCardStage === 'envelope') {
      sealActionBtnRef.current?.focus();
    } else if (giftCardStage === 'letter') {
      closeButtonRef.current?.focus();
    }
  }, [giftCardStage]);

  useEffect(() => {
    if (giftCardStage === 'closed') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        envelopeFoley.cancelScheduled();
        closeGiftCard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeGiftCard, giftCardStage]);

  // 传动透视探索时浮现表背蚀刻铭文
  useEffect(() => {
    if (giftEngravingSeq === 0 || !activeGift?.engraving) return;
    setEngravingVisible(true);
    const t = window.setTimeout(() => setEngravingVisible(false), 5200);
    return () => window.clearTimeout(t);
  }, [activeGift?.engraving, giftEngravingSeq]);

  // 暗号通过后实时测量目标 DOM 信笺的精确像素矩形，供 3D 展纸终态做亚像素 1:1 投影锁定
  const isPostUnlockStage =
    giftCardStage === 'transitioning' ||
    giftCardStage === 'envelope' ||
    giftCardStage === 'unsealing' ||
    giftCardStage === 'flapping' ||
    giftCardStage === 'extracting' ||
    giftCardStage === 'letter';

  const measureDomLetter = useCallback(() => {
    const el = letterSheetRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    setMeasuredLetterRect((prev) => {
      const next: MeasuredLetterRect = {
        width: rect.width,
        height: rect.height,
        centerX: rect.left + rect.width * 0.5,
        centerY: rect.top + rect.height * 0.5,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
      };
      if (
        prev &&
        Math.abs(prev.width - next.width) < 0.5 &&
        Math.abs(prev.height - next.height) < 0.5 &&
        Math.abs(prev.centerX - next.centerX) < 0.5 &&
        Math.abs(prev.centerY - next.centerY) < 0.5 &&
        prev.viewportW === next.viewportW &&
        prev.viewportH === next.viewportH
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    if (!isPostUnlockStage) return;
    measureDomLetter();
    const el = letterSheetRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measureDomLetter()) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', measureDomLetter);
    void ensureXingkaiFontLoaded().then(() => measureDomLetter());
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureDomLetter);
    };
  }, [
    activeGift?.dateText,
    activeGift?.letterBody,
    activeGift?.letterTitle,
    activeGift?.signature,
    isPostUnlockStage,
    measureDomLetter,
  ]);

  // 手动输入暗号：严格调用与语音一致的 matchGiftPassphrase 验证逻辑
  const handlePassphraseSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!activeGift || giftCardStage !== 'passphrase') return;
      const trimmed = passInput.trim();
      if (!trimmed) {
        setPassError('请先输入暗号再轻触开启');
        setShakeSeq((n) => n + 1);
        passInputRef.current?.focus();
        return;
      }
      const matched = matchGiftPassphrase([trimmed], activeGift.passphrase);
      if (!matched) {
        setPassError('暗号未契合，再试一次吧');
        setShakeSeq((n) => n + 1);
        passInputRef.current?.focus();
        passInputRef.current?.select();
        return;
      }
      setPassError('');
      unlockGiftCard('manual');
    },
    [activeGift, giftCardStage, passInput, unlockGiftCard],
  );

  // 点击火漆或底部启封按钮：严格幂等防重入
  const handleTriggerBreakSeal = useCallback(() => {
    if (giftCardStage !== 'envelope') return;
    setGiftCardStage('unsealing');
  }, [giftCardStage, setGiftCardStage]);

  const handleStageMilestone = useCallback(
    (next: GiftCardStage) => {
      if (next === 'letter') {
        setKeep3DDuringCrossfade(true);
      }
      setGiftCardStage(next);
    },
    [setGiftCardStage],
  );

  const handleHandoffComplete = useCallback(() => {
    // 待 DOM 信笺完全不透明稳定一帧后立即卸载 3D Canvas，彻底 dispose 全部 GPU 资源
    window.setTimeout(() => {
      setKeep3DDuringCrossfade(false);
    }, 90);
  }, []);

  const handleReturnMain = useCallback(() => {
    window.location.hash = '';
  }, []);

  if (giftError) {
    return (
      <div className="gift-error-backdrop" role="alertdialog" aria-modal="true" aria-label="赠礼链接无效">
        <div className="gift-error-card">
          <div className="gift-error-badge">BLOSSOM · 专属赠礼</div>
          <h2 className="gift-error-title">这份赠礼链接无法打开</h2>
          <p className="gift-error-desc">{giftError}</p>
          <button type="button" className="gift-primary-btn" onClick={handleReturnMain}>
            返回原版 Blossom
          </button>
        </div>
      </div>
    );
  }

  if (!activeGift) return null;

  const showSealDock =
    introPhase === 'done' &&
    giftCardStage === 'closed' &&
    !pureView &&
    giftClueState !== 'hidden';

  const is3DEnvelopeStage =
    !reducedMotion &&
    (giftCardStage === 'transitioning' ||
      giftCardStage === 'envelope' ||
      giftCardStage === 'unsealing' ||
      giftCardStage === 'flapping' ||
      giftCardStage === 'extracting' ||
      (giftCardStage === 'letter' && keep3DDuringCrossfade));

  const isReducedEnvelopePrompt =
    reducedMotion && (giftCardStage === 'envelope' || giftCardStage === 'unsealing');

  const hasBody = activeGift.letterBody.trim().length > 0;
  const isListeningVoice = voicePhase === 'listening' || voicePhase === 'permission';
  const letterInteractive = giftCardStage === 'letter';
  const effectiveLetterOpacity = letterInteractive ? 1 : handoffOpacity;

  return (
    <>
      {/* 共享宣纸有机纤维纹理滤镜（供 DOM 行楷信笺层渲染细腻宣纸质感） */}
      <svg className="gift-svg-defs" width="0" height="0" aria-hidden="true">
        <defs>
          <filter id="blossom-xuan-grain" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" seed="7" result="noise" />
            <feColorMatrix
              type="matrix"
              values="0 0 0 0 0.52  0 0 0 0 0.41  0 0 0 0 0.26  0 0 0 0.055 0"
              in="noise"
              result="paperFiber"
            />
            <feComposite in="paperFiber" in2="SourceGraphic" operator="in" />
          </filter>
        </defs>
      </svg>

      {/* 表背激光蚀刻风格隐藏铭文彩蛋 */}
      {engravingVisible && activeGift.engraving && giftCardStage === 'closed' && (
        <div className="gift-engraving-plaque" aria-live="polite">
          <span className="gift-engraving-line" />
          <span className="gift-engraving-text">{activeGift.engraving}</span>
          <span className="gift-engraving-line" />
        </div>
      )}

      {/* 底部中央莲花火漆微标入口（永久常驻；点击必先进入暗号验证，绝不跳过） */}
      {showSealDock && (
        <div
          className={`gift-seal-dock ${giftClueState === 'full' ? 'with-clue' : 'seal-only'} ${
            appMode === 'studio' ? 'in-studio' : ''
          }`}
        >
          <button
            type="button"
            className="gift-seal-trigger"
            onClick={() => openPassphraseGate()}
            aria-label={activeGift.clueText || '输入暗号解锁专属彩蛋'}
            title={activeGift.clueText}
          >
            <span className="gift-seal-medallion" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                <path
                  d="M12 3.4c1.6 2.5 2.4 4.8 2.4 6.9 0 2.1-1.1 3.9-2.4 5.1-1.3-1.2-2.4-3-2.4-5.1 0-2.1.8-4.4 2.4-6.9Z"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinejoin="round"
                />
                <path
                  d="M5.2 9.2c2.8.5 5 1.8 6.3 3.7-1.9 1.6-4.2 2-6.5 1.1-.4-1.6-.3-3.2.2-4.8Zm13.6 0c-2.8.5-5 1.8-6.3 3.7 1.9 1.6 4.2 2 6.5 1.1.4-1.6.3-3.2-.2-4.8Z"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                />
                <path d="M7.8 18.2h8.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </span>
            {giftClueState === 'full' && activeGift.clueText && (
              <span className="gift-seal-clue">{activeGift.clueText}</span>
            )}
          </button>
        </div>
      )}

      {/* 严格暗号门禁 + 实时 3D PBR 高定信封拆封舞台 + 宣纸行楷信笺 */}
      {giftCardStage !== 'closed' && (
        <div
          className={`gift-modal-backdrop stage-${giftCardStage} ${reducedMotion ? 'reduced' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={giftCardStage === 'passphrase' ? '输入专属暗号' : '专属礼品卡与信笺'}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {/* 阶段 0：严格暗号门禁弹层（验证通过前零信封、零信笺 DOM 渲染！） */}
          {giftCardStage === 'passphrase' && (
            <form
              key={`gate-${shakeSeq}`}
              className={`gift-passphrase-card ${shakeSeq > 0 ? 'is-shaking' : ''}`}
              onSubmit={handlePassphraseSubmit}
            >
              <div className="gift-passphrase-crest" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
                  <path
                    d="M16 5.2c2.1 3.3 3.2 6.4 3.2 9.2 0 2.8-1.4 5.1-3.2 6.7-1.8-1.6-3.2-3.9-3.2-6.7 0-2.8 1.1-5.9 3.2-9.2Z"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M6.8 12.6c3.8.6 6.8 2.4 8.6 5-2.6 2.1-5.7 2.7-8.9 1.5-.5-2.2-.4-4.4.3-6.5Zm18.4 0c-3.8.6-6.8 2.4-8.6 5 2.6 2.1 5.7 2.7 8.9 1.5.5-2.2.4-4.4-.3-6.5Z"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinejoin="round"
                  />
                  <path d="M10.5 24.4h11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              </div>
              <div className="gift-passphrase-kicker">BLOSSOM · 暗号启封</div>
              <h2 className="gift-passphrase-title">请对上专属暗号</h2>
              <p className="gift-passphrase-sub">
                说出或输入约定好的暗号即可开启信封，可随时重试
              </p>

              <div className="gift-passphrase-input-row">
                <input
                  ref={passInputRef}
                  type="text"
                  className="gift-passphrase-input"
                  value={passInput}
                  onChange={(e) => {
                    setPassInput(e.target.value);
                    if (passError) setPassError('');
                  }}
                  placeholder="请输入暗号…"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="专属暗号输入框"
                />
                <button type="submit" className="gift-passphrase-submit">
                  核对启封
                </button>
              </div>

              <div className="gift-passphrase-feedback" role="status" aria-live="polite">
                {passError ? (
                  <span className="gift-passphrase-err">{passError}</span>
                ) : isListeningVoice ? (
                  <span className="gift-passphrase-listening">正在聆听，请直接说出暗号…</span>
                ) : null}
              </div>

              <div className="gift-passphrase-actions">
                {voiceControl?.supported && (
                  <button
                    type="button"
                    className={`gift-passphrase-voice-btn ${isListeningVoice ? 'active' : ''}`}
                    onClick={() => voiceControl.toggle()}
                  >
                    {isListeningVoice ? '停止语音聆听' : '改用语音说暗号'}
                  </button>
                )}
                <button type="button" className="gift-ghost-close" onClick={closeGiftCard}>
                  先继续赏花
                </button>
              </div>
            </form>
          )}

          {/* 阶段 1–4：实时 3D PBR 博物馆级高定拆封舞台（仅在暗号验证通过后挂载） */}
          {is3DEnvelopeStage && (
            <div className={`gift-3d-stage-shell phase-${giftCardStage}`}>
              <Suspense fallback={null}>
                <CoutureEnvelopeStage
                  gift={activeGift}
                  stage={giftCardStage}
                  measuredLetterRect={measuredLetterRect}
                  domLetterEl={letterSheetRef.current}
                  onStageMilestone={handleStageMilestone}
                  onHandoffBlend={setHandoffOpacity}
                  onHandoffComplete={handleHandoffComplete}
                />
              </Suspense>

              {/* 底部克制仪式提示与无障碍大触控启封入口（交接期丝滑渐隐，零突兀跳失） */}
              {giftCardStage !== 'letter' && handoffOpacity < 0.95 && (
                <div
                  className="gift-3d-hud-footer"
                  style={{
                    opacity: Math.max(0, 1 - handoffOpacity * 1.6),
                    pointerEvents: handoffOpacity > 0.05 ? 'none' : 'auto',
                  }}
                >
                  {giftCardStage === 'envelope' ? (
                    <>
                      <button
                        ref={sealActionBtnRef}
                        type="button"
                        className="gift-unseal-pill-btn"
                        onClick={handleTriggerBreakSeal}
                        aria-label="轻触火漆开启信封"
                      >
                        <span className="gift-unseal-dot" aria-hidden="true" />
                        <span>轻触朱红火漆启封</span>
                      </button>
                      <button type="button" className="gift-ghost-close" onClick={closeGiftCard}>
                        暂不拆封
                      </button>
                    </>
                  ) : (
                    <p className="gift-envelope-caption" aria-live="polite">
                      {giftCardStage === 'transitioning'
                        ? '呈递信函…'
                        : giftCardStage === 'unsealing'
                          ? '解封火漆…'
                          : giftCardStage === 'flapping'
                            ? '启封展衬…'
                            : '展信呈阅…'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* prefers-reduced-motion 无障碍克制静态启封面板 */}
          {isReducedEnvelopePrompt && (
            <div className="gift-reduced-envelope-card">
              <div className="gift-passphrase-kicker">BLOSSOM · ATELIER</div>
              <h2 className="gift-passphrase-title">专属信函已呈递</h2>
              <p className="gift-passphrase-sub">已为你启用舒适减动效模式，轻触即可展开阅读</p>
              <div className="gift-passphrase-actions">
                <button
                  ref={sealActionBtnRef}
                  type="button"
                  className="gift-primary-btn"
                  onClick={handleTriggerBreakSeal}
                >
                  开启信笺
                </button>
                <button type="button" className="gift-ghost-close" onClick={closeGiftCard}>
                  暂不拆封
                </button>
              </div>
            </div>
          )}

          {/* 阶段 5：温润宣纸高级行楷信笺（解锁后静默就位供 3D 亚像素对齐测量，交接瞬间零位移平滑显影） */}
          {isPostUnlockStage && (
            <article
              ref={letterSheetRef}
              aria-hidden={!letterInteractive}
              style={{
                opacity: effectiveLetterOpacity,
                pointerEvents: letterInteractive ? 'auto' : 'none',
              }}
              className={`gift-letter-sheet ${hasBody ? 'has-body' : 'minimal-title'} ${
                letterInteractive ? 'is-active' : 'is-handoff-measuring'
              }`}
            >
              <div className="gift-letter-paper-grain" aria-hidden="true" />
              <div className="gift-letter-inner-border" aria-hidden="true" />
              <div className="gift-letter-corner tl" aria-hidden="true" />
              <div className="gift-letter-corner tr" aria-hidden="true" />
              <div className="gift-letter-corner bl" aria-hidden="true" />
              <div className="gift-letter-corner br" aria-hidden="true" />

              <div className="gift-letter-content">
                <h1 className="gift-letter-title">{activeGift.letterTitle}</h1>
                {hasBody && <p className="gift-letter-body">{activeGift.letterBody}</p>}
              </div>

              {(activeGift.signature || activeGift.dateText) && (
                <footer className="gift-letter-footer">
                  <div className="gift-letter-meta">
                    {activeGift.signature && <span className="gift-letter-signature">{activeGift.signature}</span>}
                    {activeGift.dateText && <span className="gift-letter-date">{activeGift.dateText}</span>}
                  </div>
                  <span className="gift-letter-chop" aria-hidden="true">
                    <span>莲</span>
                    <span>印</span>
                  </span>
                </footer>
              )}

              <div className="gift-letter-actions">
                <button
                  ref={closeButtonRef}
                  type="button"
                  tabIndex={letterInteractive ? 0 : -1}
                  className="gift-letter-close-btn"
                  onClick={closeGiftCard}
                >
                  收起信笺，继续赏花
                </button>
              </div>
            </article>
          )}
        </div>
      )}
    </>
  );
}
