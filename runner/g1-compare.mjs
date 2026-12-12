// Vigil G1: compare arm_ctl's own deadline counters with the same numbers computed only from
// the QNX kernel trace, at every point where the agent read arm_ctl's counters.
//
// Usage: node runner/g1-compare.mjs captures/g1.txt captures/g1-agent.jsonl [period_us]
//   g1.txt is `traceprinter -f g1.kev` output; the .jsonl comes from tools/g1_trace_test.py.
//
// How the two are lined up: every agent tick is one GET_STATS message to arm_ctl, and every
// "reset" / "prio arm" command is one RESET / SET_PRIO message. Those messages are in the
// trace too (MsgReceive in arm_ctl, with the message's first word), so the k-th tick after a
// command matches the k-th GET_STATS after that command's message in the trace. No clocks
// need to agree for this; only the order of messages.
import { readFileSync } from 'node:fs';
import { parseTrace, findPid } from './lib/kev.mjs';
import { collect, evaluate, baseFromFires, percentile } from './lib/steps.mjs';

const [, , txtPath, agentPath, periodArg] = process.argv;
const periodUs = Number(periodArg || 100000);
const MSG = { GET_STATS: 0x200, SET_PRIO: 0x201, RESET: 0x205 };

const { header, events } = parseTrace(readFileSync(txtPath, 'utf8'));
const cps = BigInt(header.TRACE_CYCLES_PER_SEC);
const cyclesPerUs = Number(cps) / 1e6;
const P = (BigInt(periodUs) * cps) / 1000000n;
const pids = findPid(events, 'arm_ctl');
if (pids.length !== 1) throw new Error(`expected one arm_ctl in the trace, found ${pids.length}`);
const pid = pids[0];
const c = collect(events, pid);

