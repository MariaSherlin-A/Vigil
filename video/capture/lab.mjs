// Records the website's attack lab replaying the hang attack's kernel trace (robot arm, before the
// fixes) frame by frame at 60 fps, into public/rec/v3/lab.mp4, and logs the boxes the film points
// at into public/rec/v3/lab.json. The data is the stored report and trace (docs/evidence/selftest/before).
//
//   node --experimental-websocket capture/lab.mjs [site]      (site served: cd dashboard && npm start)
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open, FPS } from "./rec60.mjs";

const SITE = process.argv[2] ?? "http://localhost:3217/";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REC = join(ROOT, "public", "rec", "v3");
const out = join(REC, "lab-frames");
mkdirSync(REC, { recursive: true });
rmSync(out, { recursive: true, force: true });

const rec = await open(SITE, { width: 1920, height: 1080, out, profile: "D:/vigil-vm/chrome-rec60", port: 9700 });
await rec.ready("document.querySelector('.lab .screen svg') && document.querySelectorAll('.lab .atklist button').length > 3");
// The lab fills the screen: its top just under the viewport's top.
await rec.js("(() => { const l = document.querySelector('.lab'); document.documentElement.style.scrollBehavior = 'auto'; scrollTo({ top: Math.round(l.getBoundingClientRect().top + scrollY - 30), behavior: 'instant' }); return 1; })()");
await rec.warm(20);
const box = (js) => rec.js(`(() => { const r = (${js}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })()`);
// Start the replay from its beginning at a known frame.
await rec.js("[...document.querySelectorAll('.lab .whyacts button')].find((b) => /Replay/.test(b.textContent))?.click(); 1");
await rec.warm(2);
const svg = "document.querySelector('.lab .screen svg')";
const lane = await rec.js(`(() => {
  const s = ${svg}.getBoundingClientRect();
  const t = [...${svg}.querySelectorAll('text.tll')].find((x) => x.textContent.startsWith('joint_sensor')).getBoundingClientRect();
  return [s.x + 230, t.y - 6, s.width - 242, t.height + 12].map(Math.round); })()`);
const steps = await rec.js(`(() => {
  const s = ${svg}.getBoundingClientRect();
  const first = [...${svg}.querySelectorAll('text.tll')][0].getBoundingClientRect();
  return [s.x + 230, s.y + 22, s.width - 242, first.y - s.y - 40].map(Math.round); })()`);
const meters = await box("document.querySelector('.lab .meters')");
const term = await box("document.querySelector('.lab .term')");
await rec.frames(Math.round(9.5 * FPS));
const log = { seconds: +(rec.count() / FPS).toFixed(2), boxes: { lane, steps, meters, term } };
writeFileSync(join(REC, "lab.json"), JSON.stringify(log, null, 1));
console.log(`lab: ${rec.count()} frames`, JSON.stringify(log.boxes));
await rec.close();
execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", join(out, "f%05d.png"), "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", join(REC, "lab.mp4")]);
rmSync(out, { recursive: true, force: true });
