import { Suspense, lazy, useEffect, useRef } from 'react';
import { useHandControl } from './gesture/useHandControl';
import type { Point3D } from './gesture/gestureMath';
import { decodeGiftPayload, parseRouteFromHash, resolveEmbeddedGiftFromEnv } from './gift/giftConfig';
import { BlossomCanvas } from './scene/BlossomCanvas';
import { liveTelemetry, useBlossomStore } from './store/useBlossomStore';
import type {
  CameraPresetId,
  IntroPhase,
  MineralThemeId,
  PetalDirection,
  PetalTarget,
  ReassembleStyle,
} from './types/blossom';
import { BlossomHud } from './ui/BlossomHud';
import { useVoiceControl } from './voice/useVoiceControl';

// 按需懒加载赠礼覆盖层与工坊：原版主站（/）首屏零额外代码与字体开销
const GiftExperienceOverlay = lazy(() =>
  import('./gift/GiftExperienceOverlay').then((m) => ({ default: m.GiftExperienceOverlay })),
);
const GiftStudio = lazy(() =>
  import('./gift/GiftStudio').then((m) => ({ default: m.GiftStudio })),
);

declare global {
  interface Window {
    gestureBloom: {
      setOpenness: (value: number, opts?: { manual?: boolean; immediate?: boolean }) => void;
      getState: () => Record<string, unknown>;
      setTheme: (theme: MineralThemeId) => void;
      setCameraPreset: (preset: CameraPresetId) => void;
      setCameraView: (pose: {
        azimuth: number;
        polar: number;
        distance: number;
        targetY: number;
        immediate?: boolean;
      }) => void;
      setCutaway: (enabled: boolean) => void;
      setPureView: (pure: boolean) => void;
      setAutoBloom: (auto: boolean) => void;
      setDanceMode: (enabled: boolean, opts?: { immediate?: boolean }) => void;
      emergencyStop: () => void;
      triggerStartle: () => void;
      setCharging: (charging: boolean) => void;
      injectSpin: (omega: number) => void;
      setVoiceSpin: (vel: number) => void;
      setSpeedScale: (scale: number) => void;
      setExplodedBlueprint: () => void;
      disassemblePetals: (target?: PetalTarget) => void;
      reassemblePetals: (target?: PetalTarget, style?: ReassembleStyle) => void;
      selectPetal: (target: PetalTarget | null) => void;
      setHoveredPetal: (id: number | null) => void;
      flyPetal: (direction: PetalDirection, target?: PetalTarget) => void;
      inspectPetal: (target?: PetalTarget, flip?: boolean) => void;
      followPetal: (target: number | null) => void;
      setAutoOrbitCamera: (enabled: boolean) => void;
      undo: () => boolean;
      awakenMechanicalFlower: () => void;
      skipIntro: () => void;
      enterSandboxFromHello: () => void;
      replayIntro: () => void;
      setIntroPhase: (phase: IntroPhase) => void;
      triggerGiftCard: () => boolean;
      closeGiftCard: () => void;
      execVoiceCommand: (
        text: string,
        opts?: { isFinal?: boolean; utteranceId?: number; alternatives?: { text: string; confidence: number }[] },
      ) => boolean;
      feedLandmarks: (
        landmarks: Point3D[] | null,
        worldLandmarks?: Point3D[] | null,
        seconds?: number,
        aspectRatio?: number,
      ) => void;
    };
  }
}

