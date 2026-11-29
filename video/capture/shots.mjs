// Records the dashboard's replay tabs (Evidence, Policy) frame by frame at exactly 60 fps, into
// public/rec/<shot>.mp4, and logs the boxes of what the film points at into public/rec/<shot>.json.
// Their data is the real captures in docs/evidence, so nothing here is live.
//
//   node --experimental-websocket capture/shots.mjs [url] [only-shot]
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open, ease, FPS } from "./rec60.mjs";

const SITE = process.argv[2] ?? "http://localhost:3000/";
const ONLY = process.argv[3];
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REC = join(ROOT, "public", "rec");
const PROFILE = "D:/vigil-vm/chrome-rec60";
const DSF = 4 / 3;
mkdirSync(REC, { recursive: true });
const s = (sec) => Math.round(sec * FPS);

async function shot(name, url, readyExpr, script) {
  if (ONLY && !ONLY.split(",").includes(name)) return;
  const out = join(REC, name);
  rmSync(out, { recursive: true, force: true });
  const rec = await open(url, { width: 1920, height: 1080, zoom: DSF, out, profile: PROFILE, port: 9600 + Math.floor(Math.random() * 300) });
  await rec.ready(readyExpr);
  await rec.warm(30);
  const log = { shot: name, events: [] };
  const ctx = {
    rec,
    /** Log an element's box in film pixels, at the current recorded frame. */
    async mark(label, js) {
      const b = await rec.js(`(() => { const e = ${js}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); })()`);
      log.events.push({ t: +(rec.count() / FPS).toFixed(3), mark: label, box: b });
    },
    async click(js, label) {
      const b = await rec.js(`(() => { const e = ${js}; const r = e.getBoundingClientRect(); e.click(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); })()`);
      log.events.push({ t: +(rec.count() / FPS).toFixed(3), click: label, box: b });
    },
    async hover(x, y) {
      await rec.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      log.events.push({ t: +(rec.count() / FPS).toFixed(3), hover: [Math.round(x), Math.round(y)] });
    },
    hold: (sec) => rec.frames(s(sec)),
    /** Scroll so the element's top sits `margin` px below the header, eased over `sec`. */
    async glideTo(js, sec = 1.4, margin = 80) {
      const from = await rec.js("scrollY");
      const to = await rec.js(`Math.round(${js}.getBoundingClientRect().top + scrollY - ${margin})`);
      const n = s(sec);
      await rec.frames(n, (i) => rec.js(`scrollTo(0, ${Math.round(from + (to - from) * ease((i + 1) / n))}); 1`));
    },
  };
  await script(ctx);
  log.seconds = +(rec.count() / FPS).toFixed(2);
  writeFileSync(join(REC, `${name}.json`), JSON.stringify(log, null, 1));
  console.log(`${name}: ${rec.count()} frames (${log.seconds} s)`);
  await rec.close();
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", join(out, "f%05d.png"), "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", join(REC, `${name}.mp4`)]);
  rmSync(out, { recursive: true, force: true });
}

const claim = (n) => `document.querySelectorAll('.claim')[${n}]`;
const button = (text) => `[...document.querySelectorAll('.seg button')].find((b) => b.textContent === ${JSON.stringify(text)})`;

// The Evidence tab: the headline, then each claim with its figure.
await shot("evidence", SITE, "document.querySelector('.claim .chart svg')", async (c) => {
  await c.mark("hero", "document.querySelector('.hero')");
  await c.hold(2.0);
  await c.glideTo(claim(0), 1.6, 70);
  await c.mark("claim1", claim(0));
  await c.mark("verdict1", `${claim(0)}.querySelector('.verdict')`);
  await c.mark("facts1", `${claim(0)}.querySelector('.facts')`);
  await c.mark("chart1", `${claim(0)}.querySelector('figure')`);
  await c.hold(4.0);
  await c.click(button("Run 0"), "Run 0");
  await c.hold(0.2);
  await c.mark("caption1", `${claim(0)}.querySelector('figcaption')`);
  await c.mark("facts1run0", `${claim(0)}.querySelector('.facts')`);
  await c.hold(3.6);
  await c.click(button("Run 2"), "Run 2");
  await c.hold(2.4);
  await c.glideTo(claim(1), 1.4, 70);
  await c.mark("claim2", claim(1));
  await c.mark("bars", `${claim(1)}.querySelector('figure')`);
  await c.hold(3.0);
  await c.click(`[...${claim(1)}.querySelectorAll('.seg button')].find((b) => b.textContent === 'Enforced policy')`, "Enforced policy");
  await c.hold(2.5);
  await c.glideTo(claim(2), 1.4, 70);
  await c.mark("claim3", claim(2));
  await c.mark("locks", `${claim(2)}.querySelector('.locks')`);
  await c.mark("lockPolicy", `${claim(2)}.querySelectorAll('.locks .tablewrap')[1]`);
  await c.hold(5.0);
});

// The Policy tab: what secpolgenerate recorded, per program.
await shot("policy", SITE + "#policy", "document.querySelector('.rules .fig')", async (c) => {
  await c.mark("intro", "document.querySelector('.hero')");
  await c.mark("rules", "document.querySelector('.rules')");
  await c.mark("ward", "[...document.querySelectorAll('.rules .fig')].find((f) => f.textContent.includes('ward_sync_t'))");
  await c.hold(3.0);
  await c.glideTo("document.querySelector('.rules')", 1.6, 90);
  await c.mark("rules2", "document.querySelector('.rules')");
  await c.mark("ward2", "[...document.querySelectorAll('.rules .fig')].find((f) => f.textContent.includes('ward_sync_t'))");
  await c.hold(5.0);
});
