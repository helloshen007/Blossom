import { useCallback, useEffect, useState } from 'react';
import type { HandControlHandle } from '../gesture/useHandControl';
import { useBlossomStore } from '../store/useBlossomStore';
import {
  MINERAL_THEMES,
  type CameraPresetId,
  type MineralThemeId,
  type PetalDirection,
} from '../types/blossom';
import { soundEngine } from '../utils/soundEngine';
import type { VoiceControlHandle } from '../voice/useVoiceControl';
import { formatPetalTargetLabel } from '../voice/voiceCommands';

const CAMERA_PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: 'crown', label: '全景' },
  { id: 'core', label: '看花心' },
  { id: 'mechanism', label: '看机芯' },
  { id: 'gears', label: '看齿轮' },
  { id: 'escapement', label: '看擒纵' },
  { id: 'screws', label: '看丝杠' },
  { id: 'hydraulics', label: '看液压杆' },
  { id: 'top', label: '俯视' },
  { id: 'low', label: '仰视' },
];

const THEME_ORDER: MineralThemeId[] = ['ocean', 'rose', 'amber'];

const TIER_ROWS: { label: string; ids: number[] }[] = [
  { label: '外层', ids: [0, 1, 2, 3, 4, 5] },
  { label: '中层', ids: [6, 7, 8, 9, 10, 11] },
  { label: '内层', ids: [12, 13, 14, 15, 16, 17] },
];

const FLIGHT_DIRS: { dir: PetalDirection; label: string }[] = [
  { dir: 'up', label: '上' },
  { dir: 'down', label: '下' },
  { dir: 'left', label: '左' },
  { dir: 'right', label: '右' },
  { dir: 'forward', label: '前' },
  { dir: 'backward', label: '后' },
];

