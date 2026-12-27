import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createHandKinematicsAnalyzer, type Point3D } from './gestureMath';
import { liveTelemetry, useBlossomStore } from '../store/useBlossomStore';
import { MINERAL_THEMES } from '../types/blossom';

const MEDIAPIPE_ASSET_VER = '1.2.0';

const CONNECTIONS: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const CAMERA_ERRORS: Record<string, string> = {
  NotAllowedError: '摄像头权限被拒绝。请在地址栏网站权限及系统隐私设置中允许访问；滑块与鼠标交互仍可完整使用。',
  NotFoundError: '未检测到可用摄像头。请连接设备后重试；滑块与鼠标交互仍可完整使用。',
  NotReadableError: '摄像头可能被其他应用占用。请关闭占用程序后重试；滑块与鼠标交互仍可完整使用。',
  OverconstrainedError: '摄像头不支持当前分辨率约束；滑块与鼠标交互仍可完整使用。',
  SecurityError: '当前环境限制摄像头访问，请通过 127.0.0.1 或 HTTPS 打开；滑块与鼠标交互仍可完整使用。',
};

interface VisionNamespace {
  FilesetResolver: {
    forVisionTasks: (wasmRoot: string) => Promise<unknown>;
  };
  HandLandmarker: {
    createFromOptions: (
      fileset: unknown,
      options: Record<string, unknown>,
    ) => Promise<MainThreadLandmarker>;
  };
}

interface MainThreadLandmarker {
  detectForVideo: (
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
    timestampMs: number,
  ) => { landmarks?: Point3D[][]; worldLandmarks?: Point3D[][] };
  close?: () => void;
}

let visionScriptPromise: Promise<VisionNamespace> | null = null;

function resolveMediapipeUrl(subpath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return new URL(`${normalizedBase}mediapipe/${subpath}`, window.location.href).href;
}

function loadVisionNamespaceOnMainThread(): Promise<VisionNamespace> {
  if (visionScriptPromise) return visionScriptPromise;
  visionScriptPromise = new Promise<VisionNamespace>((resolve, reject) => {
    const win = window as unknown as { Vision?: VisionNamespace };
    if (win.Vision?.FilesetResolver && win.Vision?.HandLandmarker) {
      resolve(win.Vision);
      return;
    }
    const script = document.createElement('script');
    script.src = resolveMediapipeUrl(`vision_bundle.js?v=${MEDIAPIPE_ASSET_VER}`);
    script.async = true;
    script.onload = () => {
      if (win.Vision?.FilesetResolver && win.Vision?.HandLandmarker) {
        resolve(win.Vision);
      } else {
        visionScriptPromise = null;
        reject(new Error('Main-thread Vision bundle did not expose HandLandmarker'));
      }
    };
    script.onerror = () => {
      visionScriptPromise = null;
      reject(new Error('Failed to load vision_bundle.js script'));
    };
    document.head.appendChild(script);
  });
  return visionScriptPromise;
}

