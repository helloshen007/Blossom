import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEdgePage } from './cdp-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

function ensureOfflineHandModel() {
  const dstTask = path.join(ROOT, 'public', 'mediapipe', 'hand_landmarker.task');
  const distTask = path.join(DIST_DIR, 'mediapipe', 'hand_landmarker.task');
  const srcTask = process.env.MEDIAPIPE_TASK_SRC || '';

  if (!fs.existsSync(dstTask) && srcTask && fs.existsSync(srcTask)) {
    fs.mkdirSync(path.dirname(dstTask), { recursive: true });
    fs.copyFileSync(srcTask, dstTask);
  }
  if (fs.existsSync(dstTask) && fs.existsSync(DIST_DIR) && !fs.existsSync(distTask)) {
    fs.mkdirSync(path.dirname(distTask), { recursive: true });
    fs.copyFileSync(dstTask, distTask);
  }
  return {
    publicModelPresent: fs.existsSync(dstTask),
    distModelPresent: fs.existsSync(distTask),
    modelBytes: fs.existsSync(dstTask) ? fs.statSync(dstTask).size : 0,
  };
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function runSuite(roundName = 'round1') {
  const outDir = path.join(ROOT, 'checks', 'artifacts', roundName);
  fs.mkdirSync(outDir, { recursive: true });

  const modelStatus = ensureOfflineHandModel();
  const { server, url } = await startStaticServer(DIST_DIR);

  const report = {
    round: roundName,
    timestamp: new Date().toISOString(),
    modelStatus,
    gpu: null,
    performance: null,
    interactions: {},
    cameraFallbacks: {},
    screenshots: [],
    consoleWarningsOrErrors: [],
    pageErrors: [],
  };

  try {
    await withEdgePage(
      async (page) => {
        await page.goto(url, 1800);

        // 等待 WebGL 画布与 window.gestureBloom 初始化就绪
        for (let i = 0; i < 40; i++) {
          const ready = await page.evaluate(`Boolean(window.gestureBloom && document.querySelector('canvas'))`);
          if (ready) break;
          await page.wait(150);
        }
        await page.wait(800);

        // 1. 记录真实 GPU 与 WebGL2 硬件信息
        report.gpu = await page.evaluate(`(() => {
          const c = document.querySelector('canvas');
          const gl = c.getContext('webgl2');
          const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
          return {
            width: c.width,
            height: c.height,
            clientWidth: c.clientWidth,
            clientHeight: c.clientHeight,
            dpr: window.devicePixelRatio,
            vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl?.getParameter(gl.VENDOR),
            renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER),
            maxSamples: gl?.getParameter(gl.MAX_SAMPLES),
          };
        })()`);

        const snap = async (name) => {
          const file = path.join(outDir, `${name}.jpg`);
          await page.screenshot(file, 'jpeg', 93);
          report.screenshots.push(file);
          return file;
        };

        // ==================== 20 项强制真实视觉状态覆盖 ====================
        // 01. 默认首屏 (0.86, 月光主题, 花冠全景 + HUD)
        await snap('01-default-home');

        // 测量首屏连续 1.8 秒真实帧率与 P95 帧时间
        const perf = await page.evaluate(`new Promise((resolve) => {
          const deltas = [];
          let last = performance.now();
          const start = last;
          function tick(now) {
            deltas.push(now - last);
            last = now;
            if (now - start < 1800) requestAnimationFrame(tick);
            else {
              const valid = deltas.slice(2);
              const avgMs = valid.reduce((a, b) => a + b, 0) / Math.max(valid.length, 1);
              const sorted = [...valid].sort((a, b) => a - b);
              const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || avgMs;
              const st = window.gestureBloom.getState();
              resolve({
                measuredFps: Number((1000 / Math.max(avgMs, 0.1)).toFixed(1)),
                avgFrameMs: Number(avgMs.toFixed(2)),
                p95FrameMs: Number(p95Ms.toFixed(2)),
                drawCalls: st.drawCalls,
                triangles: st.triangles,
                geometries: st.geometries,
                textures: st.textures,
              });
            }
          }
          requestAnimationFrame(tick);
        })`);
        report.performance = perf;

        // 固定一致主视角做 5 档开合度对比 (02 ~ 06)
        await page.evaluate(`window.gestureBloom.setCameraView({ azimuth: 0.24, polar: 1.21, distance: 8.55, targetY: -0.14, immediate: true })`);
        for (const [code, val] of [
          ['02-open-000-closed', 0.0],
          ['03-open-025', 0.25],
          ['04-open-050', 0.5],
          ['05-open-075', 0.75],
          ['06-open-100-full', 1.0],
        ]) {
          await page.evaluate(`window.gestureBloom.setOpenness(${val}, { manual: true, immediate: true })`);
          await page.wait(220);
          await snap(code);
        }

        // 多角度空间构图与微距结构检视 (07 ~ 13)
        const cameraPoses = [
          ['07-angle-front', { azimuth: 0.0, polar: 1.32, distance: 8.25, targetY: -0.10, immediate: true }],
          ['08-angle-45deg-side', { azimuth: 0.785, polar: 1.22, distance: 8.35, targetY: -0.10, immediate: true }],
          ['09-angle-top-down', { azimuth: 0.18, polar: 0.26, distance: 7.5, targetY: 0.35, immediate: true }],
          ['10-angle-bottom-chamber', { azimuth: 1.18, polar: 1.22, distance: 3.68, targetY: -0.98, immediate: true }],
          ['11-macro-crystal-petal', { azimuth: 0.42, polar: 1.15, distance: 3.25, targetY: 0.55, immediate: true }],
          ['12-macro-gimbal-seed', { azimuth: 0.16, polar: 1.08, distance: 2.75, targetY: 0.76, immediate: true }],
          ['13-macro-gears-hydraulics', { azimuth: 1.309, polar: 1.56, distance: 2.85, targetY: -0.88, immediate: true }],
        ];
        for (const [name, pose] of cameraPoses) {
          await page.evaluate(`window.gestureBloom.setCameraView(${JSON.stringify(pose)})`);
          await page.wait(240);
          await snap(name);
        }

        // 三大物理矿物光学主题对比 (14 ~ 16) —— 保持同一机位、同一开度 0.92
        await page.evaluate(`window.gestureBloom.setOpenness(0.92, { manual: true, immediate: true }); window.gestureBloom.setCameraView({ azimuth: 0.24, polar: 1.19, distance: 8.25, targetY: -0.10, immediate: true });`);
        for (const [name, th] of [
          ['14-theme-ocean-moonlight', 'ocean'],
          ['15-theme-rose-twilight', 'rose'],
          ['16-theme-amber-dawn', 'amber'],
        ]) {
          await page.evaluate(`window.gestureBloom.setTheme('${th}')`);
          await page.wait(850); // 等待指数阻尼平滑过渡完成
          await snap(name);
        }
        await page.evaluate(`window.gestureBloom.setTheme('ocean')`);
        await page.wait(650);

        // 17. 传动透视模式 (Dithered Cutaway) —— 斜俯 3/4 钟表检视机位透过滑环点阵直视 18T 太阳轮、3x12T 青铜行星轮与 75° 狭缝擒纵机构
        await page.evaluate(`window.gestureBloom.setCameraView({ azimuth: 1.18, polar: 1.16, distance: 3.65, targetY: -1.00, immediate: true }); window.gestureBloom.setCutaway(true);`);
        await page.wait(650);
        await snap('17-cutaway-mechanism');
        await page.evaluate(`window.gestureBloom.setCutaway(false)`);
        await page.wait(400);

        // 18. 纯净观赏模式 (V 键切换)
        await page.evaluate(`window.gestureBloom.setCameraView({ azimuth: 0.24, polar: 1.21, distance: 8.55, targetY: -0.14, immediate: true }); window.gestureBloom.setPureView(true);`);
        await page.wait(500);
        await snap('18-pure-view');
        await page.evaluate(`window.gestureBloom.setPureView(false)`);
        await page.wait(450);

        // ==================== 动态交互与五大生命玩法端到端验证 ====================
        // A) 三大基础控制切换测试 (滑块 -> 自动呼吸 -> 合成手势连续开闭 -> 丢手保持)
        await page.evaluate(`window.gestureBloom.setAutoBloom(true)`);
        const autoT0 = await page.evaluate(`window.gestureBloom.getState().target`);
        await page.wait(900);
        const autoT1 = await page.evaluate(`window.gestureBloom.getState().target`);
        report.interactions.autoBloomMoving = Math.abs(autoT1 - autoT0) > 0.02;

        // 合成关键点测试：张手 -> 👌捏合蓄能 -> 松开黄金叶脉谐振脉冲 -> 突刺应激护核连续帧
        const synthResults = await page.evaluate(`(async () => {
          const delay = (ms) => new Promise((r) => setTimeout(r, ms));
          function mkHand(kind, scale = 0.16, ox = 0.5, oy = 0.5) {
            const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
            const put = (i, x, y, z = 0) => { pts[i] = { x: ox + x * scale, y: oy - y * scale, z: z * scale }; };
            const chain = (baseIdx, tipIdx, i1, i2, tipX, tipY, tipZ = 0) => {
              const b = pts[baseIdx];
              const tx = ox + tipX * scale;
              const ty = oy - tipY * scale;
              const tz = tipZ * scale;
              pts[i1] = { x: b.x + (tx - b.x) * 0.36, y: b.y + (ty - b.y) * 0.36, z: b.z + (tz - b.z) * 0.36 };
              pts[i2] = { x: b.x + (tx - b.x) * 0.70, y: b.y + (ty - b.y) * 0.70, z: b.z + (tz - b.z) * 0.70 };
              pts[tipIdx] = { x: tx, y: ty, z: tz };
            };
            put(0, 0, -1.0, 0);
            put(1, -0.35, -0.72, -0.02);
            put(5, -0.55, 0, 0);
            put(9, -0.15, 0.15, 0);
            put(13, 0.25, 0.05, 0);
            put(17, 0.58, -0.15, 0);
            if (kind === 'open') {
              chain(1, 4, 2, 3, -1.4, -0.2);
              chain(5, 8, 6, 7, -0.8, 1.5);
              chain(9, 12, 10, 11, -0.25, 1.9);
              chain(13, 16, 14, 15, 0.3, 1.7);
              chain(17, 20, 18, 19, 0.85, 1.2);
            } else if (kind === 'fist') {
              chain(1, 4, 2, 3, -0.2, -0.35);
              chain(5, 8, 6, 7, -0.3, -0.2);
              chain(9, 12, 10, 11, -0.1, -0.1);
              chain(13, 16, 14, 15, 0.1, -0.12);
              chain(17, 20, 18, 19, 0.3, -0.2);
            } else if (kind === 'pinch') {
              chain(1, 4, 2, 3, -0.52, 0.52, -0.05);
              chain(5, 8, 6, 7, -0.48, 0.56, -0.04);
              chain(9, 12, 10, 11, -0.20, 1.88, 0);
              chain(13, 16, 14, 15, 0.30, 1.72, 0);
              chain(17, 20, 18, 19, 0.84, 1.22, 0);
            }
            return pts;
          }

          let t = 100;
          // 1. 张手盛开 + 掌心偏右上方（测试万向节凝视追随）
          for (let i = 0; i < 16; i++) {
            t += 0.06;
            const h = mkHand('open', 0.16, 0.32, 0.36);
            window.gestureBloom.feedLandmarks(h, h, t, 4 / 3);
            await delay(30);
          }
          const openState = window.gestureBloom.getState();

          // 2. 丢手保持测试
          window.gestureBloom.feedLandmarks(null, null, t + 0.1, 4 / 3);
          await delay(120);
          const lostHandState = window.gestureBloom.getState();

          // 3. 👌 正交捏合蓄能 0.7s -> 松开触发黄金叶脉谐振波
          for (let i = 0; i < 14; i++) {
            t += 0.06;
            const h = mkHand('pinch', 0.16, 0.48, 0.48);
            window.gestureBloom.feedLandmarks(h, h, t, 4 / 3);
            await delay(45);
          }
          const chargingState = window.gestureBloom.getState();

          // 松开捏合回到张手 -> 触发 resonanceWave，等待 320ms 捕捉黄金激光光脉行波至花瓣中段峰值！
          t += 0.06;
          const releaseH = mkHand('open', 0.16, 0.48, 0.48);
          window.gestureBloom.feedLandmarks(releaseH, releaseH, t, 4 / 3);
          await delay(320);
          const resonanceState = window.gestureBloom.getState();

          return {
            openTarget: openState.target,
            gazeDetected: openState.hand.detected && openState.hand.palmRoll > 0.05,
            lostHandHeldValue: Math.abs(lostHandState.target - openState.target) < 0.01,
            chargingLifecycle: chargingState.lifecycle,
            chargeAccumulated: chargingState.chargeLevel > 0.25,
            opennessLockedDuringPinch: chargingState.target > 0.85,
            resonanceTriggered: resonanceState.resonanceWave > 0.20,
          };
        })()`);
        report.interactions.syntheticHandChain = synthResults;
        await snap('21-motion-resonance-pulse');

        // 3b. 花琴拨粉微浪与连续帧测试（待谐振波自然衰减后，光标连续掠过花冠边缘）
        await page.wait(1450);
        await page.evaluate(`window.gestureBloom.setOpenness(0.92, { manual: true, immediate: true })`);
        await page.mouseMove(790, 415);
        await page.wait(180);
        await snap('24a-motion-strum-step1');
        await page.mouseMove(885, 395);
        await page.wait(220);
        const strumState = await page.evaluate(`window.gestureBloom.getState()`);
        report.interactions.corollaStrum = {
          lifecycle: strumState.lifecycle,
          active: strumState.lifecycle === 'strum',
        };
        await snap('24b-motion-strum-step2');

        // 3c. 挥手惯性旋花测试
        const spinBefore = await page.evaluate(`window.gestureBloom.getState().spinImpulseVel`);
        await page.evaluate(`window.gestureBloom.injectSpin(1.25)`);
        await page.wait(120);
        const spinPeak = await page.evaluate(`window.gestureBloom.getState().spinImpulseVel`);
        await page.wait(600);
        const spinDecayed = await page.evaluate(`window.gestureBloom.getState().spinImpulseVel`);
        report.interactions.spinMomentum = {
          spinBefore,
          spinPeak,
          spinDecayed,
          injectedAndDamped: spinPeak > 0.7 && spinDecayed < spinPeak && spinDecayed > 0.05,
        };

        // 4. 突刺应激护核连续帧捕捉（触发前盛开 -> 突刺完全锁死 -> 试探微启观察）
        await page.evaluate(`window.gestureBloom.setOpenness(0.95, { manual: true, immediate: true })`);
        await page.wait(180);
        await page.evaluate(`window.gestureBloom.triggerStartle()`);
        await page.wait(750);
        const startledMid = await page.evaluate(`window.gestureBloom.getState()`);
        await snap('22-motion-startle-shield');
        await page.wait(1150);
        const peekingMid = await page.evaluate(`window.gestureBloom.getState()`);
        await snap('23-motion-cautious-peek');
        report.interactions.startleReflex = {
          closedRapidly: startledMid.current < 0.08 && startledMid.lifecycle === 'startled',
          peekedCautiously:
            peekingMid.lifecycle === 'peeking' && peekingMid.current > 0.14 && peekingMid.current < 0.32,
          lockedOpenness: Number(startledMid.current.toFixed(3)),
          peekOpenness: Number(peekingMid.current.toFixed(3)),
        };

        // 等待应激恢复后还原盛开态测试移动端竖屏与横屏 (19 ~ 20)
        await page.wait(1000);
        await page.evaluate(`window.gestureBloom.setOpenness(0.86, { manual: true, immediate: true }); window.gestureBloom.setCameraView({ azimuth: 0.24, polar: 1.21, distance: 8.55, targetY: -0.14, immediate: true });`);

        // 19. 移动端竖屏 (390x844, DPR 2)
        await page.setViewport(390, 844, 2, true);
        await page.wait(500);
        const mobilePortraitLayout = await page.evaluate(`({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        })`);
        await snap('19-mobile-portrait-390x844');

        // 20. 移动端横屏 (844x390, DPR 2)
        await page.setViewport(844, 390, 2, true);
        await page.wait(500);
        const mobileLandscapeLayout = await page.evaluate(`({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        })`);
        await snap('20-mobile-landscape-844x390');
        report.interactions.responsive = { mobilePortraitLayout, mobileLandscapeLayout };

        // 恢复桌面视口，执行 15 轮全模式/主题/透视高频切换 GPU 内存零泄漏压力测试 + 摄像头拒绝/无设备安全回退
        await page.setViewport(1440, 900, 1, false);
        await page.wait(300);
        report.interactions.memoryStability = await page.evaluate(`(async () => {
          const delay = (ms) => new Promise((r) => setTimeout(r, ms));
          const before = window.gestureBloom.getState();
          const themes = ['ocean', 'rose', 'amber'];
          const presets = ['crown', 'core', 'mechanism'];
          for (let i = 0; i < 15; i++) {
            window.gestureBloom.setTheme(themes[i % 3]);
            window.gestureBloom.setCameraPreset(presets[i % 3]);
            window.gestureBloom.setCutaway(i % 2 === 0);
            window.gestureBloom.setPureView(i % 3 === 0);
            window.gestureBloom.setAutoBloom(i % 2 === 1);
            window.gestureBloom.setOpenness((i % 5) * 0.25, { manual: i % 2 === 0 });
            await delay(25);
          }
          window.gestureBloom.setCutaway(false);
          window.gestureBloom.setPureView(false);
          window.gestureBloom.setAutoBloom(false);
          window.gestureBloom.setTheme('ocean');
          window.gestureBloom.setCameraPreset('crown');
          window.gestureBloom.setOpenness(0.86, { manual: true, immediate: true });
          await delay(700);
          const after = window.gestureBloom.getState();
          return {
            geometriesBefore: before.geometries,
            geometriesAfter: after.geometries,
            texturesBefore: before.textures,
            texturesAfter: after.textures,
            zeroLeak: before.geometries === after.geometries && before.textures === after.textures,
          };
        })()`);
        report.cameraFallbacks = await page.evaluate(`(async () => {
          const orig = navigator.mediaDevices?.getUserMedia;
          const results = {};
          try {
            Object.defineProperty(navigator, 'mediaDevices', {
              configurable: true,
              value: {
                getUserMedia: async () => {
                  const e = new Error('Permission denied');
                  e.name = 'NotAllowedError';
                  throw e;
                },
              },
            });
            document.querySelector('#camera-toggle').click();
            await new Promise((r) => setTimeout(r, 180));
            results.notAllowed = {
              state: document.querySelector('#camera-status').dataset.state,
              text: document.querySelector('#camera-status').textContent,
            };

            Object.defineProperty(navigator, 'mediaDevices', {
              configurable: true,
              value: {
                getUserMedia: async () => {
                  const e = new Error('Device not found');
                  e.name = 'NotFoundError';
                  throw e;
                },
              },
            });
            document.querySelector('#camera-toggle').click();
            await new Promise((r) => setTimeout(r, 180));
            results.notFound = {
              state: document.querySelector('#camera-status').dataset.state,
              text: document.querySelector('#camera-status').textContent,
            };

            // 确认拒绝后滑块依然完全可用
            window.gestureBloom.setOpenness(0.62, { manual: true });
            results.sliderStillWorksAfterDeny = Math.abs(window.gestureBloom.getState().target - 0.62) < 1e-4;

            // 真实本地离线 MediaPipe WebWorker + WASM + hand_landmarker.task 端到端推理与并发帧率基准
            const mockCanvas = document.createElement('canvas');
            mockCanvas.width = 640;
            mockCanvas.height = 480;
            const mctx = mockCanvas.getContext('2d');
            let frameTick = 0;
            const drawTimer = window.setInterval(() => {
              frameTick++;
              mctx.fillStyle = '#090f1a';
              mctx.fillRect(0, 0, 640, 480);
              mctx.fillStyle = '#c8a878';
              mctx.beginPath();
              mctx.arc(320 + Math.sin(frameTick * 0.15) * 80, 240, 48, 0, Math.PI * 2);
              mctx.fill();
            }, 33);

            try {
              const stream = mockCanvas.captureStream(24);
              Object.defineProperty(navigator, 'mediaDevices', {
                configurable: true,
                value: {
                  getUserMedia: async () => stream,
                },
              });

              const tStart = performance.now();
              document.querySelector('#camera-toggle').click();

              let workerReadyMs = null;
              for (let k = 0; k < 120; k++) {
                await new Promise((r) => setTimeout(r, 100));
                const st = window.gestureBloom.getState();
                if (st.camera.phase === 'searching' || st.camera.phase === 'tracking' || st.camera.phase === 'error') {
                  workerReadyMs = Number((performance.now() - tStart).toFixed(1));
                  break;
                }
              }

              // 等待首帧真实 WASM detectForVideo 推理完成
              for (let k = 0; k < 40; k++) {
                if (window.gestureBloom.getState().hand.latencyMs > 0) break;
                await new Promise((r) => setTimeout(r, 60));
              }

              // 在离线 MediaPipe Worker 16Hz 持续对视频帧执行 CPU WASM 推理的同时，实测主线程 WebGL 帧率与推理延迟
              const concurrentPerf = await new Promise((resolve) => {
                const deltas = [];
                const latencies = [];
                let lastLat = -1;
                let last = performance.now();
                const start = last;
                function sample(now) {
                  deltas.push(now - last);
                  last = now;
                  const lat = window.gestureBloom.getState().hand.latencyMs;
                  if (lat > 0 && lat !== lastLat) {
                    lastLat = lat;
                    latencies.push(lat);
                  }
                  if (now - start < 1400) requestAnimationFrame(sample);
                  else {
                    const valid = deltas.slice(2);
                    const avgMs = valid.reduce((a, b) => a + b, 0) / Math.max(valid.length, 1);
                    const sorted = [...valid].sort((a, b) => a - b);
                    const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || avgMs;
                    const avgLat = latencies.length
                      ? latencies.reduce((a, b) => a + b, 0) / latencies.length
                      : 0;
                    resolve({
                      fpsWithWorkerActive: Number((1000 / Math.max(avgMs, 0.1)).toFixed(1)),
                      avgFrameMsWithWorkerActive: Number(avgMs.toFixed(2)),
                      p95FrameMsWithWorkerActive: Number(p95Ms.toFixed(2)),
                      avgInferenceLatencyMs: Number(avgLat.toFixed(2)),
                      inferenceFramesCompleted: latencies.length,
                    });
                  }
                }
                requestAnimationFrame(sample);
              });

              const stateWhileRunning = window.gestureBloom.getState();
              // 再次点击关闭摄像头，验证 Worker 与 MediaStreamTrack 彻底释放
              document.querySelector('#camera-toggle').click();
              await new Promise((r) => setTimeout(r, 120));
              const stateAfterStop = window.gestureBloom.getState();

              results.offlineWorkerLiveStream = {
                workerReady: stateWhileRunning.camera.phase === 'searching' || stateWhileRunning.camera.phase === 'tracking',
                phaseWhileRunning: stateWhileRunning.camera.phase,
                workerInitMs: workerReadyMs,
                ...concurrentPerf,
                cleanStop: stateAfterStop.camera.phase === 'off' && !stateAfterStop.camera.running,
              };
            } finally {
              window.clearInterval(drawTimer);
            }
          } finally {
            if (orig) {
              Object.defineProperty(navigator, 'mediaDevices', {
                configurable: true,
                value: { getUserMedia: orig },
              });
            }
          }
          return results;
        })()`);

        report.consoleWarningsOrErrors = page.consoleLogs.filter((l) =>
          ['error', 'warning'].includes(l.type),
        );
        report.pageErrors = page.pageErrors;
      },
      { width: 1440, height: 900, dpr: 1 },
    );
  } finally {
    server.close();
  }

  const reportPath = path.join(outDir, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log('BLOSSOM_VERIFY_SUMMARY:', JSON.stringify({
    gpu: report.gpu,
    performance: report.performance,
    interactions: report.interactions,
    cameraFallbacks: report.cameraFallbacks,
    errorCount: report.pageErrors.length,
    warnOrErrLogs: report.consoleWarningsOrErrors,
    screenshotCount: report.screenshots.length,
    reportPath,
  }, null, 2));
}

runSuite(process.argv[2] || 'round1')
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('BLOSSOM_VERIFY_FAILED:', err);
    process.exit(1);
  });
