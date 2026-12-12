// Vigil G1: does polling the target change what we measure?
// For each arm step in a window, was it started within WINDOW_MS after the agent sent
// arm_ctl a message (COMM SND_MESSAGE pid:<arm_ctl>)? Under priority inheritance the
// receiving thread runs at the sender's priority (the agent runs at 40).
//
// Usage: node runner/g1-observer.mjs captures/g1.txt [window_ms]
import { readFileSync } from 'node:fs';
import { parseTrace, findPid } from './lib/kev.mjs';
import { collect } from './lib/steps.mjs';

const [, , txtPath, winArg] = process.argv;
const WINDOW_MS = Number(winArg || 2);
const { header, events } = parseTrace(readFileSync(txtPath, 'utf8'));
const cpus = Number(header.TRACE_CYCLES_PER_SEC) / 1e6;
const pid = findPid(events, 'arm_ctl')[0];
const c = collect(events, pid);
const sends = events.filter((e) => e.cls === 'COMM' && e.name === 'SND_MESSAGE' && Number(e.f.pid) === pid).map((e) => e.t);
const reset = c.msgs.find((m) => m.type === 0x205).t;
const fix = c.msgs.find((m) => m.type === 0x201 && m.t > reset).t;
const win = BigInt(Math.round(WINDOW_MS * 1000 * cpus));

function share(from, to) {
  const steps = c.steps.filter((s) => (s.resume ?? s.start) >= from && (s.resume ?? s.start) < to);
  let near = 0;
  let si = 0;
  for (const s of steps) {
    const t = s.resume ?? s.start;
    while (si < sends.length && sends[si] <= t - win) si++;
    if (si < sends.length && sends[si] <= t) near++;
  }
  return { steps: steps.length, within_ms_after_agent_message: WINDOW_MS, near, share: +(near / steps.length).toFixed(3) };
}
console.log(JSON.stringify({ trace: txtPath, A_ai_above_arm: share(reset, fix), B_arm_above_ai: share(fix, events[events.length - 1].t) }, null, 1));
