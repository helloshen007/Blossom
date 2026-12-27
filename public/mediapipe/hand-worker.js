/* 本地离线经典 Worker：在独立线程中运行 MediaPipe Hand Landmarker (@mediapipe/tasks-vision@1.2.0) */
let landmarker = null;

// 拦截 Google Closure 内部非致命遥测异步异常 (severity === "incident")，防止触发主线程 worker.onerror 误中断摄像头
self.addEventListener('error', (event) => {
  const err = event?.error;
  if (err && err.__closure__error__context__984382?.severity === 'incident') {
    event.preventDefault();
    return;
  }
});

self.onmessage = async ({ data }) => {
  if (!data) return;

  if (data.type === 'close') {
    try {
      landmarker?.close?.();
    } catch {}
    landmarker = null;
    return;
  }

  if (data.type === 'init') {
    try {
      if (typeof OffscreenCanvas === 'undefined') {
        self.postMessage({ type: 'fallback-main-thread', detail: 'OffscreenCanvas unsupported' });
        return;
      }
      const probeCanvas = new OffscreenCanvas(16, 16);
      const glProbe = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (!glProbe) {
        self.postMessage({
          type: 'fallback-main-thread',
          detail: 'Worker OffscreenCanvas WebGL unavailable',
        });
        return;
      }

      self.exports = self.exports || {};
      importScripts('./vision_bundle.js?v=1.2.0');
      const VisionNS = self.Vision || self.exports || self;
      const FilesetResolver = VisionNS.FilesetResolver;
      const HandLandmarker = VisionNS.HandLandmarker;
      if (!FilesetResolver || !HandLandmarker) {
        throw new Error('MediaPipe Vision namespace missing FilesetResolver/HandLandmarker');
      }

      const wasmBaseUrl = new URL('./wasm', self.location.href).href;
      const modelAssetUrl = new URL('./hand_landmarker.task', self.location.href).href;
      const files = await FilesetResolver.forVisionTasks(wasmBaseUrl);
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: modelAssetUrl,
          delegate: 'CPU',
        },
        canvas: new OffscreenCanvas(480, 360),
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({
        type: 'fallback-main-thread',
        detail: String(error?.message || error),
      });
    }
    return;
  }

  if (data.type === 'frame') {
    try {
      if (!landmarker) {
        self.postMessage({ type: 'result', landmarks: null, worldLandmarks: null });
        return;
      }
      const result = landmarker.detectForVideo(data.bitmap, data.timestamp);
      self.postMessage({
        type: 'result',
        landmarks: result?.landmarks?.[0] || null,
        worldLandmarks: result?.worldLandmarks?.[0] || null,
      });
    } catch (error) {
      self.postMessage({
        type: 'error',
        phase: 'inference',
        detail: String(error?.message || error),
      });
    } finally {
      try {
        data.bitmap?.close?.();
      } catch {}
    }
  }
};
