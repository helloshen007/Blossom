import { useEffect } from 'react';
import type { HandControlHandle } from '../gesture/useHandControl';
import { liveTelemetry, useBlossomStore } from '../store/useBlossomStore';
import {
  MINERAL_THEMES,
  type CameraPresetId,
  type LifecyclePhase,
  type MineralThemeId,
} from '../types/blossom';
import { soundEngine } from '../utils/soundEngine';

const LIFECYCLE_LABELS: Record<LifecyclePhase, string> = {
  dormant: '静息呼吸 · NYCTINASTY',
  symbiotic: '灵犀凝视 · SYMBIOTIC GAZE',
  strum: '花琴微浪 · COROLLA STRUM',
  charging: '发条上弦 · MAINSPRING WINDING',
  resonance: '叶脉谐振 · HARMONIC PULSE',
  startled: '应激护核 · ARMOR SHIELD',
  peeking: '试探重绽 · CAUTIOUS PEEK',
};

const CAMERA_PRESET_ITEMS: { id: CameraPresetId; label: string }[] = [
  { id: 'crown', label: '花冠全景' },
  { id: 'core', label: '万向圣核' },
  { id: 'mechanism', label: '行星传动舱' },
];

const THEME_ORDER: MineralThemeId[] = ['ocean', 'rose', 'amber'];

