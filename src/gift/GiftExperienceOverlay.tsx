import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useBlossomStore } from '../store/useBlossomStore';
import { soundEngine } from '../utils/soundEngine';
import type { VoiceControlHandle } from '../voice/useVoiceControl';
import { matchGiftPassphrase } from '../voice/voiceCommands';
import { ensureXingkaiFontLoaded } from './giftFontLoader';

interface GiftExperienceOverlayProps {
  voiceControl?: VoiceControlHandle;
}

/**
 * 个性化数字赠礼收礼与彩蛋交互层（按需懒加载，原版主站零开销）：
 * 1) 损坏链接克制降级提示
 * 2) 凝结后 4s 浮现底部中央微光莲花火漆入口 + 提示文案（8s 后提示淡出，火漆永久常驻）
 * 3) 严格暗号门禁（语音与手动输入共用同一验证逻辑，未通过前绝不渲染信封/信笺，错输无限重试）
 * 4) 古朴高定四段式真实物理拆封动画：
 *    envelope（静候轻触火漆）→ unsealing（火漆按压微裂剥离）→ flapping（V型双面盖板3D翻启露衬）
 *    → extracting（宣纸信笺自前袋遮挡内真实向上抽出，空信封下沉退景）→ letter（宣纸行楷信笺）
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

  const passInputRef = useRef<HTMLInputElement | null>(null);
  const sealButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // 按需加载合法开源行楷字体（仅在收礼或工坊模式挂载时触发）
  useEffect(() => {
    void ensureXingkaiFontLoaded();
  }, []);

  // 每次进入/退出门禁时重置输入状态，避免残留
  useEffect(() => {
    if (giftCardStage === 'passphrase') {
      setPassInput('');
      setPassError('');
      window.setTimeout(() => passInputRef.current?.focus(), 60);
    } else if (giftCardStage === 'closed') {
      setPassInput('');
      setPassError('');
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

  // 统一时间轴状态机推进（严格清理定时器，防止快速点击重叠或中断后状态失锁）
  useEffect(() => {
    if (giftCardStage === 'transitioning') {
      const t = window.setTimeout(
        () => setGiftCardStage('envelope'),
        reducedMotion ? 80 : 540,
      );
      return () => window.clearTimeout(t);
    }
    if (giftCardStage === 'unsealing') {
      const t = window.setTimeout(
        () => setGiftCardStage('flapping'),
        reducedMotion ? 70 : 560,
      );
      return () => window.clearTimeout(t);
    }
    if (giftCardStage === 'flapping') {
      const t = window.setTimeout(
        () => setGiftCardStage('extracting'),
        reducedMotion ? 90 : 860,
      );
      return () => window.clearTimeout(t);
    }
    if (giftCardStage === 'extracting') {
      const t = window.setTimeout(
        () => setGiftCardStage('letter'),
        reducedMotion ? 90 : 1240,
      );
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [giftCardStage, reducedMotion, setGiftCardStage]);

  // 键盘焦点管理与 Esc 随时安全关闭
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

  // 探索机械结构（传动透视）时短暂浮现表背蚀刻铭文
  useEffect(() => {
    if (giftEngravingSeq === 0 || !activeGift?.engraving) return;
    setEngravingVisible(true);
    const t = window.setTimeout(() => setEngravingVisible(false), 5200);
    return () => window.clearTimeout(t);
  }, [activeGift?.engraving, giftEngravingSeq]);

  // 手动输入暗号：严格调用与语音完全一致的 matchGiftPassphrase 验证逻辑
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

  // 点击火漆：严格幂等，仅在 envelope 静候态触发一次解封拆蜡
  const handleBreakSeal = useCallback(() => {
    if (giftCardStage !== 'envelope') return;
    soundEngine.playEscapementTick(0.95, true);
    setGiftCardStage('unsealing');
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

  const isEnvelopeStage =
    giftCardStage === 'envelope' ||
    giftCardStage === 'unsealing' ||
    giftCardStage === 'flapping' ||
    giftCardStage === 'extracting';

  const hasBody = activeGift.letterBody.trim().length > 0;
  const isListeningVoice = voicePhase === 'listening' || voicePhase === 'permission';

  return (
    <>
      {/* 共享程序化手工棉纸与宣纸纤维滤镜（零外部图片依赖） */}
      <svg className="gift-svg-defs" width="0" height="0" aria-hidden="true">
        <defs>
          <filter id="blossom-cotton-grain" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.88" numOctaves="4" seed="11" result="noise" />
            <feColorMatrix
              type="matrix"
              values="0 0 0 0 0.86  0 0 0 0 0.72  0 0 0 0 0.48  0 0 0 0.085 0"
              in="noise"
              result="warmGrain"
            />
            <feComposite in="warmGrain" in2="SourceGraphic" operator="in" />
          </filter>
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

      {/* 2. 表背激光蚀刻风格隐藏铭文彩蛋 */}
      {engravingVisible && activeGift.engraving && giftCardStage === 'closed' && (
        <div className="gift-engraving-plaque" aria-live="polite">
          <span className="gift-engraving-line" />
          <span className="gift-engraving-text">{activeGift.engraving}</span>
          <span className="gift-engraving-line" />
        </div>
      )}

      {/* 3. 底部中央莲花火漆微标入口（永久常驻；点击进入暗号验证，绝不跳过暗号直接开封） */}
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

      {/* 4. 严格暗号门禁 + 古朴高定四段式拆封与宣纸行楷信笺 */}
      {giftCardStage !== 'closed' && (
        <div
          className={`gift-modal-backdrop stage-${giftCardStage} ${reducedMotion ? 'reduced' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={giftCardStage === 'passphrase' ? '输入专属暗号' : '专属礼品卡与信笺'}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {/* 阶段 0：严格暗号门禁弹层（验证通过前不渲染任何信封或信笺 DOM） */}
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
                <button
                  type="button"
                  className="gift-ghost-close"
                  onClick={closeGiftCard}
                >
                  先继续赏花
                </button>
              </div>
            </form>
          )}

          {/* 阶段 1–4：古朴高定信封真实物理拆封（仅在暗号验证通过后渲染） */}
          {isEnvelopeStage && (
            <div className={`gift-couture-stage phase-${giftCardStage}`}>
              <div className="gift-couture-aura" aria-hidden="true" />

              <div className="gift-couture-envelope">
                {/* 1. 信封后壁与暗金丝绸内衬 */}
                <div className="env-back-wall" aria-hidden="true">
                  <div className="env-silk-lining" />
                  <div className="env-cavity-depth" />
                </div>

                {/* 2. 信封内袋槽：信笺初始深藏其内，被前袋壁真实遮挡，抽笺阶段向上平滑抽出 */}
                <div className="env-letter-slot" aria-hidden="true">
                  <div className="env-letter-card">
                    <div className="env-letter-card-grain" />
                    <div className="env-letter-card-frame" />
                    <span className="env-letter-card-title">{activeGift.letterTitle}</span>
                    <span className="env-letter-card-sig">{activeGift.signature}</span>
                  </div>
                </div>

                {/* 3. 前袋物理叠层：左右折耳 + 底部三角兜 + 压凹烫金细框 + 真实折痕明暗 */}
                <div className="env-front-pocket" aria-hidden="true">
                  <div className="env-paper-grain" />
                  <div className="env-wing-left" />
                  <div className="env-wing-right" />
                  <div className="env-bottom-gusset" />
                  <svg className="env-crease-lines" viewBox="0 0 420 270" preserveAspectRatio="none">
                    {/* 左右折耳内阴影与压痕 */}
                    <path d="M0 0 L196 142 L0 270" fill="none" stroke="rgba(232,196,136,0.22)" strokeWidth="1" />
                    <path d="M420 0 L224 142 L420 270" fill="none" stroke="rgba(232,196,136,0.22)" strokeWidth="1" />
                    {/* 底部三角兜压凹金线 */}
                    <path
                      d="M0 270 L192 132 Q210 119 228 132 L420 270"
                      fill="none"
                      stroke="rgba(238,204,146,0.34)"
                      strokeWidth="1.15"
                    />
                    <path
                      d="M14 256 L195 142 Q210 132 225 142 L406 256"
                      fill="none"
                      stroke="rgba(238,204,146,0.16)"
                      strokeWidth="0.8"
                    />
                  </svg>
                  <div className="env-foil-border" />
                  <div className="env-atelier-mark">BLOSSOM · ATELIER</div>
                </div>

                {/* 4. 真实双面 3D V型尖角上盖（正面暗曜棉纸，背面香槟暗金丝绸内衬，90° 过折零闪烁） */}
                <div className="env-flap-hinge" aria-hidden="true">
                  <div className="env-flap-shadow" />
                  <div className="env-flap-front">
                    <div className="env-flap-grain" />
                    <svg className="env-flap-trim" viewBox="0 0 420 165" preserveAspectRatio="none">
                      <path
                        d="M2 1 L210 158 L418 1"
                        fill="none"
                        stroke="rgba(238,204,146,0.44)"
                        strokeWidth="1.3"
                      />
                      <path
                        d="M18 9 L210 144 L402 9"
                        fill="none"
                        stroke="rgba(238,204,146,0.18)"
                        strokeWidth="0.85"
                      />
                    </svg>
                  </div>
                  <div className="env-flap-back">
                    <div className="env-flap-back-weave" />
                    <svg className="env-flap-trim" viewBox="0 0 420 165" preserveAspectRatio="none">
                      <path
                        d="M10 4 L210 152 L410 4"
                        fill="none"
                        stroke="rgba(242,212,158,0.38)"
                        strokeWidth="1"
                      />
                    </svg>
                  </div>
                </div>

                {/* 5. 手工浇筑不规则朱红鎏金莲花火漆印（独立点击解封，含微裂纹与克制暖金光缝） */}
                <button
                  ref={sealButtonRef}
                  type="button"
                  className="env-wax-seal"
                  onClick={handleBreakSeal}
                  disabled={giftCardStage !== 'envelope'}
                  aria-label="轻触火漆开启信封"
                >
                  <svg className="env-wax-blob" viewBox="0 0 88 88" aria-hidden="true">
                    <defs>
                      <radialGradient id="waxCrimson" cx="34%" cy="28%" r="68%">
                        <stop offset="0%" stopColor="#b93e2e" />
                        <stop offset="46%" stopColor="#89231b" />
                        <stop offset="82%" stopColor="#5d1410" />
                        <stop offset="100%" stopColor="#3d0b09" />
                      </radialGradient>
                      <radialGradient id="waxRimHighlight" cx="30%" cy="24%" r="70%">
                        <stop offset="0%" stopColor="#f3d49b" stopOpacity="0.65" />
                        <stop offset="45%" stopColor="#c9924d" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#3a0a08" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    {/* 不规则手工浇筑蜡饼外缘 */}
                    <path
                      d="M44 6 C53 5, 62 9, 69 15 C76 21, 82 30, 82 40 C83 50, 79 60, 72 68 C65 76, 55 82, 44 82 C33 82, 23 78, 16 70 C9 62, 5 52, 6 41 C7 30, 12 20, 20 13 C27 7, 35 6, 44 6 Z"
                      fill="url(#waxCrimson)"
                      stroke="rgba(240, 198, 134, 0.34)"
                      strokeWidth="1.1"
                    />
                    {/* 压印隆起内圈 */}
                    <circle
                      cx="44"
                      cy="44"
                      r="27.5"
                      fill="none"
                      stroke="rgba(48, 8, 6, 0.55)"
                      strokeWidth="2.6"
                    />
                    <circle
                      cx="44"
                      cy="44"
                      r="26"
                      fill="url(#waxRimHighlight)"
                      stroke="rgba(242, 208, 146, 0.52)"
                      strokeWidth="1"
                    />
                    {/* 鎏金立体莲花浮雕 */}
                    <g stroke="#f4d8a4" strokeLinecap="round" strokeLinejoin="round" fill="none">
                      <path
                        d="M44 25.5 C47.2 31.2 49.2 36.4 49.2 41.2 C49.2 46 46.8 50 44 52.8 C41.2 50 38.8 46 38.8 41.2 C38.8 36.4 40.8 31.2 44 25.5 Z"
                        strokeWidth="1.65"
                      />
                      <path
                        d="M28.6 38.2 C35.2 39.4 40.2 42.4 43.2 46.8 C38.8 50.4 33.4 51.4 28 49.4 C27.2 45.6 27.4 41.8 28.6 38.2 Z"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M59.4 38.2 C52.8 39.4 47.8 42.4 44.8 46.8 C49.2 50.4 54.6 51.4 60 49.4 C60.8 45.6 60.6 41.8 59.4 38.2 Z"
                        strokeWidth="1.5"
                      />
                      <path d="M34.5 57.2 H53.5" strokeWidth="1.45" />
                    </g>
                    {/* 解封阶段微裂纹（默认隐藏，unsealing 阶段浮现克制暖金光缝） */}
                    <path
                      className="env-wax-crack"
                      d="M44 12 L42 26 L46 38 L41 52 L45 66 L43 78 M19 42 L33 45 L46 43 L62 47"
                      fill="none"
                      stroke="#ffe6b3"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>

              <p className="gift-envelope-caption">
                {giftCardStage === 'envelope'
                  ? '轻触火漆启封'
                  : giftCardStage === 'unsealing'
                    ? '解封火漆…'
                    : giftCardStage === 'flapping'
                      ? '启封展衬…'
                      : '抽出信笺…'}
              </p>

              {giftCardStage === 'envelope' && (
                <button
                  type="button"
                  className="gift-ghost-close"
                  onClick={closeGiftCard}
                >
                  暂不拆封
                </button>
              )}
            </div>
          )}

          {/* 阶段 5：温润宣纸高级行楷信笺 */}
          {giftCardStage === 'letter' && (
            <article className={`gift-letter-sheet ${hasBody ? 'has-body' : 'minimal-title'}`}>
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