export interface HandControlHandle {
  running: boolean;
  start: () => Promise<void>;
  stop: (reason?: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayRef: React.RefObject<HTMLCanvasElement | null>;
  feedSyntheticLandmarks: (
    landmarks: Point3D[] | null,
    worldLandmarks?: Point3D[] | null,
    seconds?: number,
    aspectRatio?: number,
  ) => void;
}

export function useHandControl(): HandControlHandle {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const analyzerRef = useRef(createHandKinematicsAnalyzer(0.86));

  const stateRef = useRef({
    generation: 0,
    running: false,
    active: false,
    busy: false,
    lastVideoTime: -1,
    lastSentAt: 0,
    lastTimestampMs: 0,
    stream: null as MediaStream | null,
    worker: null as Worker | null,
    mainLandmarker: null as MainThreadLandmarker | null,
    mainGlCanvas: null as HTMLCanvasElement | null,
    interval: null as number | null,
    watchdog: null as number | null,
  });

  // 首屏渲染稳定后静默预热本地脚本缓存，避免稍后延迟加载受慢盘或短时抖动影响
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetch(resolveMediapipeUrl(`hand-worker.js?v=${MEDIAPIPE_ASSET_VER}`)).catch(() => {});
      fetch(resolveMediapipeUrl(`vision_bundle.js?v=${MEDIAPIPE_ASSET_VER}`)).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const drawLandmarks = useCallback((points: Point3D[] | null, isPinching: boolean) => {
    const overlay = overlayRef.current;
    const video = videoRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    const w = video?.videoWidth || 480;
    const h = video?.videoHeight || 360;
    if (overlay.width !== w) overlay.width = w;
    if (overlay.height !== h) overlay.height = h;
    ctx.clearRect(0, 0, w, h);
    if (!points || points.length !== 21) return;

    const theme = MINERAL_THEMES[useBlossomStore.getState().theme];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isPinching ? '#F6E2C4' : theme.accentHex;
    ctx.lineWidth = 1.65;
    ctx.globalAlpha = 0.86;

    for (const [a, b] of CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(points[a].x * w, points[a].y * h);
      ctx.lineTo(points[b].x * w, points[b].y * h);
      ctx.stroke();
    }

    ctx.globalAlpha = 1.0;
    for (let i = 0; i < 21; i++) {
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = isTip ? '#F6E2C4' : theme.accentHex;
      ctx.beginPath();
      ctx.arc(points[i].x * w, points[i].y * h, isTip ? 2.8 : 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isPinching) {
      const mx = (points[4].x + points[8].x) * 0.5 * w;
      const my = (points[4].y + points[8].y) * 0.5 * h;
      ctx.strokeStyle = '#E2A265';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(mx, my, 11, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, []);

  const applyTelemetry = useCallback(
    (
      landmarks: Point3D[] | null,
      worldLandmarks: Point3D[] | null | undefined,
      seconds: number,
      aspectRatio: number,
      latencyMs: number,
    ) => {
      const store = useBlossomStore.getState();
      const tel = analyzerRef.current.update(landmarks, worldLandmarks, seconds, aspectRatio, latencyMs);
      liveTelemetry.hand = tel;

      if (tel.detected) {
        if (store.danceMode) {
          store.setDanceMode(false);
        }
        store.setOpennessUnified(tel.openness, { manual: false });
        store.setChargingInput(tel.isPinching);
        if (tel.isStartleTriggered) {
          store.triggerStartleReflex();
        }
        if (Math.abs(tel.swipeVelocityX) > 0.01) {
          store.injectSpinImpulse(tel.swipeVelocityX * 0.45);
        }
        drawLandmarks(landmarks, tel.isPinching);

        let hint = '灵犀追踪中 · 张手绽放 / 握拳闭合 · 👌捏合蓄能';
        if (liveTelemetry.startleLockTimer > 0) {
          hint = '应激护核锁死中 · 请放缓手部动作';
        } else if (tel.isPinching) {
          hint = `发条谐振蓄能 ${Math.round(liveTelemetry.chargeLevel * 100)}% · 松开拇食指释放光脉`;
        }
        store.setCameraStatus({
          cameraPhase: 'tracking',
          handDetected: true,
          handOpennessDisplay: Number(tel.openness.toFixed(2)),
          cameraMessage: hint,
        });
      } else {
        store.setChargingInput(false);
        drawLandmarks(null, false);
        store.setCameraStatus({
          cameraPhase: 'searching',
          handDetected: false,
          handOpennessDisplay: Number(tel.openness.toFixed(2)),
          cameraMessage: '未识别到手部 · 已保持当前开度，请将单手完整放入取景框',
        });
      }
    },
    [drawLandmarks],
  );

  const stop = useCallback(
    (reason = '摄像头已关闭，已保留当前花冠姿态。') => {
      const s = stateRef.current;
      s.generation++;
      s.running = false;
      s.active = false;
      s.busy = false;
      if (s.interval !== null) window.clearInterval(s.interval);
      if (s.watchdog !== null) window.clearTimeout(s.watchdog);
      s.interval = null;
      s.watchdog = null;

      if (s.worker) {
        try {
          s.worker.postMessage({ type: 'close' });
        } catch {}
        s.worker.terminate();
        s.worker = null;
      }
      if (s.mainLandmarker) {
        try {
          s.mainLandmarker.close?.();
        } catch {}
        s.mainLandmarker = null;
      }
      s.mainGlCanvas = null;

      s.stream?.getTracks().forEach((t) => t.stop());
      s.stream = null;

      const video = videoRef.current;
      if (video) {
        video.pause();
        video.srcObject = null;
      }
      drawLandmarks(null, false);
      liveTelemetry.hand = {
        ...liveTelemetry.hand,
        detected: false,
        isPinching: false,
        pinchStrength: 0,
        latencyMs: 0,
      };

      const store = useBlossomStore.getState();
      store.setChargingInput(false);
      if (store.mode === 'gesture' || store.mode === 'camera-pending') {
        store.setMode('manual');
      }
      store.setCameraStatus({
        cameraPhase: 'off',
        handDetected: false,
        handOpennessDisplay: null,
        cameraMessage: reason,
      });
    },
    [drawLandmarks],
  );

  const fail = useCallback(
    (message: string, detail?: unknown) => {
      stop(message);
      useBlossomStore.getState().setCameraStatus({
        cameraPhase: 'error',
        cameraMessage: message,
      });
      if (detail) console.warn('[Blossom HandControl]', detail);
    },
    [stop],
  );

  const start = useCallback(async () => {
    const s = stateRef.current;
    if (s.running) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      fail('当前环境不支持摄像头调用。请使用新版 Edge / Chrome 通过 127.0.0.1 或 HTTPS 访问；滑块与鼠标仍可使用。');
      return;
    }

    const ticket = ++s.generation;
    s.running = true;
    const store = useBlossomStore.getState();
    store.setMode('camera-pending');
    store.setCameraStatus({
      cameraPhase: 'permission',
      cameraMessage: '等待浏览器摄像头授权…',
    });
    analyzerRef.current.reset(liveTelemetry.targetOpenness);

    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 },
        },
      });
      if (ticket !== s.generation) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }

      s.stream = acquired;
      for (const track of acquired.getVideoTracks()) {
        track.addEventListener(
          'ended',
          () => {
            if (ticket === s.generation) {
              fail('摄像头视频流已中断，请重新开启；滑块与鼠标交互仍可使用。');
            }
          },
          { once: true },
        );
      }

      const video = videoRef.current;
      if (!video) {
        fail('取景器未就绪，请重试。');
        return;
      }
      video.srcObject = acquired;

      const playTimeout = new Promise<never>((_, reject) => {
        s.watchdog = window.setTimeout(() => reject(new Error('视频流启动超时')), 15000);
      });
      await Promise.race([video.play(), playTimeout]);
      if (ticket !== s.generation) return;
      if (s.watchdog !== null) window.clearTimeout(s.watchdog);

      useBlossomStore.getState().setCameraStatus({
        cameraPhase: 'loading',
        cameraMessage: '正在唤醒本地离线手势识别引擎…',
      });

      const workerUrl = resolveMediapipeUrl(`hand-worker.js?v=${MEDIAPIPE_ASSET_VER}`);

      // 先做轻量本地服务连通性预检：若用户已关闭 start.cmd 命令行窗口，立即给出明确指引
      try {
        const probeResp = await fetch(workerUrl);
        if (!probeResp.ok) {
          fail(`本地手势脚本响应异常 (HTTP ${probeResp.status})，请刷新页面后重试；滑块仍可使用。`);
          return;
        }
      } catch (netErr) {
        const isLocalHost =
          window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        fail(
          isLocalHost
            ? '本地服务连接已断开：请保持 start.cmd 命令行窗口处于开启状态，重新运行后刷新网页再试。'
            : '手势引擎资源加载失败，请检查网络连接后刷新页面重试；滑块与触屏/鼠标交互仍可使用。',
          netErr,
        );
        return;
      }
      if (ticket !== s.generation) return;

      const activateReadyState = (captureFn: () => void, hz = 16) => {
        if (s.watchdog !== null) window.clearTimeout(s.watchdog);
        s.watchdog = null;
        s.active = true;
        s.busy = false;
        s.lastVideoTime = -1;
        const st = useBlossomStore.getState();
        st.setMode('gesture');
        st.setCameraStatus({
          cameraPhase: 'searching',
          handOpennessDisplay: Number(liveTelemetry.targetOpenness.toFixed(2)),
          cameraMessage: '手势引擎就绪 · 请将单手放入画面（张手盛开 / 握拳收拢 / 👌捏合蓄能）',
        });
        if (s.interval !== null) window.clearInterval(s.interval);
        s.interval = window.setInterval(captureFn, 1000 / hz);
      };

      // 主线程兜底推理路径（当浏览器/显卡驱动禁用 Worker OffscreenCanvas WebGL 或拦截 Worker 时无缝接管）
      let fallbackStarted = false;
      const bootMainThreadFallback = async (reasonDetail?: unknown) => {
        if (fallbackStarted || ticket !== s.generation) return;
        fallbackStarted = true;
        if (reasonDetail) {
          console.info('[Blossom HandControl] Switching to main-thread MediaPipe fallback:', reasonDetail);
        }
        if (s.worker) {
          try {
            s.worker.terminate();
          } catch {}
          s.worker = null;
        }

        try {
          const VisionNS = await loadVisionNamespaceOnMainThread();
          if (ticket !== s.generation) return;
          const files = await VisionNS.FilesetResolver.forVisionTasks(resolveMediapipeUrl('wasm'));
          if (ticket !== s.generation) return;
          const glCanvas = document.createElement('canvas');
          glCanvas.width = 480;
          glCanvas.height = 360;
          const lm = await VisionNS.HandLandmarker.createFromOptions(files, {
            baseOptions: {
              modelAssetPath: resolveMediapipeUrl('hand_landmarker.task'),
              delegate: 'CPU',
            },
            canvas: glCanvas,
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6,
            minTrackingConfidence: 0.6,
          });
          if (ticket !== s.generation) {
            lm.close?.();
            return;
          }
          s.mainLandmarker = lm;
          s.mainGlCanvas = glCanvas;

          const captureMainThread = () => {
            if (ticket !== s.generation || !s.active || document.hidden || !video || video.readyState < 2 || !s.mainLandmarker) {
              return;
            }
            if (video.currentTime === s.lastVideoTime) return;
            s.lastVideoTime = video.currentTime;
            const t0 = performance.now();
            const ts = Math.max(t0, s.lastTimestampMs + 1);
            s.lastTimestampMs = ts;
            try {
              const result = s.mainLandmarker.detectForVideo(video, ts);
              const latency = performance.now() - t0;
              const aspect = (video.videoWidth || 640) / Math.max(video.videoHeight || 480, 1);
              applyTelemetry(
                result?.landmarks?.[0] || null,
                result?.worldLandmarks?.[0] || null,
                performance.now() / 1000,
                aspect,
                latency,
              );
            } catch (err) {
              console.warn('[Blossom HandControl] Main-thread frame skipped:', err);
            }
          };

          activateReadyState(captureMainThread, 15);
        } catch (fallbackErr) {
          const errMsg = String((fallbackErr as { message?: string })?.message || fallbackErr || '');
          fail(
            `本地手势引擎初始化失败（${errMsg.slice(0, 72) || '请检查浏览器硬件加速设置'}）；滑块与鼠标交互仍可使用。`,
            fallbackErr,
          );
        }
      };

      s.watchdog = window.setTimeout(() => {
        if (ticket === s.generation && !s.active) {
          fail('本地手势模型初始化超时，请重试；滑块与鼠标交互仍可使用。');
        }
      }, 45000);

      let worker: Worker;
      try {
        worker = new Worker(workerUrl);
        s.worker = worker;
      } catch (workerCtorErr) {
        await bootMainThreadFallback(workerCtorErr);
        return;
      }

      const captureWorkerFrame = async () => {
        if (ticket !== s.generation || !s.active || document.hidden || !video || video.readyState < 2 || !s.worker) {
          return;
        }
        if (s.busy) {
          if (performance.now() - s.lastSentAt > 15000) {
            fail('手势推理响应超时，请重新开启摄像头；滑块仍可使用。');
          }
          return;
        }
        if (video.currentTime === s.lastVideoTime) return;
        s.lastVideoTime = video.currentTime;
        s.busy = true;
        s.lastSentAt = performance.now();

        try {
          const vw = video.videoWidth || 640;
          const vh = video.videoHeight || 480;
          const bitmap = await createImageBitmap(video, {
            resizeWidth: 480,
            resizeHeight: Math.max(1, Math.round((480 * vh) / vw)),
          });
          if (ticket !== s.generation || !s.worker) {
            bitmap.close();
            return;
          }
          const ts = Math.max(performance.now(), s.lastTimestampMs + 1);
          s.lastTimestampMs = ts;
          s.worker.postMessage({ type: 'frame', bitmap, timestamp: ts }, [bitmap]);
        } catch (err) {
          s.busy = false;
          if (ticket === s.generation) {
            fail('无法读取摄像头帧画面；滑块仍可使用。', err);
          }
        }
      };

      worker.onerror = (ev) => {
        ev.preventDefault();
        if (ticket !== s.generation) return;
        // 若初始化阶段 Worker 报错，自动无缝切换至主线程推理兜底，绝不直接中断用户体验
        if (!s.active) {
          void bootMainThreadFallback(ev.message || 'Worker startup error');
        } else {
          // 运行期非致命异步警告仅复位 busy 标志继续下一帧，不杀死实时视频流
          s.busy = false;
          console.warn('[Blossom HandControl] Non-fatal worker runtime warning:', ev.message);
        }
      };

      worker.onmessage = ({ data }) => {
        if (ticket !== s.generation || !data) return;
        if (data.type === 'ready') {
          activateReadyState(captureWorkerFrame, 16);
        } else if (data.type === 'fallback-main-thread') {
          void bootMainThreadFallback(data.detail);
        } else if (data.type === 'result') {
          s.busy = false;
          const latency = performance.now() - s.lastSentAt;
          const aspect = (video.videoWidth || 640) / Math.max(video.videoHeight || 480, 1);
          applyTelemetry(data.landmarks, data.worldLandmarks, performance.now() / 1000, aspect, latency);
        } else if (data.type === 'error') {
          s.busy = false;
          if (!s.active) {
            void bootMainThreadFallback(data.detail);
          } else {
            fail('手势推理中断，请重新开启摄像头；滑块仍可使用。', data.detail);
          }
        }
      };

      worker.postMessage({ type: 'init' });
    } catch (err) {
      if (ticket !== s.generation) return;
      const errName = (err as { name?: string })?.name || '';
      fail(
        CAMERA_ERRORS[errName] || '摄像头启动失败，请检查设备与浏览器权限；滑块与鼠标交互仍可完整使用。',
        err,
      );
    }
  }, [applyTelemetry, fail]);

  const mode = useBlossomStore((st) => st.mode);
  useEffect(() => {
    if (mode === 'manual' || mode === 'auto') {
      if (stateRef.current.running) {
        stop(mode === 'auto' ? '已切换至自动呼吸模式，摄像头已安全释放。' : '已切回手动滑块模式，摄像头已安全释放。');
      } else {
        const st = useBlossomStore.getState();
        if (st.cameraPhase === 'tracking' || st.cameraPhase === 'searching') {
          drawLandmarks(null, false);
          liveTelemetry.hand = {
            ...liveTelemetry.hand,
            detected: false,
            isPinching: false,
            pinchStrength: 0,
            latencyMs: 0,
          };
          st.setCameraStatus({
            cameraPhase: 'off',
            handDetected: false,
            handOpennessDisplay: null,
            cameraMessage: '点击开启后才请求权限；仅在本机离线识别，也可随时使用滑块与鼠标交互。',
          });
        }
      }
    }
  }, [mode, stop, drawLandmarks]);

  useEffect(() => {
    const onPageHide = () => stop('页面离开，摄像头已关闭。');
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      stop();
    };
  }, [stop]);

  const feedSyntheticLandmarks = useCallback(
    (landmarks: Point3D[] | null, worldLandmarks?: Point3D[] | null, seconds?: number, aspectRatio = 4 / 3) => {
      const st = useBlossomStore.getState();
      if (st.mode !== 'gesture') {
        st.setMode('gesture');
      }
      const t = seconds ?? performance.now() / 1000;
      applyTelemetry(landmarks, worldLandmarks ?? landmarks, t, aspectRatio, 4.2);
    },
    [applyTelemetry],
  );

  return useMemo(
    () => ({
      get running() {
        return stateRef.current.running;
      },
      start,
      stop,
      videoRef,
      overlayRef,
      feedSyntheticLandmarks,
    }),
    [start, stop, feedSyntheticLandmarks],
  );
}