export function BlossomHud({ handControl }: { handControl: HandControlHandle }) {
  const uiOpenness = useBlossomStore((s) => s.uiOpenness);
  const mode = useBlossomStore((s) => s.mode);
  const autoBloom = useBlossomStore((s) => s.autoBloom);
  const theme = useBlossomStore((s) => s.theme);
  const cameraPreset = useBlossomStore((s) => s.cameraPreset);
  const cutaway = useBlossomStore((s) => s.cutaway);
  const soundEnabled = useBlossomStore((s) => s.soundEnabled);
  const pureView = useBlossomStore((s) => s.pureView);
  const lifecycle = useBlossomStore((s) => s.lifecycle);
  const fpsDisplay = useBlossomStore((s) => s.fpsDisplay);
  const cameraPhase = useBlossomStore((s) => s.cameraPhase);
  const cameraMessage = useBlossomStore((s) => s.cameraMessage);
  const handDetected = useBlossomStore((s) => s.handDetected);
  const handOpennessDisplay = useBlossomStore((s) => s.handOpennessDisplay);

  const setOpennessUnified = useBlossomStore((s) => s.setOpennessUnified);
  const setAutoBloom = useBlossomStore((s) => s.setAutoBloom);
  const setTheme = useBlossomStore((s) => s.setTheme);
  const setCameraPreset = useBlossomStore((s) => s.setCameraPreset);
  const resetCameraOrbit = useBlossomStore((s) => s.resetCameraOrbit);
  const setCutaway = useBlossomStore((s) => s.setCutaway);
  const setSoundEnabled = useBlossomStore((s) => s.setSoundEnabled);
  const setPureView = useBlossomStore((s) => s.setPureView);
  const setChargingInput = useBlossomStore((s) => s.setChargingInput);

  // 同步主题强调色 CSS 变量与声音引擎开关
  useEffect(() => {
    const spec = MINERAL_THEMES[theme];
    document.documentElement.style.setProperty('--accent', spec.accentHex);
    document.documentElement.style.setProperty('--accent-rgb', spec.accentRgb);
  }, [theme]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  // 全局键盘无障碍与快捷键：V 切换纯净画面，Esc 退出纯净画面，Space 按住上弦蓄能、松开谐振绽放，R 复位视角
  useEffect(() => {
    const isInteractiveTag = (el: EventTarget | null) => {
      const tag = (el as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && useBlossomStore.getState().pureView) {
        useBlossomStore.getState().setPureView(false);
        return;
      }
      if (isInteractiveTag(e.target)) return;

      if (e.code === 'KeyV') {
        e.preventDefault();
        useBlossomStore.getState().setPureView(!useBlossomStore.getState().pureView);
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        useBlossomStore.getState().resetCameraOrbit();
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        useBlossomStore.getState().setCutaway(!useBlossomStore.getState().cutaway);
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        useBlossomStore.getState().setChargingInput(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        useBlossomStore.getState().setChargingInput(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [setChargingInput]);

  const cameraActive = cameraPhase !== 'off' && cameraPhase !== 'error';

  return (
    <>
      {pureView ? (
        <button
          type="button"
          className="pure-exit-pill"
          onClick={() => setPureView(false)}
          aria-label="退出纯净观赏模式"
        >
          退出纯净视图 · ESC
        </button>
      ) : null}

      <div className={`hud-layer ${pureView ? 'is-hidden' : ''}`} aria-hidden={pureView}>
        {/* 顶部极简无框光学状态眉栏 */}
        <header className="hud-topbar">
          <div className="brand-cluster">
            <span className="brand-sigil" aria-hidden="true">
              ◇
            </span>
            <div className="brand-titles">
              <h1>灵犀绽放</h1>
              <span className="brand-sub">BLOSSOM · 18-PETAL MECHANICAL LOTUS RELIQUARY</span>
            </div>
            <span className="telemetry-pill" data-phase={lifecycle}>
              <i className="pulse-dot" />
              <span>{LIFECYCLE_LABELS[lifecycle]}</span>
            </span>
          </div>

          <nav className="optics-bar" aria-label="机位与机械检视控制">
            <div className="segmented-optics" role="group" aria-label="观察机位预设">
              {CAMERA_PRESET_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`optic-btn ${cameraPreset === item.id ? 'is-active' : ''}`}
                  aria-pressed={cameraPreset === item.id}
                  onClick={() => setCameraPreset(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`optic-btn ${cutaway ? 'is-active' : ''}`}
              aria-pressed={cutaway}
              onClick={() => setCutaway(!cutaway)}
              title="屏幕空间点阵透视下部传动暗腔 (快捷键 C)"
            >
              传动透视
            </button>

            <button
              type="button"
              className={`optic-btn ${soundEnabled ? 'is-active' : ''}`}
              aria-pressed={soundEnabled}
              onClick={() => setSoundEnabled(!soundEnabled)}
              title="开启/关闭实时齿轮棘轮与十八瓣冰晶泛音声景"
            >
              {soundEnabled ? '晶振声景 · 开' : '晶振声景'}
            </button>

            <button
              type="button"
              className="optic-btn"
              onClick={resetCameraOrbit}
              title="复位相机环绕视角 (快捷键 R)"
            >
              复位
            </button>

            <button
              type="button"
              className="optic-btn"
              onClick={() => setPureView(true)}
              title="隐藏全部界面控件进入纯净观赏态 (快捷键 V)"
            >
              纯净 · V
            </button>
          </nav>
        </header>

        {/* 左下微光操作轻提示（极低存在感，引导首次访客发现多维物理交互） */}
        <aside className="whisper-guide" aria-label="交互引导">
          <span>拖拽环视 360°</span>
          <i>·</i>
          <span>掠过花冠拨动 18 瓣与花粉</span>
          <i>·</i>
          <span>长按花心或空格上弦谐振</span>
          <i>·</i>
          <span>双击花甲触发应激护核</span>
        </aside>

        {/* 底部无框微磨砂光学控制坞 + 右侧紧凑本地手势取景器 */}
        <footer className="hud-bottom">
          <section className="dock-controls" aria-label="机械莲华主控刻度台">
            {/* 1. 开合度精密游标滑尺 */}
            <div className="aperture-block">
              <div className="aperture-header">
                <label htmlFor="openness-slider">
                  花冠开度 <span className="en-micro">APERTURE</span>
                </label>
                <div className="aperture-meta">
                  <span className="mode-tag">
                    {mode === 'gesture'
                      ? '手势实时驱动'
                      : mode === 'auto'
                        ? '16s 自动呼吸'
                        : '游标直控'}
                  </span>
                  <output id="openness-value" htmlFor="openness-slider">
                    {uiOpenness.toFixed(2)}
                  </output>
                </div>
              </div>
              <input
                id="openness-slider"
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={uiOpenness}
                style={{ '--open-pct': `${(uiOpenness * 100).toFixed(1)}%` } as React.CSSProperties}
                aria-valuetext={`花冠开度 ${uiOpenness.toFixed(2)}`}
                onChange={(e) => setOpennessUnified(Number(e.currentTarget.value), { manual: true })}
              />
              <div className="scale-ticks" aria-hidden="true">
                <span>0.00 闭合尖拱</span>
                <span>MOVE SLOWLY · LET IT BLOOM</span>
                <span>1.00 十八瓣盛放</span>
              </div>
            </div>

            <div className="dock-divider" aria-hidden="true" />

            {/* 2. 自动呼吸与脉冲上弦触发 */}
            <div className="rhythm-block">
              <label className="switch-row" htmlFor="auto-bloom-switch">
                <div>
                  <span className="ctl-title">自动开合</span>
                  <span className="ctl-sub">16 秒感夜呼吸节律</span>
                </div>
                <input
                  id="auto-bloom-switch"
                  type="checkbox"
                  role="switch"
                  checked={autoBloom}
                  aria-label="自动开合"
                  onChange={(e) => setAutoBloom(e.currentTarget.checked)}
                />
              </label>

              <button
                type="button"
                className="harmonic-trigger"
                onPointerDown={() => setChargingInput(true)}
                onPointerUp={() => setChargingInput(false)}
                onPointerLeave={() => {
                  if (liveTelemetry.isChargingInput) setChargingInput(false);
                }}
              >
                按住上弦 · 松开叶脉谐振
              </button>
            </div>

            <div className="dock-divider" aria-hidden="true" />

            {/* 3. 三大物理矿物光学主题 */}
            <fieldset className="mineral-block">
              <legend>
                矿物光学 <span className="en-micro">MINERAL OPTICS</span>
              </legend>
              <div className="mineral-swatches">
                {THEME_ORDER.map((id) => {
                  const item = MINERAL_THEMES[id];
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-palette={id}
                      className={`mineral-btn ${active ? 'is-selected' : ''}`}
                      aria-pressed={active}
                      aria-label={`${item.name} · ${item.subLabel}`}
                      onClick={() => setTheme(id)}
                    >
                      <span className={`mineral-dot dot-${id}`} />
                      <span className="mineral-text">
                        <strong>{item.name}</strong>
                        <small>{item.subLabel}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </section>

          {/* 右下本地离线手势取景器（严格点击后才申请权限，绝不自动弹窗） */}
          <section className="finder-module" aria-labelledby="finder-title">
            <div className="finder-screen">
              <video
                ref={handControl.videoRef}
                id="camera-video"
                autoPlay
                muted
                playsInline
                hidden={!cameraActive}
                aria-label="本地摄像头镜像手势取景"
              />
              <canvas
                ref={handControl.overlayRef}
                id="hand-overlay"
                hidden={!cameraActive || !handDetected}
                aria-hidden="true"
              />
              {!cameraActive ? (
                <div className="finder-idle" id="camera-placeholder">
                  <span>LOCAL OPTICS</span>
                  <small>仅本机识别 · 零上传</small>
                </div>
              ) : null}
              <span className="finder-badge">
                {fpsDisplay} FPS
              </span>
            </div>

            <div className="finder-body">
              <div className="finder-top">
                <h2 id="finder-title">掌心灵犀感应</h2>
                <span className="finder-readout">
                  {handOpennessDisplay !== null ? handOpennessDisplay.toFixed(2) : '—'}
                </span>
              </div>
              <p
                id="camera-status"
                className="finder-status"
                data-state={cameraPhase}
                role="status"
                aria-live="polite"
              >
                {cameraMessage}
              </p>
              <div className="finder-actions">
                <button
                  id="camera-toggle"
                  type="button"
                  className={`finder-btn ${cameraActive ? 'is-running' : ''}`}
                  aria-pressed={cameraActive}
                  onClick={() => (cameraActive ? handControl.stop() : handControl.start())}
                >
                  {cameraPhase === 'permission' || cameraPhase === 'loading'
                    ? '取消唤醒'
                    : cameraActive
                      ? '关闭摄像头'
                      : '开启手势感应'}
                </button>
              </div>
            </div>
          </section>
        </footer>
      </div>
    </>
  );
}
