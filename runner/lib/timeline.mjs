// Vigil: a compact timeline from a measured kernel trace, for the report viewer.
//
//   const tl = buildTimeline(measure, { source: 'hang-joint_sensor.kev' });
//
// It keeps three things from the trace, with times in ms from the first event:
//   marks  - Vigil's phase marks (when each attack phase began)
//   steps  - one record per timer expiry of the loop: expiry, step start, run time, missed or not
//            (the same records the verdict was computed from; nothing re-derived)
//   lanes  - per process, what its threads were doing: run (on a CPU), ready (wants a CPU but
//            something else has it), stopped (SIGSTOP), blocked (waiting for a message, a timer,
//            a mutex...; not listed, a gap means blocked), gone (no thread: crashed, not yet
//            restarted). A process with several threads shows the busiest state of any of them.
//
// Which processes get a lane is decided from the trace alone, so it works on any target: the
// deadline process first, then processes that were stopped, died or were started during the
// trace (what an attack does), then those that used the most CPU. Kernel idle (pid 1) and
// Vigil's own tracelogger are left out.
import { processNames } from './kev.mjs';

const RANK = { run: 3, ready: 2, stopped: 1, blocked: 0, gone: -1 };
const STATE = { THRUNNING: 'run', THREADY: 'ready', THSTOPPED: 'stopped' };
const GONE = new Set(['THDEAD', 'THDESTROY']);
const SKIP = new Set(['tracelogger']);
export const TIMELINE_SCHEMA = 'vigil-timeline/1';

// run.kev -> run.timeline.json (beside it; the viewer finds it by this name)
export function timelinePath(kev) {
  return kev.replace(/\.kev(\.gz)?$/, '') + '.timeline.json';
}

// Spans at a fixed resolution: each resMs slot takes the busiest state seen in it (so a 0.05 ms
// run is still drawn, as one slot), then equal neighbours are merged. [from_ms, to_ms, state].
export function compact(spans, resMs) {
  const out = [];
  let slot = -1, best = null;
  const push = (k, s) => {
    const last = out[out.length - 1];
    const from = Math.round(k * resMs * 1000) / 1000, to = Math.round((k + 1) * resMs * 1000) / 1000;
    if (last && last[2] === s && last[1] === from) last[1] = to;
    else out.push([from, to, s]);
  };
  for (const [a, b, s] of spans) {
    const k0 = Math.floor(a / resMs), k1 = Math.max(k0, Math.ceil(b / resMs) - 1);
    for (let k = k0; k <= k1; k++) {
      if (k === slot) { if (RANK[s] > RANK[best]) best = s; continue; }
      if (slot >= 0) push(slot, best);
      if (k1 - k > 1 && k > k0) {               // a long span: fill its middle in one go
        push(k, s);
        const last = out[out.length - 1];
        last[1] = Math.round(k1 * resMs * 1000) / 1000;
        k = k1 - 1;
        slot = -1;
        continue;
      }
      slot = k;
      best = s;
    }
  }
  if (slot >= 0) push(slot, best);
  return out;
}

function base(name) {
  return name.split('/').pop();
}

