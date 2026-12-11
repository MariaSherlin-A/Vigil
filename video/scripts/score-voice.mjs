/**
 * Original score for the "Building on QNX 8.0" video, composed in code and synced to src/voice/timing.json.
 * Writes public/voice/score.wav (48 kHz, 16-bit stereo). Every sound is synthesised here.
 *
 *   node scripts/score-voice.mjs
 *
 * A warm pad in D major that breathes with the lines, a soft pulse from the attacks on, a low swell on
 * "QNX held", bells on "zero", "blocked" and the policy's line count, and a resolve under "Thank you".
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = JSON.parse(readFileSync(join(root, "src", "voice", "timing.json"), "utf8"));
const SR = 48000, N = Math.ceil(T.seconds * SR);
const L = new Float32Array(N), R = new Float32Array(N);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const word = (k, re) => { const w = T.lines[k].words.find((x) => re.test(x[0].toLowerCase())); return w ? w[1] : T.lines[k].start; };

function add(t0, dur, fn, pan = 0) {
  const a = Math.max(0, Math.floor(t0 * SR)), b = Math.min(N, Math.floor((t0 + dur) * SR));
  const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = a; i < b; i++) { const v = fn((i - a) / SR); L[i] += v * gl; R[i] += v * gr; }
}
/** Soft pad voice: a few detuned triangles, slow attack and release. */
function pad(t0, dur, midi, amp, pan = 0) {
  const f = hz(midi), atk = Math.min(1.2, dur / 3), rel = 1.6;
  add(t0, dur + rel, (t) => {
    const env = t < atk ? t / atk : t < dur ? 1 : Math.max(0, 1 - (t - dur) / rel);
    let v = 0;
    for (const d of [-0.004, 0, 0.0035]) { const p = (t * f * (1 + d)) % 1; v += 1 - 4 * Math.abs(p - 0.5); }
    return (v / 3) * amp * env * env;
  }, pan);
}
/** Bell: a few inharmonic partials with an exponential decay. */
function bell(t0, midi, amp) {
  const f = hz(midi);
  add(t0, 3.2, (t) => {
    const e = Math.exp(-t * 2.2);
    return amp * e * (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 3) + 0.25 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 5));
  }, 0.15);
}
/** Soft pulse: a muted low tick, felt more than heard. */
function pulse(t0, midi, amp) {
  const f = hz(midi);
  add(t0, 0.35, (t) => amp * Math.exp(-t * 14) * Math.sin(2 * Math.PI * f * t), -0.1);
}

// Chords (D major family), one per line, held from the line's start to the next line's start.
const CH = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61], [50, 57, 62, 69], [43, 50, 55, 62], [50, 57, 62, 66, 69]];
const starts = T.lines.map((l) => l.start);
for (let k = 0; k < T.lines.length; k++) {
  const t0 = k === 0 ? 0 : starts[k] - 0.4, t1 = k === T.lines.length - 1 ? T.seconds - 1.6 : starts[k + 1] - 0.4;
  CH[k].forEach((m, i) => pad(t0, t1 - t0, m, k === 0 ? 0.05 : 0.06, (i / (CH[k].length - 1)) * 1.2 - 0.6));
}
// Pulse: from the attacks to the policy, a quiet heartbeat at 96 bpm.
for (let t = starts[2]; t < starts[5] - 0.4; t += 60 / 96) pulse(t, 38, 0.18);
// A low swell into "QNX held".
pad(starts[3] - 1.2, 1.6, 38, 0.08);
// Bells on the results.
bell(word(3, /^zero/), 81, 0.09);
bell(word(3, /^blocked/), 83, 0.08);
bell(word(4, /^didn/), 78, 0.07);
// Resolve under "Thank you".
bell(word(6, /^thank/), 74, 0.08);
bell(word(6, /^thank/) + 0.25, 78, 0.07);
bell(word(6, /^thank/) + 0.5, 81, 0.07);

// A small stereo room: two feedback delays.
for (const [buf, d, g] of [[L, 0.137, 0.28], [R, 0.161, 0.28]]) {
  const n = Math.floor(d * SR);
  for (let i = n; i < N; i++) buf[i] += buf[i - n] * g;
}
// Fade out and write.
const out = Buffer.alloc(44 + N * 4);
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.7 / (peak || 1);
out.write("RIFF", 0); out.writeUInt32LE(36 + N * 4, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16);
out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22); out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28);
out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const fade = Math.min(1, (N - i) / (1.5 * SR), i / (0.4 * SR));
  out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g * fade)) * 32767), 44 + i * 4);
  out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g * fade)) * 32767), 46 + i * 4);
}
mkdirSync(join(root, "public", "voice"), { recursive: true });
writeFileSync(join(root, "public", "voice", "score.wav"), out);
console.log(`score: ${T.seconds.toFixed(1)} s -> public/voice/score.wav`);
