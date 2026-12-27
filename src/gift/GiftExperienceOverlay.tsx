import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlossomStore } from '../store/useBlossomStore';
import { soundEngine } from '../utils/soundEngine';
import { ensureXingkaiFontLoaded } from './giftFontLoader';

/**
 * 个性化数字赠礼收礼与彩蛋交互层（按需懒加载，原版主站零开销）：
 * 1) 损坏链接克制降级提示
 * 2) 凝结后 4s 浮现底部中央微光莲花火漆入口 + 提示文案（8s 后提示淡出，火漆常驻）
 * 3) 探索机械结构时浮现高级钟表表背蚀刻风铭文
 * 4) 四阶段高奢礼品卡拆封与行楷信笺（柔焦退景 → 鎏金信封待点火漆 → 3D 掀封抽信 → 宣纸行楷信笺）
 */
export function GiftExperienceOverlay() {
  const appMode = useBlossomStore((s) => s.appMode);
  const activeGift = useBlossomStore((s) => s.activeGift);
  const giftError = useBlossomStore((s) => s.giftError);
  const introPhase = useBlossomStore((s) => s.introPhase);
  const giftCardStage = useBlossomStore((s) => s.giftCardStage);
  const giftClueState = useBlossomStore((s) => s.giftClueState);
  const giftEngravingSeq = useBlossomStore((s) => s.giftEngravingSeq);
  const reducedMotion = useBlossomStore((s) => s.reducedMotion);
  const pureView = useBlossomStore((s) => s.pureView);

  const triggerGiftCard = useBlossomStore((s) => s.triggerGiftCard);
  const setGiftCardStage = useBlossomStore((s) => s.setGiftCardStage);
  const closeGiftCard = useBlossomStore((s) => s.closeGiftCard);
  const setGiftClueState = useBlossomStore((s) => s.setGiftClueState);

  const [engravingVisible, setEngravingVisible] = useState(false);
  const sealButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // 按需加载合法开源行楷字体（仅在收礼或工坊模式挂载时触发）
  useEffect(() => {
    void ensureXingkaiFontLoaded();
  }, []);

  // 凝结完成约 4 秒后浮现莲花火漆微标与提示，8 秒后提示语淡出仅保留微光火漆常驻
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

  // 礼品卡四阶段状态机定时推进（所有定时器严格清理，杜绝泄漏与重入冲突）
  useEffect(() => {
    if (giftCardStage === 'transitioning') {
      const t = window.setTimeout(() => {
        setGiftCardStage('envelope');
      }, reducedMotion ? 80 : 600);
      return () => window.clearTimeout(t);
    }
    if (giftCardStage === 'opening') {
      const t = window.setTimeout(() => {
        setGiftCardStage('letter');
      }, reducedMotion ? 120 : 1180);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [giftCardStage, reducedMotion, setGiftCardStage]);

  // 键盘焦点管理（打开信封/信笺时自动聚焦，Esc 随时收起）
  useEffect(() => {
    if (giftCardStage === 'envelope') {
      sealButtonRef.current?.focus();
    } else if (giftCardStage === 'letter') {
      closeButtonRef.current?.focus();
    }
  }, [giftCardStage]);

  useEffect(() => {
    if (giftCardStage === 'closed') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeGiftCard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeGiftCard, giftCardStage]);

  // 探索机械结构（传动透视/谐振）时短暂浮现高级钟表表背蚀刻铭文
  useEffect(() => {
    if (giftEngravingSeq === 0 || !activeGift?.engraving) return;
    setEngravingVisible(true);
    const t = window.setTimeout(() => setEngravingVisible(false), 5200);
    return () => window.clearTimeout(t);
  }, [activeGift?.engraving, giftEngravingSeq]);

  const handleBreakSeal = useCallback(() => {
    if (giftCardStage !== 'envelope') return;
    soundEngine.playEscapementTick(0.9, true);
    setGiftCardStage('opening');
  }, [giftCardStage, setGiftCardStage]);

  const handleReturnMain = useCallback(() => {
    window.location.hash = '';
  }, []);

  // 1. 损坏或不支持的赠礼链接：克制清晰的错误提示，绝不静默加载其他礼物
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

  const hasBody = activeGift.letterBody.trim().length > 0;

  return (
    <>
      {/* 2. 表背激光蚀刻风格隐藏铭文彩蛋 */}
      {engravingVisible && activeGift.engraving && giftCardStage === 'closed' && (
        <div className="gift-engraving-plaque" aria-live="polite">
          <span className="gift-engraving-line" />
          <span className="gift-engraving-text">{activeGift.engraving}</span>
          <span className="gift-engraving-line" />
        </div>
      )}

      {/* 3. 底部中央莲花火漆微标入口 + 8 秒克制幽默提示（触控 100% 兜底） */}
      {showSealDock && (
        <div
          className={`gift-seal-dock ${giftClueState === 'full' ? 'with-clue' : 'seal-only'} ${
            appMode === 'studio' ? 'in-studio' : ''
          }`}
        >
          <button
            type="button"
            className="gift-seal-trigger"
            onClick={() => triggerGiftCard()}
            aria-label={activeGift.clueText || '开启专属彩蛋信笺'}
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

      {/* 4. 四阶段高奢礼品卡拆封与宣纸行楷信笺 */}
      {giftCardStage !== 'closed' && (
        <div
          className={`gift-modal-backdrop stage-${giftCardStage} ${reducedMotion ? 'reduced' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label="专属礼品卡与信笺"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {/* 阶段 2 & 3：深空黑曜鎏金信封 + 3D 掀封抽信动效 */}
          {(giftCardStage === 'envelope' || giftCardStage === 'opening') && (
            <div className={`gift-envelope-scene ${giftCardStage === 'opening' ? 'is-opening' : ''}`}>
              <div className="gift-envelope-aura" aria-hidden="true" />
              <div className="gift-envelope">
                <div className="gift-envelope-inner-glow" aria-hidden="true" />
                <div className="gift-envelope-peek-sheet" aria-hidden="true">
                  <span className="gift-peek-title">{activeGift.letterTitle}</span>
                </div>
                <div className="gift-envelope-body">
                  <div className="gift-envelope-frame" />
                  <div className="gift-envelope-monogram">BLOSSOM · RELIQUARY</div>
                </div>
                <div className="gift-envelope-flap" aria-hidden="true">
                  <div className="gift-envelope-flap-face" />
                </div>
                <button
                  ref={sealButtonRef}
                  type="button"
                  className="gift-wax-seal-btn"
                  onClick={handleBreakSeal}
                  disabled={giftCardStage === 'opening'}
                  aria-label="轻触火漆开启信封"
                >
                  <span className="gift-wax-seal-ring" />
                  <svg viewBox="0 0 32 32" width="26" height="26" fill="none" aria-hidden="true">
                    <path
                      d="M16 5.2c2.1 3.3 3.2 6.4 3.2 9.2 0 2.8-1.4 5.1-3.2 6.7-1.8-1.6-3.2-3.9-3.2-6.7 0-2.8 1.1-5.9 3.2-9.2Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M6.8 12.6c3.8.6 6.8 2.4 8.6 5-2.6 2.1-5.7 2.7-8.9 1.5-.5-2.2-.4-4.4.3-6.5Zm18.4 0c-3.8.6-6.8 2.4-8.6 5 2.6 2.1 5.7 2.7 8.9 1.5.5-2.2.4-4.4-.3-6.5Z"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                    />
                    <path d="M10.5 24.4h11" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <p className="gift-envelope-caption">
                {giftCardStage === 'opening' ? '正在启封…' : '轻触火漆开启'}
              </p>
              <button
                type="button"
                className="gift-ghost-close"
                onClick={closeGiftCard}
              >
                暂不拆封
              </button>
            </div>
          )}

          {/* 阶段 4：温润宣纸高级行楷信笺 */}
          {giftCardStage === 'letter' && (
            <article className={`gift-letter-sheet ${hasBody ? 'has-body' : 'minimal-title'}`}>
              <div className="gift-letter-inner-border" aria-hidden="true" />
              <div className="gift-letter-corner tl" aria-hidden="true" />
              <div className="gift-letter-corner tr" aria-hidden="true" />
              <div className="gift-letter-corner bl" aria-hidden="true" />
              <div className="gift-letter-corner br" aria-hidden="true" />

              <div className="gift-letter-content">
                <h1 className="gift-letter-title">{activeGift.letterTitle}</h1>
                {hasBody && <p className="gift-letter-body">{activeGift.letterBody}</p>}
              </div>

              <footer className="gift-letter-footer">
                <div className="gift-letter-meta">
                  <span className="gift-letter-signature">{activeGift.signature}</span>
                  {activeGift.dateText && <span className="gift-letter-date">{activeGift.dateText}</span>}
                </div>
                <span className="gift-letter-chop" aria-hidden="true">
                  莲印
                </span>
              </footer>

              <div className="gift-letter-actions">
                <button
                  ref={closeButtonRef}
                  type="button"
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