export function buildTimeline(m, { source = null, maxLanes = 4, resMs = 0.1 } = {}) {
  const events = m._events;
  const cyclesPerMs = m.trace.cycles_per_sec / 1000;
  const t0 = events[0].t;
  const ms = (t) => Math.round(Number(t - t0) / cyclesPerMs * 100) / 100;
  const names = processNames(events);
  const loopPid = m._pid;
  const loopName = base(names.get(loopPid) ?? m.target.process);

  // Per process (by name, so a restarted driver stays on one lane): thread states over time.
  const procs = new Map();        // name -> { threads: Map(tid -> state), state, since, spans, runCyc, events }
  const pidName = (pid) => {
    const n = names.get(pid);
    return n ? base(n) : null;
  };
  const lane = (name) => {
    let p = procs.get(name);
    if (!p) procs.set(name, (p = { threads: new Map(), state: null, since: null, spans: [], runCyc: 0n, stopped: false, died: false, born: false }));
    return p;
  };
  const settle = (p, t) => {
    let best = null;
    for (const s of p.threads.values()) if (best === null || RANK[s] > RANK[best]) best = s;
    if (best === null && p.state !== null) best = 'gone';     // no thread left (until a restart)
    if (best === p.state) return;
    if (p.state !== null) {
      if (p.state === 'run') p.runCyc += t - p.since;
      p.spans.push([p.since, t, p.state]);
    }
    p.state = best;
    p.since = t;
  };
  const tracedFrom = new Set();   // processes that existed when the trace began
  for (const e of events) {
    if (e.cls === 'PROCESS' && e.name === 'PROCCREATE_NAME') {
      // The trace opens with one PROCCREATE_NAME per running process, all in the first moments.
      // One seen later means the process was started during the trace (a driver restart, a probe).
      const n = pidName(Number(e.f.pid));
      if (n && e.t - t0 > BigInt(Math.round(cyclesPerMs * 50))) lane(n).born = true;
      else if (n) tracedFrom.add(n);
      continue;
    }
    if (e.cls === 'PROCESS' && e.name === 'PROCDESTROY') {
      const n = pidName(Number(e.f.pid));
      if (n && procs.has(n)) procs.get(n).died = true;
      continue;
    }
    if (e.cls !== 'THREAD' || e.f.pid === undefined) continue;
    const pid = Number(e.f.pid);
    if (pid === 1) continue;                                   // kernel idle threads
    const n = pidName(pid);
    if (!n || SKIP.has(n)) continue;
    const p = lane(n);
    const key = `${pid}/${e.f.tid}`;
    if (GONE.has(e.name)) {
      p.threads.delete(key);
      if (e.name === 'THDEAD') p.died = p.died || p.threads.size === 0;
    } else {
      const s = STATE[e.name] ?? 'blocked';
      if (s === 'stopped') p.stopped = true;
      p.threads.set(key, s);
    }
    settle(p, e.t);
  }
  const tEnd = events[events.length - 1].t;
  for (const p of procs.values()) {
    if (p.state !== null) {
      if (p.state === 'run') p.runCyc += tEnd - p.since;
      p.spans.push([p.since, tEnd, p.state]);
    }
  }

  // Choose the lanes.
  const score = (n, p) => (n === loopName ? 1e18 : 0) + (p.stopped || p.died || p.born ? 1e15 : 0) + Number(p.runCyc);
  const chosen = [...procs.entries()].filter(([n, p]) => p.spans.length && (n === loopName || p.stopped || p.died || p.born || p.runCyc > 0n))
    .sort((a, b) => score(b[0], b[1]) - score(a[0], a[1])).slice(0, maxLanes);

  const total = Number(tEnd - t0);
  const lanes = chosen.map(([n, p]) => ({
    process: n,
    role: n === loopName ? 'deadline' : (p.died && p.born && tracedFrom.has(n) ? 'restarted' : p.stopped ? 'stopped' : p.died ? 'ended' : p.born ? 'started' : 'busy'),
    cpu_share: Math.round(Number(p.runCyc) / total * 1000) / 1000,
    // blocked is the default and is not listed: a gap in spans means waiting
    spans: compact(p.spans.map(([a, b, s]) => [Number(a - t0) / cyclesPerMs, Number(b - t0) / cyclesPerMs, s]), resMs)
      .filter((x) => x[2] !== 'blocked')
      // gone only between a death and a restart; after the last exit there is simply nothing
      .filter((x, k, a) => x[2] !== 'gone' || k < a.length - 1),
  }));

  const steps = m._recs.map((r) => ({
    t: ms(r.t),
    s: r.start === null ? null : ms(r.start),
    run_ms: r.run_us === null ? null : Math.round(r.run_us / 10) / 100,
    late_ms: Math.round(r.late_us / 10) / 100,
    miss: r.skipped || r.end_late ? 1 : 0,
  }));

  return {
    schema: TIMELINE_SCHEMA,
    source,
    process: loopName,
    period_ms: m.target.period_us / 1000,
    duration_ms: ms(tEnd),
    rule: m.target.rule,
    marks: m.marks,
    steps,
    lanes,
  };
}