export function App() {
  const handControl = useHandControl();
  const voiceControl = useVoiceControl();
  const appMode = useBlossomStore((s) => s.appMode);
  const giftError = useBlossomStore((s) => s.giftError);
  const routeSeqRef = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const sync = () => useBlossomStore.getState().setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const handControlRef = useRef(handControl);
  const voiceControlRef = useRef(voiceControl);
  handControlRef.current = handControl;
  voiceControlRef.current = voiceControl;

  // 三态路由同步（/ 原版主站 | /#studio 赠礼工坊 | /#gift=<payload> 收礼体验）
  // 仅在首次挂载与 hashchange 时触发，避免组件重渲染误触发 stop/重置状态
  useEffect(() => {
    const syncRoute = async () => {
      const seq = ++routeSeqRef.current;
      if (voiceControlRef.current.listening) voiceControlRef.current.stop('切换页面模式，已释放麦克风。');
      if (handControlRef.current.running) handControlRef.current.stop('切换页面模式，已释放摄像头。');

      const parsed = parseRouteFromHash(window.location.hash);
      if (parsed.mode === 'main') {
        const embedded = await resolveEmbeddedGiftFromEnv();
        if (seq !== routeSeqRef.current) return;
        if (embedded.configured) {
          if (embedded.ok) {
            useBlossomStore.getState().applyRouteState('gift', embedded.config, null);
          } else {
            useBlossomStore.getState().applyRouteState('gift', null, embedded.message, { skipIntro: true });
          }
          return;
        }
        useBlossomStore.getState().applyRouteState('main', null, null);
        return;
      }
      if (parsed.mode === 'studio') {
        useBlossomStore.getState().applyRouteState('studio', null, null, { skipIntro: true });
        return;
      }
      const decoded = await decodeGiftPayload(parsed.rawToken ?? '');
      if (seq !== routeSeqRef.current) return;
      if (!decoded.ok) {
        useBlossomStore.getState().applyRouteState('gift', null, decoded.message, { skipIntro: true });
        return;
      }
      useBlossomStore.getState().applyRouteState('gift', decoded.config, null);
    };

    void syncRoute();
    const onHashChange = () => {
      void syncRoute();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      routeSeqRef.current++;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    window.gestureBloom = Object.freeze({
      setOpenness: (value: number, opts?: { manual?: boolean; immediate?: boolean }) => {
        useBlossomStore.getState().setOpennessUnified(value, opts);
        if (opts?.immediate) {
          liveTelemetry.masterOpenness = liveTelemetry.targetOpenness;
          liveTelemetry.snapOpennessSeq++;
        }
      },
      getState: () => {
        const s = useBlossomStore.getState();
        return {
          appMode: s.appMode,
          giftIntroKey: s.giftIntroKey,
          giftCardStage: s.giftCardStage,
          giftClueState: s.giftClueState,
          giftError: s.giftError,
          hasActiveGift: Boolean(s.activeGift),
          introPhase: s.introPhase,
          introWriteReady: s.introWriteReady,
          writeProgress: Number(liveTelemetry.writeProgress.toFixed(3)),
          morphToFlower: Number(liveTelemetry.morphToFlower.toFixed(3)),
          materialize: Number(liveTelemetry.materialize.toFixed(3)),
          frontPetalId: liveTelemetry.frontPetalId,
          target: liveTelemetry.targetOpenness,
          current: liveTelemetry.masterOpenness,
          uiOpenness: s.uiOpenness,
          mode: s.mode,
          auto: s.autoBloom,
          danceMode: s.danceMode,
          danceWeight: Number(liveTelemetry.danceWeight.toFixed(3)),
          danceTimeSec: Number(liveTelemetry.danceTimeSec.toFixed(3)),
          danceMovementIndex: liveTelemetry.danceMovementIndex,
          palette: s.theme,
          cameraPreset: s.cameraPreset,
          cutaway: s.cutaway,
          pureView: s.pureView,
          soundEnabled: s.soundEnabled,
          lifecycle: s.lifecycle,
          assemblyLayout: s.assemblyLayout,
          blueprintBlend: Number(liveTelemetry.blueprintBlend.toFixed(3)),
          followPetalId: s.followPetalId,
          autoOrbitCamera: s.autoOrbitCamera,
          hoveredPetal: s.hoveredPetal,
          undoDepth: s.undoDepth,
          chargeLevel: liveTelemetry.chargeLevel,
          resonanceWave: liveTelemetry.resonanceWave,
          startleLockTimer: liveTelemetry.startleLockTimer,
          spinImpulseVel: liveTelemetry.spinImpulseVel,
          voiceSpinTargetVel: liveTelemetry.voiceSpinTargetVel,
          curVoiceSpinVel: liveTelemetry.curVoiceSpinVel,
          motionSpeedScale: liveTelemetry.motionSpeedScale,
          curSpeedScale: liveTelemetry.curSpeedScale,
          disassembled: s.disassembled,
          disassembledCount: liveTelemetry.disassembledCount,
          selectedPetal: s.selectedPetal,
          petals: liveTelemetry.petals.map((p) => ({
            id: p.id,
            detached: p.detached,
            detachBlend: Number(p.detachBlend.toFixed(3)),
            flightMode: p.flightMode,
            reassembleDelaySec: Number(p.reassembleDelaySec.toFixed(3)),
            flipped: p.flipped,
            pos: p.pos.map((v) => Number(v.toFixed(3))),
            targetPos: p.targetPos.map((v) => Number(v.toFixed(3))),
          })),
          voice: {
            supported: voiceControl.supported,
            phase: s.voicePhase,
            listenMode: s.voiceListenMode,
            listening: voiceControl.listening,
            transcript: s.voiceTranscript,
            badge: s.voiceActionBadge,
            lastNluParseMs: s.lastNluParseMs,
          },
          fps: liveTelemetry.fps,
          p95FrameMs: liveTelemetry.p95FrameMs,
          drawCalls: liveTelemetry.drawCalls,
          triangles: liveTelemetry.triangles,
          geometries: liveTelemetry.geometries,
          textures: liveTelemetry.textures,
          hand: { ...liveTelemetry.hand },
          camera: {
            phase: s.cameraPhase,
            running: handControl.running,
            detected: s.handDetected,
            value: s.handOpennessDisplay,
          },
          petalCount: 18,
          pollenCount: 4200,
        };
      },
      setTheme: (theme: MineralThemeId) => useBlossomStore.getState().setTheme(theme),
      setCameraPreset: (preset: CameraPresetId) => useBlossomStore.getState().setCameraPreset(preset),
      setCameraView: (pose) => {
        liveTelemetry.customCameraPose = pose;
        liveTelemetry.customCameraSeq++;
      },
      setCutaway: (enabled: boolean) => useBlossomStore.getState().setCutaway(enabled),
      setPureView: (pure: boolean) => useBlossomStore.getState().setPureView(pure),
      setAutoBloom: (auto: boolean) => useBlossomStore.getState().setAutoBloom(auto),
      setDanceMode: (enabled: boolean, opts?: { immediate?: boolean }) =>
        useBlossomStore.getState().setDanceMode(enabled, opts),
      emergencyStop: () => useBlossomStore.getState().emergencyStop(),
      triggerStartle: () => useBlossomStore.getState().triggerStartleReflex(),
      setCharging: (charging: boolean) => useBlossomStore.getState().setChargingInput(charging),
      injectSpin: (omega: number) => useBlossomStore.getState().injectSpinImpulse(omega),
      setVoiceSpin: (vel: number) => useBlossomStore.getState().setVoiceSpin(vel),
      setSpeedScale: (scale: number) => useBlossomStore.getState().setMotionSpeedScale(scale),
      setExplodedBlueprint: () => useBlossomStore.getState().setExplodedBlueprint(),
      disassemblePetals: (target?: PetalTarget) => useBlossomStore.getState().disassemblePetals(target),
      reassemblePetals: (target?: PetalTarget, style?: ReassembleStyle) =>
        useBlossomStore.getState().reassemblePetals(target, style),
      selectPetal: (target: PetalTarget | null) => useBlossomStore.getState().selectPetal(target),
      setHoveredPetal: (id: number | null) => useBlossomStore.getState().setHoveredPetal(id),
      flyPetal: (direction: PetalDirection, target?: PetalTarget) =>
        useBlossomStore.getState().flyPetal(direction, target),
      inspectPetal: (target?: PetalTarget, flip?: boolean) =>
        useBlossomStore.getState().inspectPetal(target, flip),
      followPetal: (target: number | null) => useBlossomStore.getState().followPetal(target),
      setAutoOrbitCamera: (enabled: boolean) => useBlossomStore.getState().setAutoOrbitCamera(enabled),
      undo: () => useBlossomStore.getState().undoLastAction(),
      awakenMechanicalFlower: () => useBlossomStore.getState().awakenMechanicalFlower(),
      skipIntro: () => useBlossomStore.getState().skipIntro(),
      enterSandboxFromHello: () => useBlossomStore.getState().enterSandboxFromHello(),
      replayIntro: () => useBlossomStore.getState().replayIntro(),
      setIntroPhase: (phase: IntroPhase) => useBlossomStore.getState().setIntroPhase(phase),
      triggerGiftCard: () => useBlossomStore.getState().triggerGiftCard(),
      closeGiftCard: () => useBlossomStore.getState().closeGiftCard(),
      execVoiceCommand: (text, opts) => voiceControl.execTranscript(text, opts),
      feedLandmarks: (landmarks, worldLandmarks, seconds, aspectRatio) =>
        handControl.feedSyntheticLandmarks(landmarks, worldLandmarks, seconds, aspectRatio),
    });
  }, [handControl, voiceControl]);

  return (
    <div className={`app-shell mode-${appMode}`}>
      <BlossomCanvas />
      <BlossomHud handControl={handControl} voiceControl={voiceControl} />
      {(appMode !== 'main' || giftError) && (
        <Suspense fallback={null}>
          <GiftExperienceOverlay voiceControl={voiceControl} />
        </Suspense>
      )}
      {appMode === 'studio' && (
        <Suspense fallback={null}>
          <GiftStudio />
        </Suspense>
      )}
    </div>
  );
}