const agent = readFileSync(agentPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// Windows: a command event in the agent stream <-> its message in the trace.
const windows = [
  { label: 'A: AI (18) above arm (12), load on', cmd: 'reset', type: MSG.RESET },
  { label: 'B: arm (24) above AI (18), load on', cmd: 'prio arm 24', type: MSG.SET_PRIO },
];

function ticksAfter(cmd, until) {
  const i = agent.findIndex((o) => o.type === 'event' && o.what === cmd && o.ok);
  if (i < 0) throw new Error(`no successful "${cmd}" event in the agent log`);
  const out = [];
  for (let j = i + 1; j < agent.length; j++) {
    const o = agent[j];
    if (o.type === 'event' && o.what === until) break;
    if (o.type === 'tick' && o.arm) out.push(o.arm);
  }
  return out;
}

const report = { trace: txtPath, pid, period_us: periodUs, cycles_per_sec: Number(cps),
  events: events.length, timer_fires: c.fires.length, steps: c.steps.length, windows: [] };

windows.forEach((w, wi) => {
  // The window's message in the trace: the last one of its type before the next window's.
  const nextType = windows[wi + 1]?.type;
  const startMsg = c.msgs.filter((m) => m.type === w.type).find((m, idx, arr) => {
    // for SET_PRIO pick the one after the RESET of window A
    return w.type !== MSG.SET_PRIO || m.t > c.msgs.find((x) => x.type === MSG.RESET).t;
  });
  if (!startMsg) throw new Error(`window ${w.label}: message not found in trace`);
  const endMsg = nextType ? c.msgs.find((m) => m.type === nextType && m.t > startMsg.t &&
                 (nextType !== MSG.SET_PRIO || true)) : null;
  const winEnd = endMsg ? endMsg.t : events[events.length - 1].t;
  const gets = c.msgs.filter((m) => m.type === MSG.GET_STATS && m.t > startMsg.t && m.t < winEnd);
  const ticks = ticksAfter(w.cmd, windows[wi + 1]?.cmd ?? 'load off');

  // Mirror base: arm_ctl's last timer_settime before the window start (it set its base there).
  const mirrorBase = c.settimes.filter((t) => t < startMsg.t + P).pop();
  // Generic base: from the kernel's timer expiries only, starting at the base's timer era.
  const fireFrom = mirrorBase ?? startMsg.t;
  const genericBase = baseFromFires(c.fires, P, fireFrom, winEnd);

  const n = Math.min(gets.length, ticks.length);
  const rows = [];
  for (let k = 0; k < n; k++) {
    const own = ticks[k];
    const mir = evaluateFrom(mirrorBase, startMsg.t, gets[k].t);
    const gen = evaluateFrom(genericBase, startMsg.t, gets[k].t);
    rows.push({ k: k + 1, own: pick(own), mirror: pick(mir), generic: pick(gen) });
  }
  const last = rows[rows.length - 1];
  const all = evaluateFrom(genericBase, startMsg.t, gets[n - 1].t);
  const resp = c.steps.filter((s) => s.start >= startMsg.t && s.start < gets[n - 1].t && s.end)
    .map((s) => Number(s.end - s.start) / cyclesPerUs).sort((a, b) => a - b);
  const lat = [...all.late_us].sort((a, b) => a - b);

  const agree = (key, which) => rows.filter((r) => r.own[key] === r[which][key]).length;
  report.windows.push({
    label: w.label,
    checkpoints: n,
    final: last,
    exact_match: {
      mirror: { cycles: agree('cycles', 'mirror'), misses: agree('misses', 'mirror') },
      generic: { cycles: agree('cycles', 'generic'), misses: agree('misses', 'generic') },
    },
    max_abs_diff: maxDiff(rows),
    generic_lateness_us: { min: lat[0], p50: percentile(lat, 50), p99: percentile(lat, 99), max: lat[lat.length - 1] },
    step_run_time_us: { min: Math.round(resp[0]), p50: Math.round(percentile(resp, 50)),
                        p99: Math.round(percentile(resp, 99)), max: Math.round(resp[resp.length - 1]) },
    base_offset_us: mirrorBase && genericBase ? Number(genericBase - mirrorBase) / cyclesPerUs : null,
    rows,
  });
});

function evaluateFrom(base, from, to) {
  // arm_ctl counts its periods from its base, but only from the reset on (counters zeroed).
  // Evaluate from the base, then subtract what happened before the window start.
  const whole = evaluate(c.steps, base, P, cyclesPerUs, base, to);
  const before = evaluate(c.steps, base, P, cyclesPerUs, base, from);
  const hist = whole.hist.map((v, i) => v - before.hist[i]);
  const late = whole.late_us.slice(before.late_us.length);
  return { cycles: whole.cycles - before.cycles, misses: whole.misses - before.misses,
           max_late_us: late.length ? Math.max(...late) : 0, hist, late_us: late };
}

function pick(o) {
  return { cycles: o.cycles, misses: o.misses, max_late_us: o.max_late_us, hist: o.hist };
}

function maxDiff(rows) {
  const d = { mirror: { cycles: 0, misses: 0, max_late_us: 0 }, generic: { cycles: 0, misses: 0, max_late_us: 0 } };
  for (const r of rows) for (const w of ['mirror', 'generic']) for (const k of ['cycles', 'misses', 'max_late_us']) {
    d[w][k] = Math.max(d[w][k], Math.abs(r.own[k] - r[w][k]));
  }
  return d;
}

const brief = { ...report, windows: report.windows.map(({ rows, ...w }) => w) };
console.log(JSON.stringify(brief, null, 2));
if (process.argv.includes('--rows')) {
  for (const w of report.windows) {
    console.log('\n' + w.label);
    for (const r of w.rows) {
      console.log(`k=${String(r.k).padStart(3)}  own ${r.own.cycles}/${r.own.misses} max ${r.own.max_late_us}` +
        `  | mirror ${r.mirror.cycles}/${r.mirror.misses} max ${r.mirror.max_late_us}` +
        `  | generic ${r.generic.cycles}/${r.generic.misses} max ${r.generic.max_late_us}`);
    }
  }
}
