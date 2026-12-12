/**
 * The v3 film's sound, made here in code (no samples, no outside music):
 *   public/v3/bed.wav        a soft pad under the whole film (A minor until the fixes, then C major)
 *   public/v3/sfx-wake.wav   the bot wakes: a rising two-note chime
 *   public/v3/sfx-alert.wav  the bot is worried: two short low blips
 *   public/v3/sfx-ok.wav     the bot is glad: a bright major-third chime
 * The film places them itself (src/v3/Film3.tsx, src/v3/Bot.tsx), so they follow the picture's timing.
 *
 *   node scripts/sfx-v3.mjs [bedSeconds=170] [majorFromSeconds=84]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "v3");
mkdirSync(out, { recursive: true });
const SR = 48000;

function wav(name, L, R = L) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4);
  }
  writeFileSync(join(out, name), buf);
  console.log(name, (n / SR).toFixed(2), "s");
}
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** A soft bell: a sine and its octave, quick attack, exponential decay. */
function bell(L, R, at, midi, dur, gain, pan = 0) {
  const f = hz(midi), s0 = Math.round(at * SR), n = Math.round(dur * SR);
  for (let i = 0; i < n && s0 + i < L.length; i++) {
    const t = i / SR, env = Math.min(1, t / 0.006) * Math.exp(-t * 5.5);
    const v = gain * env * (Math.sin(2 * Math.PI * f * t) + 0.28 * Math.sin(4 * Math.PI * f * t) + 0.08 * Math.sin(6 * Math.PI * f * t));
    L[s0 + i] += v * (1 - Math.max(0, pan)); R[s0 + i] += v * (1 + Math.min(0, pan));
  }
}
/** A short rounded blip (a sine with a little downward pitch bend). */
function blip(L, R, at, midi, dur, gain) {
  const f = hz(midi), s0 = Math.round(at * SR), n = Math.round(dur * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, env = Math.sin(Math.PI * Math.min(1, t / dur)) ** 1.5;
    ph += (2 * Math.PI * f * (1 - 0.12 * (t / dur))) / SR;
    const v = gain * env * Math.sin(ph);
    L[s0 + i] += v; R[s0 + i] += v;
  }
}
const make = (s) => [new Float32Array(Math.round(s * SR)), new Float32Array(Math.round(s * SR))];

// the bot's sounds
{ const [L, R] = make(1.6); blip(L, R, 0, 60, 0.09, 0.35); bell(L, R, 0.08, 76, 1.4, 0.32, -0.2); bell(L, R, 0.24, 83, 1.3, 0.3, 0.2); wav("sfx-wake.wav", L, R); }
{ const [L, R] = make(0.5); blip(L, R, 0, 64, 0.11, 0.42); blip(L, R, 0.15, 61, 0.13, 0.42); wav("sfx-alert.wav", L, R); }
{ const [L, R] = make(1.6); bell(L, R, 0, 84, 1.4, 0.3, -0.15); bell(L, R, 0.09, 88, 1.4, 0.28, 0.15); wav("sfx-ok.wav", L, R); }

// the bed: slow chords, warm and quiet; minor while things go wrong, major from the fixes on
{
  const total = Number(process.argv[2] ?? 170), major = Number(process.argv[3] ?? 84);
  const [L, R] = make(total);
  const MINOR = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];   // Am F C G
  const MAJOR = [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]];   // C G Am F
  const BAR = 4;
  for (let b = 0; b * BAR < total; b++) {
    const t0 = b * BAR, chord = (t0 < major ? MINOR : MAJOR)[b % 4];
    for (const [k, m] of chord.entries()) {
      const f = hz(m), fd = f * 1.003, s0 = Math.round(t0 * SR), n = Math.round((BAR + 1.5) * SR);
      for (let i = 0; i < n && s0 + i < L.length; i++) {
        const t = i / SR, env = Math.min(1, t / 1.2) * Math.min(1, Math.max(0, (BAR + 1.5 - t) / 1.5));
        const v = 0.05 * env * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * 2 * f * t + k));
        L[s0 + i] += v; R[s0 + i] += 0.05 * env * (Math.sin(2 * Math.PI * fd * t) + 0.35 * Math.sin(2 * Math.PI * 2 * fd * t + k));
      }
    }
    // a soft bass note
    const fb = hz(chord[0] - 12), s0 = Math.round(t0 * SR), n = Math.round(BAR * SR);
    for (let i = 0; i < n && s0 + i < L.length; i++) {
      const t = i / SR, env = Math.min(1, t / 0.4) * Math.exp(-t * 0.5);
      const v = 0.07 * env * Math.sin(2 * Math.PI * fb * t);
      L[s0 + i] += v; R[s0 + i] += v;
    }
  }
  // fade in and out
  for (let i = 0; i < L.length; i++) {
    const t = i / SR, g = Math.min(1, t / 2.5, (total - t) / 4);
    L[i] *= g; R[i] *= g;
  }
  wav("bed.wav", L, R);
}
