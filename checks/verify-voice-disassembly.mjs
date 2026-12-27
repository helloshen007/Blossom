import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEdgePage } from './cdp-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, 'checks', 'artifacts', 'v3_acceptance');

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

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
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
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function measurePerf(page, durationMs = 1500) {
  return page.evaluate(`new Promise((resolve) => {
    const deltas = [];
    let last = performance.now();
    const start = last;
    function tick(now) {
      deltas.push(now - last);
      last = now;
      if (now - start < ${durationMs}) requestAnimationFrame(tick);
      else {
        deltas.sort((a, b) => a - b);
        const avg = deltas.reduce((s, x) => s + x, 0) / Math.max(deltas.length, 1);
        const p95 = deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * 0.95))] || 16.7;
        resolve({ fps: Number((1000 / Math.max(avg, 0.1)).toFixed(1)), avgFrameMs: Number(avg.toFixed(2)), p95FrameMs: Number(p95.toFixed(2)) });
      }
    }
    requestAnimationFrame(tick);
  })`);
}

async function run() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Run `npm run build` first.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, url } = await startStaticServer(DIST_DIR);
  const report = { url, timestamp: new Date().toISOString(), stages: {} };

  try {
    // 1) Desktop 1440x900 full Blossom handwriting -> Morph -> Solidify -> Sandbox -> Blueprint -> Voice
    await withEdgePage({ width: 1440, height: 900 }, async (page) => {
      await page.navigate(url);
      await page.waitFor(() => Boolean(window.gestureBloom), 15000);

      // Act 1 Keyframes: Pure void Blossom cursive handwriting (early, mid, complete)
      await page.sleep(550);
      await page.screenshot(path.join(OUT_DIR, '01a_blossom_write_early_desktop.png'));
      report.stages.act1WriteEarly = await page.evaluate('window.gestureBloom.getState()');

      await page.sleep(850);
      await page.screenshot(path.join(OUT_DIR, '01b_blossom_write_mid_desktop.png'));
      report.stages.act1WriteMid = await page.evaluate('window.gestureBloom.getState()');

      await page.sleep(1150);
      await page.screenshot(path.join(OUT_DIR, '01c_blossom_write_complete_desktop.png'));
      report.stages.act1Complete = await page.evaluate('window.gestureBloom.getState()');

      // Act 2: Awaken -> Morphing to 3D Particle Lotus
      await page.evaluate('window.gestureBloom.awakenMechanicalFlower()');
      await page.sleep(1050);
      await page.screenshot(path.join(OUT_DIR, '02_v3_particle_morph_desktop.png'));
      report.stages.act2Morph = await page.evaluate('window.gestureBloom.getState()');

      // Act 3: Solidifying scanline -> Done
      await page.sleep(1350);
      await page.screenshot(path.join(OUT_DIR, '03_v3_solidifying_desktop.png'));
      await page.sleep(1500);
      await page.screenshot(path.join(OUT_DIR, '04_v3_sandbox_minimal_hud_desktop.png'));
      report.stages.sandboxPerf = await measurePerf(page, 1600);
      report.stages.sandboxState = await page.evaluate('window.gestureBloom.getState()');

      // Engineering Blueprint + Macro Escapement
      await page.evaluate('window.gestureBloom.execVoiceCommand("打开工程暴炸图")');
      await page.sleep(1300);
      await page.screenshot(path.join(OUT_DIR, '05_v3_blueprint_desktop.png'));

      await page.evaluate('window.gestureBloom.execVoiceCommand("看情宗")');
      await page.sleep(1200);
      await page.screenshot(path.join(OUT_DIR, '06_v3_macro_escapement_desktop.png'));

      // Sequential Assembly
      await page.evaluate('window.gestureBloom.execVoiceCommand("序列合体")');
      await page.sleep(2200);
      await page.screenshot(path.join(OUT_DIR, '07_v3_reassembled_desktop.png'));
      report.stages.afterReassemble = await page.evaluate('window.gestureBloom.getState()');
    });

    // 2) Mobile 390x844 responsive viewport simulation (NOT real mobile hardware)
    await withEdgePage({ width: 390, height: 844 }, async (page) => {
      await page.navigate(url);
      await page.waitFor(() => Boolean(window.gestureBloom), 15000);
      await page.sleep(2500);
      await page.screenshot(path.join(OUT_DIR, '08_blossom_complete_mobile_390x844.png'));
      report.stages.mobileIntroComplete = await page.evaluate('window.gestureBloom.getState()');
      await page.evaluate('window.gestureBloom.skipIntro()');
      await page.sleep(900);
      await page.screenshot(path.join(OUT_DIR, '09_v3_sandbox_mobile_390x844.png'));
    });

    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log('V3 GPU verification complete:', path.join(OUT_DIR, 'report.json'));
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
