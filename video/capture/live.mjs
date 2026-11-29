// Real-time recorder for the dashboard's live tabs. The live data comes from the QNX target as it
// happens, so this records at the wall clock (Chrome's screencast), not frame by frame.
// Every click and the boxes of the elements we point at are logged with their time, so the film's
// cursor and callouts are placed from the page itself, never by eye.
//
//   node --experimental-websocket capture/live.mjs <shot> [url]
//
// Shots are scripted below. Output: public/rec/<shot>.mp4 (60 fps, 1920x1080) and public/rec/<shot>.json.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SHOT = process.argv[2];
const URL_ = process.argv[3] ?? "http://localhost:3000/";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REC = join(ROOT, "public", "rec");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9400 + Math.floor(Math.random() * 200);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

// The page is laid out at 1440x810 CSS pixels and drawn at 4/3, so the film gets 1920x1080 real pixels.
const CW = 1440, CH = 810, DSF = 4 / 3;

const chrome = spawn(CHROME, ["--headless=new", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-frame-rate-limit", "--force-color-profile=srgb", `--remote-debugging-port=${PORT}`,
  "--user-data-dir=D:/vigil-vm/chrome-film", `--window-size=${CW},${CH}`, "about:blank"], { stdio: "ignore" });

let target;
for (let i = 0; i < 60 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page"); } catch { await sleep(0.25); }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const wait = new Map(); const listeners = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } else if (m.method) for (const l of listeners) l(m);
});
const cdp = (method, params = {}) => new Promise((r, j) => { const n = ++id; wait.set(n, (m) => (m.error ? j(new Error(method + ": " + m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => (await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.value;

await cdp("Page.enable");
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
await cdp("Page.bringToFront").catch(() => {});
await cdp("Emulation.setDeviceMetricsOverride", { width: CW, height: CH, deviceScaleFactor: DSF, mobile: false });
await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

const out = join(REC, SHOT);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const frames = []; // [file, seconds since start]
let t0 = 0, recording = false;
listeners.push((m) => {
  if (m.method !== "Page.screencastFrame") return;
  const { data, metadata, sessionId } = m.params;
  cdp("Page.screencastFrameAck", { sessionId }).catch(() => {});
  if (!recording) return;
  const f = `f${String(frames.length).padStart(5, "0")}.jpg`;
  writeFileSync(join(out, f), Buffer.from(data, "base64"));
  frames.push([f, metadata.timestamp]);
});

const log = { shot: SHOT, events: [] };
const now = () => (frames.length ? Date.now() / 1000 - t0 : 0);
/** Film pixels of an element's box. */
const box = async (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * ${DSF})); })()`);
const boxByText = async (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.includes(${JSON.stringify(text)})); if (!e) return null; const r = e.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * ${DSF})); })()`);
async function mark(name, sel, text) {
  const b = text ? await boxByText(sel, text) : await box(sel);
  log.events.push({ t: +(Date.now() / 1000 - t0).toFixed(3), mark: name, box: b });
}
/** Click a dashboard button by its label, and log where and when. */
async function click(label) {
  const b = await boxByText("button", label);
  log.events.push({ t: +(Date.now() / 1000 - t0).toFixed(3), click: label, box: b });
  await js(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(label)}))?.click(); 1`);
}
async function cmd(c) { await fetch(new URL("/api/cmd", URL_), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd: c }) }); }
async function scrollTo(y, sec = 1.2) {
  const from = await js("scrollY"); const n = Math.round(sec * 30);
  for (let i = 1; i <= n; i++) { const t = i / n; const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; await js(`scrollTo(0, ${Math.round(from + (y - from) * e)}); 1`); await sleep(1 / 30); }
}
const state = () => js(`(() => { const t = [...document.querySelectorAll('.tile .n')].map((e) => e.textContent); return t.join(' | '); })()`);

async function start(url, before) {
  await cdp("Page.navigate", { url });
  await sleep(4);
  if (before) await before();
  await cdp("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await sleep(0.5);
  recording = true; t0 = Date.now() / 1000;
}

const SHOTS = {
  // The live timing story, then a crash, on the base image.
  async live() {
    await start(URL_ + "#live", async () => {
      await cmd("load off"); await cmd("prio dose 12"); await cmd("prio sync 18");
      await sleep(3); await cmd("reset"); await sleep(2);
    });
    await sleep(1);
    await mark("tiles", ".tiles"); await mark("misses", ".tile:nth-child(2)"); await mark("recovery", ".tile:nth-child(3)");
    await mark("chart", ".livegrid > figure"); await mark("controls", ".side > .fig:first-child"); await mark("log", ".side > .fig:nth-child(2)");
    await sleep(7);
    await click("Start load"); console.log("load on", await state());
    await sleep(16); console.log("starved", await state());
    await mark("misses", ".tile:nth-child(2)");
    await click("Pump above load");
    await sleep(2.5);
    await click("Reset counters");
    await sleep(14); console.log("fixed", await state());
    await mark("misses", ".tile:nth-child(2)");
    await click("Stop load");
    await sleep(3);
    await click("Crash the sensor");
    await sleep(6); console.log("crash 1", await state());
    await mark("recovery", ".tile:nth-child(3)");
    await click("Crash the sensor");
    await sleep(6); console.log("crash 2", await state());
    await mark("recovery", ".tile:nth-child(3)"); await mark("misses", ".tile:nth-child(2)"); await mark("log", ".side > .fig:nth-child(2)");
    await sleep(2);
  },
  // The runtime lock on the base image: allowed before lockdown, denied after.
  async lock() {
    await start(URL_ + "#live");
    await sleep(3);
    await click("Run lock test");
    for (let i = 0; i < 40 && !(await js("!!document.querySelector('.livegrid ~ figure')")); i++) await sleep(0.5);
    await sleep(0.8);
    await scrollTo(await js("Math.round(document.querySelector('.livegrid ~ figure').getBoundingClientRect().top + scrollY - 120)"));
    await sleep(0.6);
    await mark("locktable", ".livegrid ~ figure");
    await sleep(7);
  },
  // The system tab, live from /proc on the target.
  async system() {
    await start(URL_ + "#system");
    await sleep(2);
    await mark("proclist", ".procs");
    await sleep(5);
    await scrollTo(await js("Math.round(document.querySelector('.sysgrid').getBoundingClientRect().top + scrollY - 90)"), 1.6);
    await mark("sysgrid", ".sysgrid");
    await sleep(5);
  },
};

try {
  await SHOTS[SHOT]();
} finally {
  recording = false;
  var tEnd = Date.now() / 1000;
  await cdp("Page.stopScreencast").catch(() => {});
  ws.close(); chrome.kill();
}

// Frames arrive when the page changes; hold each one until the next, then resample to a steady 60 fps.
const t0f = frames[0][1];
let list = "ffconcat version 1.0\n";
frames.forEach(([f, t], i) => {
  const next = i + 1 < frames.length ? frames[i + 1][1] : Math.max(t + 0.5, tEnd);
  list += `file '${f}'\nduration ${(next - t).toFixed(4)}\n`;
});
list += `file '${frames.at(-1)[0]}'\n`;
writeFileSync(join(out, "list.txt"), list);
log.frameStart = t0f; log.seconds = +(Math.max(frames.at(-1)[1] + 0.5, tEnd) - t0f).toFixed(2);
// event times were measured from t0; frames from the first frame's own clock (close to t0)
log.offset = +(t0f - t0).toFixed(3);
writeFileSync(join(REC, `${SHOT}.json`), JSON.stringify(log, null, 1));
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(out, "list.txt"), "-vf", "scale=1920:1080:flags=lanczos,fps=60",
  "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", join(REC, `${SHOT}.mp4`)]);
rmSync(out, { recursive: true, force: true });
console.log(`${SHOT}: ${frames.length} frames, ${log.seconds}s`);
