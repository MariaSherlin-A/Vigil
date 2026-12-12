// Vigil: screenshot a live page after waiting in real time (for the Live tab, video stills).
// Usage: node --experimental-websocket tools/shot.mjs URL OUT.png [width=1440] [height=1000] [waitSeconds=10]
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [url, out, w = '1440', h = '1000', wait = '10'] = process.argv.slice(2);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${PORT}`,
  '--user-data-dir=D:/vigil-vm/chrome-cdp', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

try {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); }
    catch { await sleep(0.25); }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const wait4 = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (wait4.has(m.id)) { wait4.get(m.id)(m.result); wait4.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; wait4.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  // Mobile widths need device emulation, because a desktop window can't be made 390 px wide.
  await cdp('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 500 });
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Page.navigate', { url });
  await sleep(+wait);
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: +w, height: +h, scale: 1 } });
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('wrote', out);
  ws.close();
} finally { chrome.kill(); }
