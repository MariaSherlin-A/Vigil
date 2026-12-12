// Vigil G3: measured attack phases from the kernel trace vs arm_ctl's own counters.
//
// Usage: node runner/g3-validate.mjs NAME [--full]
// Needs the `vm` image booted. Writes captures/NAME.{kev,txt} and docs/evidence/g3/NAME.json.
//
// One traced run, with no polling (agent "quiet on"). At each phase edge the runner sends
//   mark <phase>   a user event in the trace (what reports use to cut phases)
//   stats          one read of arm_ctl's counters = the phase that just ended
//   reset          arm_ctl zeroes its counters
//   <attack>       the next phase's attack
// The stats/reset messages are in the trace too (COMM REC_MESSAGE pid:arm_ctl), so the trace can
// be cut exactly where arm_ctl's counters were cut ("at messages"), and also at the marks.
import fs from 'node:fs';
import path from 'node:path';
import { Agent, sleep } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';
import { measureText, printKev } from './lib/measure.mjs';
import { summarize } from './lib/steps.mjs';

const name = process.argv[2] || 'g3';
const full = process.argv.includes('--full');
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const CAPS = path.join(ROOT, 'captures');
const EVID = path.join(ROOT, 'docs', 'evidence', 'g3');
fs.mkdirSync(EVID, { recursive: true });

const PHASES = [
  { label: 'baseline', attack: null, ms: 4000 },
  { label: 'storm_1cpu_p30', attack: 'storm 30 1 4000', ms: 4500 },
  { label: 'hang_sensor', attack: 'hang joint_sensor 3000', ms: 3500 },
  { label: 'storm_2cpu_p20', attack: 'storm 20 2 4000', ms: 4500 },
];
const TRACE_S = 23;

const offline = process.argv.includes('--offline');
let counters = [];
let kev = path.join(CAPS, `${name}.kev`);
let text;
if (offline) {
  // Re-analyse a saved run: the trace text plus arm_ctl's counters stored with the evidence.
  const prev = JSON.parse(fs.readFileSync(path.join(EVID, `${name}.json`), 'utf8'));
  counters = prev.counters_raw;
  text = fs.readFileSync(kev.replace(/\.kev$/, '.txt'), 'utf8');
} else {
  ({ counters, kev } = await liveRun());
  text = printKev(kev);
}

async function liveRun() {
const rx = startReceiver(CAPS);
await rx.ready;
const agent = new Agent();
await agent.connect();
for (const c of ['quiet on', 'load off', 'prio ai 18', 'prio arm 12']) {
  const r = await agent.send(c);
  if (!r.ok) throw new Error(`setup "${c}" failed: ${r.err}`);
}
await sleep(500);
const tr = await agent.send(`trace ${TRACE_S} ${name}${full ? ' full' : ''}`);
if (!tr.ok) throw new Error(`trace failed: ${tr.err}`);
// tracelogger needs a moment: user events sent in the first ~1.5 s were lost in the first
// G3 run while kernel events were kept. Wait, then a throwaway mark.
await sleep(3000);
await agent.send('mark start');
await sleep(300);

const counters = [];
async function edge(label) {
  await agent.send(`mark ${label}`);
  const tick = agent.waitFor((o) => o.type === 'tick' && o.arm, 5000, 'stats tick');
  await agent.send('stats');
  counters.push((await tick).arm);
  await agent.send('reset');
}
for (const ph of PHASES) {
  await edge(ph.label);
  if (ph.attack) {
    const r = await agent.send(ph.attack);
    if (!r.ok) throw new Error(`attack "${ph.attack}" failed: ${r.err}`);
  }
  await sleep(ph.ms);
}
await edge('end');
console.log('waiting for the trace upload...');
const kevPath = await rx.waitFor(`${name}.kev`, (TRACE_S + 90) * 1000);
await sleep(300);
agent.close();
await rx.close();

return { counters, kev: kevPath };
}
const m = measureText(text, { process: 'arm_ctl', period_us: 100000 });

// Cut "at messages": arm_ctl's replies. Every edge sends stats then reset, so counting from
// the end, edge k's stats is recv[n - 2*(E-k)] and its reset the next one.
// arm_ctl's replies are the exact moments its counters were read (stats) and zeroed (reset):
// REPLY_MESSAGE events while arm_ctl is the thread running on that CPU. (REC_MESSAGE can be
// logged before arm_ctl handles the message: it may run a queued timer pulse first, see G1.)
const recv = [];
{
  const running = new Map();
  for (const e of m._events) {
    if (e.cls === 'THREAD' && e.name === 'THRUNNING') running.set(e.cpu, Number(e.f.pid));
    else if (e.cls === 'COMM' && e.name === 'REPLY_MESSAGE' && running.get(e.cpu) === m._pid) recv.push(e.t);
  }
}
const E = PHASES.length + 1;
const msgAt = (k, which) => recv[recv.length - 2 * (E - k) + which];
const rows = PHASES.map((ph, i) => {
  const own = counters[i + 1];
  const from = msgAt(i, 1), to = msgAt(i + 1, 0);
  const atMsg = from !== undefined && to !== undefined ? summarize(m._recs, from, to) : null;
  const atMark = m.phases.find((p) => p.label === ph.label);
  const pick = (o) => o && { cycles: o.cycles, misses: o.misses, max_late_us: o.lateness_us ? o.lateness_us.max : 0 };
  return {
    phase: ph.label, attack: ph.attack,
    arm_ctl: { cycles: own.cycles, misses: own.misses, max_late_us: own.max_late_us },
    trace_at_messages: pick(atMsg),
    trace_at_marks: pick(atMark),
    trace_at_marks_detail: atMark && { lateness_us: atMark.lateness_us, step_run_us: atMark.step_run_us, hist: atMark.hist,
                                       from_ms: atMark.from_ms, to_ms: atMark.to_ms },
  };
});
const same = (a, b) => a && b && a.cycles === b.cycles && a.misses === b.misses;
const out = {
  run: name, mode: full ? 'full (all classes)' : 'lite (-F1 -F2: no kernel calls, no interrupts)',
  label: 'QEMU x86_64, software emulation, Windows host. SIMULATION. Not a QNX benchmark.',
  trace: m.trace, target: m.target, marks: m.marks,
  messages_found: recv.length, messages_expected: 2 * E,
  marks_missing: ['start', ...PHASES.map((p) => p.label), 'end'].filter((l) => !m.marks.some((x) => x.label === l)),
  phases: rows,
  verdict: {
    at_messages_identical: rows.filter((r) => same(r.arm_ctl, r.trace_at_messages)).length,
    at_marks_identical: rows.filter((r) => same(r.arm_ctl, r.trace_at_marks)).length,
    of: rows.length,
  },
  kev_bytes: fs.statSync(kev).size,
  counters_raw: counters,
};
fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ verdict: out.verdict, marks_missing: out.marks_missing, messages: [out.messages_found, out.messages_expected], trace: out.trace, kev_bytes: out.kev_bytes }, null, 1));
for (const r of rows) {
  const f = (o) => (o ? `${o.cycles}/${o.misses} max ${o.max_late_us}` : 'n/a');
  console.log(`${r.phase.padEnd(16)} arm_ctl ${f(r.arm_ctl).padEnd(22)} trace@msg ${f(r.trace_at_messages).padEnd(22)} trace@mark ${f(r.trace_at_marks)}`);
}
process.exit(0);