export function BlossomHud({
  handControl,
  voiceControl,
}: {
  handControl: HandControlHandle;
  voiceControl: VoiceControlHandle;
}) {
  const appMode = useBlossomStore((s) => s.appMode);
  const giftCardStage = useBlossomStore((s) => s.giftCardStage);
  const giftError = useBlossomStore((s) => s.giftError);
  const introPhase = useBlossomStore((s) => s.introPhase);
  const introWriteReady = useBlossomStore((s) => s.introWriteReady);
  const introMessage = useBlossomStore((s) => s.introMessage);

  const uiOpenness = useBlossomStore((s) => s.uiOpenness);
  const danceMode = useBlossomStore((s) => s.danceMode);
  const theme = useBlossomStore((s) => s.theme);
  const cameraPreset = useBlossomStore((s) => s.cameraPreset);
  const cutaway = useBlossomStore((s) => s.cutaway);
  const soundEnabled = useBlossomStore((s) => s.soundEnabled);
  const pureView = useBlossomStore((s) => s.pureView);
  const cameraPhase = useBlossomStore((s) => s.cameraPhase);
  const cameraMessage = useBlossomStore((s) => s.cameraMessage);
  const handDetected = useBlossomStore((s) => s.handDetected);
  const handOpennessDisplay = useBlossomStore((s) => s.handOpennessDisplay);

  const motionSpeedScale = useBlossomStore((s) => s.motionSpeedScale);
  const disassembled = useBlossomStore((s) => s.disassembled);
  const assemblyLayout = useBlossomStore((s) => s.assemblyLayout);
  const selectedPetal = useBlossomStore((s) => s.selectedPetal);
  const followPetalId = useBlossomStore((s) => s.followPetalId);
  const undoDepth = useBlossomStore((s) => s.undoDepth);

  const voicePhase = useBlossomStore((s) => s.voicePhase);
  const voiceMessage = useBlossomStore((s) => s.voiceMessage);
  const voiceTranscript = useBlossomStore((s) => s.voiceTranscript);
  const voiceActionBadge = useBlossomStore((s) => s.voiceActionBadge);
  const voiceEchoSeq = useBlossomStore((s) => s.voiceEchoSeq);
  const commandDrawerOpen = useBlossomStore((s) => s.commandDrawerOpen);

  const awakenMechanicalFlower = useBlossomStore((s) => s.awakenMechanicalFlower);
  const skipIntro = useBlossomStore((s) => s.skipIntro);
  const replayIntro = useBlossomStore((s) => s.replayIntro);
  const setOpennessUnified = useBlossomStore((s) => s.setOpennessUnified);
  const setDanceMode = useBlossomStore((s) => s.setDanceMode);
  const emergencyStop = useBlossomStore((s) => s.emergencyStop);
  const setTheme = useBlossomStore((s) => s.setTheme);
  const setCameraPreset = useBlossomStore((s) => s.setCameraPreset);
  const resetCameraOrbit = useBlossomStore((s) => s.resetCameraOrbit);
  const setCutaway = useBlossomStore((s) => s.setCutaway);
  const setSoundEnabled = useBlossomStore((s) => s.setSoundEnabled);
  const setPureView = useBlossomStore((s) => s.setPureView);
  const setCommandDrawerOpen = useBlossomStore((s) => s.setCommandDrawerOpen);
  const setMotionSpeedScale = useBlossomStore((s) => s.setMotionSpeedScale);
  const setExplodedBlueprint = useBlossomStore((s) => s.setExplodedBlueprint);
  const disassemblePetals = useBlossomStore((s) => s.disassemblePetals);
  const reassemblePetals = useBlossomStore((s) => s.reassemblePetals);
  const selectPetal = useBlossomStore((s) => s.selectPetal);
  const flyPetal = useBlossomStore((s) => s.flyPetal);
  const inspectPetal = useBlossomStore((s) => s.inspectPetal);
  const followPetal = useBlossomStore((s) => s.followPetal);
  const undoLastAction = useBlossomStore((s) => s.undoLastAction);

  const [echoVisible, setEchoVisible] = useState(false);

  const handleAwaken = useCallback(() => {
    setSoundEnabled(true);
    soundEngine.setEnabled(true);
    awakenMechanicalFlower();
  }, [awakenMechanicalFlower, setSoundEnabled]);

  const handleReplay = useCallback(() => {
    if (voiceControl.listening) voiceControl.stop('重播开场，已关闭语音控制。');
    if (handControl.running) handControl.stop('重播开场，已关闭手势控制。');
    replayIntro();
  }, [handControl, replayIntro, voiceControl]);

  const handleToggleCamera = useCallback(() => {
    if (handControl.running || cameraPhase === 'permission' || cameraPhase === 'loading') {
      handControl.stop('手势控制已关闭。');
    } else {
      handControl.start();
    }
  }, [cameraPhase, handControl]);

  const handleToggleDisassembly = useCallback(() => {
    if (disassembled || assemblyLayout !== 'attached') {
      reassemblePetals('all', 'sequential');
    } else {
      setExplodedBlueprint();
    }
  }, [assemblyLayout, disassembled, reassemblePetals, setExplodedBlueprint]);

  const handleEmergencyStop = useCallback(() => {
    emergencyStop();
  }, [emergencyStop]);

  useEffect(() => {
    if (voiceEchoSeq === 0) return;
    setEchoVisible(true);
    const timer = window.setTimeout(() => setEchoVisible(false), 2800);
    return () => window.clearTimeout(timer);
  }, [voiceEchoSeq]);

  useEffect(() => {
    const spec = MINERAL_THEMES[theme];
    document.documentElement.style.setProperty('--accent', spec.accentHex);
    document.documentElement.style.setProperty('--accent-rgb', spec.accentRgb);
  }, [theme]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    const isInteractiveTag = (el: EventTarget | null) => {
      const tag = (el as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const st = useBlossomStore.getState();
      if (st.appMode === 'studio' || st.giftCardStage !== 'closed' || st.giftError) return;
      if (st.introPhase === 'hello' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleAwaken();
        return;
      }
      if (st.introPhase !== 'done') {
        if (e.code === 'Escape') {
          e.preventDefault();
          skipIntro();
        }
        return;
      }
      if (isInteractiveTag(e.target)) return;
      if (e.code === 'KeyV') {
        e.preventDefault();
        setPureView(!st.pureView);
      } else if (e.code === 'Escape') {
        if (st.pureView) setPureView(false);
        else if (st.commandDrawerOpen) setCommandDrawerOpen(false);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setDanceMode(!st.danceMode);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAwaken, setCommandDrawerOpen, setDanceMode, setPureView, skipIntro]);

  const cameraActive = cameraPhase !== 'off' && cameraPhase !== 'error';
  const voiceListening = voicePhase === 'listening' || voicePhase === 'permission';

  // 赠礼工坊或信封/信笺展示期间隐藏主 HUD，避免背景控件干扰与误触
  if (appMode === 'studio' || giftCardStage !== 'closed' || giftError) {
    return null;
  }

  // 开场三幕覆盖层（无麦克风/摄像头弹窗，极简高级）
  if (introPhase !== 'done') {
    return (
      <div className="hud-root intro-stage" aria-label="Blossom 开场">
        <div className="intro-top-bar">
          <span className="brand-wordmark">BLOSSOM</span>
          <button type="button" className="intro-skip-btn" onClick={skipIntro}>
            跳过
          </button>
        </div>

        <div className="intro-bottom-dock">
          {introPhase === 'hello' ? (
            <div className={`intro-cta-wrap ${introWriteReady ? 'ready' : 'writing'}`}>
              <p className="intro-hint">轻滑拨动粒子</p>
              <button type="button" className="intro-awaken-btn" onClick={handleAwaken}>
                <span className="intro-awaken-dot" />
                <span>唤醒机械花</span>
              </button>
            </div>
          ) : (
            <p className="intro-hint intro-hint-transition">{introMessage}</p>
          )}
        </div>
      </div>
    );
  }

  // 纯净视图（仅右下角保留极低透明度恢复按钮，不破坏纯净画面）
  if (pureView) {
    return (
      <div className="hud-root pure-stage">
        <button
          type="button"
          className="pure-restore-btn"
          onClick={() => setPureView(false)}
          aria-label="显示界面"
        >
          显示界面
        </button>
      </div>
    );
  }

  return (
    <div className="hud-root" aria-label="Blossom 控制界面">
      {/* 顶部极简双栏：左上仅 BLOSSOM，右上 律动 + 声音 + 设置 3 枚极简图标 */}
      <header className="v3-topbar">
        <button
          type="button"
          className="brand-wordmark brand-btn"
          onClick={resetCameraOrbit}
          title="点击回到全景视角"
        >
          BLOSSOM
        </button>

        <div className="v3-top-icons">
          <button
            type="button"
            className={`icon-circle-btn ${danceMode ? 'active dance-active' : ''}`}
            onClick={() => setDanceMode(!danceMode)}
            aria-label={danceMode ? '停止律动' : '开启律动'}
            aria-pressed={danceMode}
            title={danceMode ? '律动舞动中（点击平滑停止）' : '开启四乐章机械律动'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0" />
              <path d="M6 7.5c1.5-2 3-2 4.5 0" opacity="0.65" />
              <path d="M13.5 16.5c1.5 2 3 2 4.5 0" opacity="0.65" />
            </svg>
          </button>

          <button
            type="button"
            className={`icon-circle-btn ${soundEnabled ? 'active' : ''}`}
            onClick={() => setSoundEnabled(!soundEnabled)}
            aria-label={soundEnabled ? '关闭声音' : '开启声音'}
            title={soundEnabled ? '声音已开启' : '声音已静音'}
          >
            {soundEnabled ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className={`icon-circle-btn ${commandDrawerOpen ? 'active' : ''}`}
            onClick={() => setCommandDrawerOpen(!commandDrawerOpen)}
            aria-label="打开设置"
            title="设置与进阶控制"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      {/* 单层紧凑设置抽屉（点击右上角 ⚙ 展开） */}
      {commandDrawerOpen && (
        <aside className="v3-drawer" aria-label="设置抽屉">
          <div className="drawer-header">
            <span className="drawer-title">控制与设置</span>
            <button
              type="button"
              className="drawer-close"
              onClick={() => setCommandDrawerOpen(false)}
              aria-label="关闭设置"
            >
              ×
            </button>
          </div>

          {/* 1. 开合与律动 */}
          <section className="drawer-section">
            <div className="drawer-row-between">
              <span className="drawer-label">花冠开度</span>
              <span className="drawer-value">{Math.round(uiOpenness * 100)}%</span>
            </div>
            <input
              type="range"
              className="v3-slider"
              min={0}
              max={1}
              step={0.01}
              value={uiOpenness}
              onChange={(e) => setOpennessUnified(Number(e.target.value), { manual: true })}
              aria-label="花冠开度"
            />
            <div className="drawer-row-between" style={{ marginTop: 10 }}>
              <span className="drawer-label">运转速度</span>
              <span className="drawer-value">{motionSpeedScale.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              className="v3-slider"
              min={0.25}
              max={3.0}
              step={0.05}
              value={motionSpeedScale}
              onChange={(e) => setMotionSpeedScale(Number(e.target.value))}
              aria-label="运转速度"
            />
            <div className="drawer-chip-row" style={{ marginTop: 8 }}>
              <button type="button" className="drawer-chip" onClick={handleEmergencyStop}>
                定格急停
              </button>
              <button
                type="button"
                className={`drawer-chip ${cutaway ? 'active' : ''}`}
                onClick={() => setCutaway(!cutaway)}
              >
                透视外壳
              </button>
            </div>
          </section>

          {/* 2. 外观配色 */}
          <section className="drawer-section">
            <span className="drawer-label">外观配色</span>
            <div className="drawer-chip-row">
              {THEME_ORDER.map((id) => {
                const spec = MINERAL_THEMES[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`drawer-chip ${theme === id ? 'active' : ''}`}
                    onClick={() => setTheme(id)}
                  >
                    <span className="theme-dot" style={{ background: spec.accentHex }} />
                    <span>{spec.name}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. 内部视角（9 机位直白中文） */}
          <section className="drawer-section">
            <span className="drawer-label">内部视角</span>
            <div className="drawer-grid-3">
              {CAMERA_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`drawer-chip ${cameraPreset === p.id && followPetalId === null ? 'active' : ''}`}
                  onClick={() => setCameraPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>

          {/* 4. 结构拆解与单瓣控制 */}
          <section className="drawer-section">
            <div className="drawer-row-between">
              <span className="drawer-label">结构与花瓣</span>
              <span className="drawer-value">
                {selectedPetal !== null ? formatPetalTargetLabel(selectedPetal) : '未指定'}
              </span>
            </div>
            <div className="drawer-chip-row">
              <button
                type="button"
                className={`drawer-chip ${assemblyLayout === 'blueprint' ? 'active' : ''}`}
                onClick={setExplodedBlueprint}
              >
                工程爆炸图
              </button>
              <button
                type="button"
                className={`drawer-chip ${assemblyLayout === 'orbital' ? 'active' : ''}`}
                onClick={() => disassemblePetals('all')}
              >
                星轨散开
              </button>
              <button
                type="button"
                className="drawer-chip"
                onClick={() => reassemblePetals('all', 'sequential')}
              >
                序列合体
              </button>
              <button
                type="button"
                className="drawer-chip"
                disabled={undoDepth === 0}
                onClick={undoLastAction}
              >
                撤销
              </button>
            </div>

            <div className="petal-mini-grid">
              {TIER_ROWS.map((row) => (
                <div key={row.label} className="petal-mini-row">
                  <span className="petal-row-tag">{row.label}</span>
                  {row.ids.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`petal-num-btn ${selectedPetal === id ? 'active' : ''}`}
                      onClick={() => selectPetal(selectedPetal === id ? null : id)}
                    >
                      {id + 1}
                    </button>
                  ))}
                </div>
              ))}
            </div>

            <div className="drawer-chip-row" style={{ marginTop: 6 }}>
              {FLIGHT_DIRS.map((d) => (
                <button
                  key={d.dir}
                  type="button"
                  className="drawer-chip compact"
                  onClick={() => flyPetal(d.dir, selectedPetal ?? undefined)}
                >
                  {d.label}
                </button>
              ))}
              <button
                type="button"
                className="drawer-chip compact"
                onClick={() => inspectPetal(selectedPetal ?? undefined, true)}
              >
                翻面看
              </button>
              <button
                type="button"
                className={`drawer-chip compact ${followPetalId !== null ? 'active' : ''}`}
                onClick={() =>
                  followPetal(
                    followPetalId !== null
                      ? null
                      : typeof selectedPetal === 'number'
                        ? selectedPetal
                        : 0,
                  )
                }
              >
                {followPetalId !== null ? '取消跟拍' : '跟拍'}
              </button>
            </div>
          </section>

          {/* 5. 体验操作 */}
          <section className="drawer-section drawer-footer-actions">
            <button
              type="button"
              className="drawer-chip"
              onPointerDown={() => voiceControl.startPtt()}
              onPointerUp={() => voiceControl.stopPtt()}
              onPointerLeave={() => voiceControl.stopPtt()}
              onPointerCancel={() => voiceControl.stopPtt()}
              title="按住说出指令，松开自动执行"
            >
              按住说话
            </button>
            <button type="button" className="drawer-chip" onClick={handleReplay}>
              重播开场
            </button>
            <button type="button" className="drawer-chip" onClick={() => setPureView(true)}>
              隐藏界面
            </button>
            <button type="button" className="drawer-chip" onClick={resetCameraOrbit}>
              重置视角
            </button>
          </section>
        </aside>
      )}

      {/* 迷你悬浮摄像头预览（仅开启手势控制时显示，默认彻底隐藏，绝不出现永久黑框） */}
      <div
        className={`v3-camera-pip ${cameraActive ? 'visible' : 'hidden'}`}
        aria-hidden={!cameraActive}
      >
        <div className="pip-video-wrap">
          <video ref={handControl.videoRef} className="pip-video" muted playsInline />
          <canvas ref={handControl.overlayRef} className="pip-overlay" width={200} height={150} />
          <button
            type="button"
            className="pip-close"
            onClick={() => handControl.stop('手势控制已关闭。')}
            aria-label="关闭手势控制"
          >
            ×
          </button>
        </div>
        <div className="pip-status">
          <span className={`status-dot ${handDetected ? 'live' : ''}`} />
          <span>
            {handDetected && handOpennessDisplay !== null
              ? `手掌开度 ${Math.round(handOpennessDisplay * 100)}%`
              : cameraPhase === 'loading'
                ? '正在加载本地模型…'
                : cameraPhase === 'permission'
                  ? '等待摄像头授权…'
                  : '请将手掌置于镜头前'}
          </span>
        </div>
      </div>

      {/* 底部居中：唯一悬浮毛玻璃胶囊（3 枚直白中文主按钮） + 上方轻柔语音实时反馈 */}
      <div className="v3-bottom-dock">
        {(echoVisible || voiceListening || voicePhase === 'error' || cameraPhase === 'error') && (
          <div className="v3-feedback-pill" role="status" aria-live="polite">
            {echoVisible && voiceActionBadge ? (
              <>
                {voiceTranscript && <span className="fb-quote">“{voiceTranscript}”</span>}
                <span className="fb-badge">{voiceActionBadge}</span>
              </>
            ) : voiceListening ? (
              <span className="fb-live">
                <span className="status-dot live" />
                {voiceTranscript ? `“${voiceTranscript}”` : voiceMessage}
              </span>
            ) : voicePhase === 'error' ? (
              <span className="fb-warn">{voiceMessage}</span>
            ) : (
              <span className="fb-warn">{cameraMessage}</span>
            )}
          </div>
        )}

        <nav className="v3-capsule" aria-label="核心功能">
          <button
            type="button"
            className={`capsule-btn ${cameraActive ? 'active' : ''}`}
            onClick={handleToggleCamera}
          >
            <span className={`capsule-dot ${cameraActive ? 'live' : ''}`} />
            <span>手势控制</span>
          </button>

          <button
            type="button"
            className={`capsule-btn ${voiceListening ? 'active' : ''}`}
            onClick={voiceControl.toggle}
            title="点击开关语音控制（支持自然中文口令）"
          >
            <span className={`capsule-dot ${voiceListening ? 'listening' : ''}`} />
            <span>{voiceListening ? '正在聆听' : '语音控制'}</span>
          </button>

          <button
            type="button"
            className={`capsule-btn ${disassembled ? 'active' : ''}`}
            onClick={handleToggleDisassembly}
          >
            <span>{disassembled ? '序列合体' : '结构拆解'}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
