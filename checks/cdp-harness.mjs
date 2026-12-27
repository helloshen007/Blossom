import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) {
  delete process.env[key];
}

const EDGE_PATH = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const TMP_ROOT = path.join(os.tmpdir(), 'blossom-tmp');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withEdgePage(fn, { width = 1440, height = 900, dpr = 1, extraArgs = [] } = {}) {
  const profileDir = path.join(TMP_ROOT, `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(profileDir, { recursive: true });

  const proc = spawn(
    EDGE_PATH,
    [
      '--headless=new',
      `--user-data-dir=${profileDir}`,
      `--disk-cache-dir=${path.join(profileDir, 'cache')}`,
      '--disable-background-networking',
      '--no-proxy-server',
      '--disable-default-apps',
      '--disable-extensions',
      '--disable-component-update',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      '--disable-breakpad',
      '--mute-audio',
      '--disable-crash-reporter',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      `--window-size=${width},${height}`,
      `--force-device-scale-factor=${dpr}`,
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      ...extraArgs,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );

  const activePortFile = path.join(profileDir, 'DevToolsActivePort');
  let wsBrowserUrl = null;
  for (let i = 0; i < 60; i++) {
    await delay(100);
    if (!fs.existsSync(activePortFile)) continue;
    const [p, end] = fs.readFileSync(activePortFile, 'utf8').trim().split(/\r?\n/);
    if (!/^\d+$/.test(p) || !end) continue;
    wsBrowserUrl = `ws://127.0.0.1:${p}${end.startsWith('/') ? end : '/' + end}`;
    break;
  }
  if (!wsBrowserUrl) {
    try { proc.kill(); } catch {}
    throw new Error('Edge DevToolsActivePort did not become ready');
  }

  const ws = new WebSocket(wsBrowserUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WS open timeout')), 5000);
    ws.onopen = () => { clearTimeout(t); resolve(); };
    ws.onerror = (err) => { clearTimeout(t); reject(err); };
  });

  let nextId = 0;
  const pending = new Map();
  const consoleLogs = [];
  const pageErrors = [];

  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id) {
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      if (item) {
        if (msg.error) item.reject(new Error(JSON.stringify(msg.error)));
        else item.resolve(msg.result);
      }
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map((t) => t.value ?? t.description ?? '').join(' ');
      consoleLogs.push({ type: msg.params.type, text });
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d?.exception?.description || d?.text || 'Unknown exception');
    }
  };

  function sendRaw(payload, timeoutMs = 8000) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${payload.method}`));
        }
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      ws.send(JSON.stringify({ id, ...payload }));
    });
  }

  let pageTarget = null;
  for (let i = 0; i < 20; i++) {
    const { targetInfos } = await sendRaw({ method: 'Target.getTargets' }, 5000);
    pageTarget = targetInfos.find((t) => t.type === 'page');
    if (pageTarget) break;
    await delay(100);
  }
  if (!pageTarget) {
    ws.close();
    proc.kill();
    throw new Error('No page target available');
  }

  const { sessionId } = await sendRaw(
    {
      method: 'Target.attachToTarget',
      params: { targetId: pageTarget.targetId, flatten: true },
    },
    5000,
  );

  function send(method, params = {}, timeoutMs = 15000) {
    return sendRaw({ sessionId, method, params }, timeoutMs);
  }

  await send('Page.enable', {}, 5000);
  await send('Runtime.enable', {}, 5000);
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: width <= 900 && height <= 900 && (width < 500 || height < 500),
  });

  const api = {
    send,
    consoleLogs,
    pageErrors,
    async goto(url, waitMs = 1500) {
      await send('Page.navigate', { url });
      await delay(waitMs);
    },
    async evaluate(expression) {
      const res = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res.result?.value;
    },
    async screenshot(filePath, format = 'jpeg', quality = 93) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const params = format === 'png' ? { format: 'png' } : { format: 'jpeg', quality };
      const { data } = await send('Page.captureScreenshot', params);
      fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
      return filePath;
    },
    async setViewport(w, h, factor = dpr, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: h,
        deviceScaleFactor: factor,
        mobile,
      });
    },
    async mouseMove(x, y, buttons = 0) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons });
    },
    async mouseClick(x, y, clickCount = 1) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount });
    },
    async mouseDrag(x0, y0, x1, y1, steps = 14) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: x0 + (x1 - x0) * t,
          y: y0 + (y1 - y0) * t,
          button: 'left',
          buttons: 1,
        });
        await delay(16);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
    },
    async wheel(x, y, deltaY) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
    },
    async keyPress(key, code, windowsVirtualKeyCode) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
    },
    wait: delay,
  };

  try {
    return await fn(api);
  } finally {
    try {
      await sendRaw({ method: 'Browser.close' }, 2000);
    } catch {}
    try { ws.close(); } catch {}
    try {
      if (proc.exitCode === null) proc.kill();
    } catch {}
    await delay(200);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

if (process.argv[1] && import.meta.url.toLowerCase() === pathToFileURL(process.argv[1]).href.toLowerCase()) {
  withEdgePage(async (page) => {
    const gpu = await page.evaluate(`(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return { webgl2: false };
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        webgl2: true,
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        maxSamples: gl.getParameter(gl.MAX_SAMPLES),
        maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      };
    })()`);
    console.log('EDGE_WEBGL2_GPU:', JSON.stringify(gpu));
  })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
