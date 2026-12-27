import { useEffect } from 'react';
import { useHandControl } from './gesture/useHandControl';
import type { Point3D } from './gesture/gestureMath';
import { BlossomCanvas } from './scene/BlossomCanvas';
import { liveTelemetry, useBlossomStore } from './store/useBlossomStore';
import type { CameraPresetId, MineralThemeId } from './types/blossom';
import { BlossomHud } from './ui/BlossomHud';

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
      triggerStartle: () => void;
      setCharging: (charging: boolean) => void;
      injectSpin: (omega: number) => void;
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

  // 监听系统 prefers-reduced-motion 动态变化
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const sync = () => useBlossomStore.getState().setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // 保留并扩展原版 window.gestureBloom 统一控制与自动化验收接口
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
          target: liveTelemetry.targetOpenness,
          current: liveTelemetry.masterOpenness,
          uiOpenness: s.uiOpenness,
          mode: s.mode,
          auto: s.autoBloom,
          palette: s.theme,
          cameraPreset: s.cameraPreset,
          cutaway: s.cutaway,
          pureView: s.pureView,
          soundEnabled: s.soundEnabled,
          lifecycle: s.lifecycle,
          chargeLevel: liveTelemetry.chargeLevel,
          resonanceWave: liveTelemetry.resonanceWave,
          startleLockTimer: liveTelemetry.startleLockTimer,
          spinImpulseVel: liveTelemetry.spinImpulseVel,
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
      triggerStartle: () => useBlossomStore.getState().triggerStartleReflex(),
      setCharging: (charging: boolean) => useBlossomStore.getState().setChargingInput(charging),
      injectSpin: (omega: number) => useBlossomStore.getState().injectSpinImpulse(omega),
      feedLandmarks: (landmarks, worldLandmarks, seconds, aspectRatio) =>
        handControl.feedSyntheticLandmarks(landmarks, worldLandmarks, seconds, aspectRatio),
    });
  }, [handControl]);

  return (
    <div className="app-shell">
      <BlossomCanvas />
      <BlossomHud handControl={handControl} />
    </div>
  );
}
