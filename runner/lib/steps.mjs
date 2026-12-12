// Vigil: measure a periodic thread's deadlines from a QNX kernel trace, with no changes
// to the program under test.
//
// From the trace we take, for the target process:
//   timer expiry   SYSTEM :TIMER pid:<target>          (the kernel fired its periodic timer)
//   step start     COMM   :REC_PULSE pid:<target>      (the thread received the timer pulse)
//   step end       THREAD :THRECEIVE pid:<target>      (it blocked again, waiting for the next)
//
// Deadline rule (the same one arm_ctl applies to itself, so the two can be compared):
//   step n is due at base + n * period. Lateness = start - due.
//   A miss is a whole period with no step, or a step that ends after base + (n + 1) * period.
//
// Where "base" comes from:
//   generic  - estimated from the kernel's timer expiries alone (the earliest phase seen).
//              Needs only the process name and the period, so it works on code we did not write.
//   mirror   - the moment the program called timer_settime (KER_CALL TIMER_SETTIME), which is
//              where arm_ctl takes its own base. Used only to validate the generic method.

export const HIST_EDGES_US = [100, 250, 500, 1000, 2000, 5000, 10000];

// Walk the timeline once and collect everything the target did.
export function collect(events, pid) {
  const running = new Map();            // cpu -> "pid/tid" now on that CPU
  const out = { fires: [], steps: [], msgs: [], settimes: [], tid: null };
  const pendingMsg = new Map();         // cpu -> time of REC_MESSAGE for the target
  let open = null;                      // step in progress
  for (const e of events) {
    const epid = e.f.pid !== undefined ? Number(e.f.pid) : null;
    if (e.cls === 'THREAD' && e.name === 'THRUNNING') {
      running.set(e.cpu, `${epid}/${e.f.tid}`);
      if (open && open.preempted && open.resume === null && epid === pid) open.resume = e.t;
      continue;
    }
    if (e.cls === 'THREAD' && e.name === 'THREADY' && epid === pid && open && open.calls === 0) {
      open.preempted = true;            // preempted before doing anything: see resume below
      continue;
    }
    const mine = (running.get(e.cpu) || '').startsWith(pid + '/');
    if (e.cls === 'SYSTEM' && e.name === 'TIMER' && epid === pid) {
      out.fires.push(e.t);
    } else if (e.cls === 'COMM' && e.name === 'REC_PULSE' && epid === pid) {
      if (open) out.steps.push(open);   // never blocked in between: close at the next start
      // resume: if the thread is preempted after receiving the pulse but before its first
      // kernel call, its own code has not run yet, so its step really starts when it runs again.
      open = { start: e.t, end: null, calls: 0, preempted: false, resume: null };
      const r = running.get(e.cpu);
      if (r) out.tid = r.split('/')[1];
    } else if (e.cls === 'THREAD' && e.name === 'THRECEIVE' && epid === pid) {
      if (open && (out.tid === null || String(e.f.tid) === out.tid)) {
        open.end = e.t;
        out.steps.push(open);
        open = null;
      }
    } else if (e.cls === 'COMM' && e.name === 'REC_MESSAGE' && epid === pid) {
      pendingMsg.set(e.cpu, e.t);       // the target received a message; its contents follow
    } else if (pendingMsg.has(e.cpu) && e.cls === 'KER_EXIT' && e.name.startsWith('MSG_RECEIVEV')) {
      // Only a MsgReceive return that follows REC_MESSAGE pid:<target> on the same CPU is ours.
      // (Matching on "who was running" alone picked up other servers' receives: G1 notes.)
      if (e.f.rmsg0 !== undefined) out.msgs.push({ t: pendingMsg.get(e.cpu), type: e.f.rmsg0 & 0xffff });
      pendingMsg.delete(e.cpu);
    } else if (mine && e.cls === 'KER_CALL') {
      if (open && !e.name.startsWith('MSG_RECEIVE')) open.calls++;
      if (e.name.startsWith('TIMER_SETTIME')) out.settimes.push(e.t);
    }
  }
  if (open) out.steps.push(open);
  return out;
}

// Apply the deadline rule to the steps that start in [from, to).
export function evaluate(steps, base, periodCyc, cyclesPerUs, from, to) {
  const P = periodCyc;
  const r = { cycles: 0, misses: 0, max_late_us: 0, hist: new Array(HIST_EDGES_US.length + 1).fill(0), late_us: [] };
  let nDue = 0n;
  for (const step of steps) {
    const s = { start: step.resume ?? step.start, end: step.end };
    if (s.start < from || s.start >= to) continue;
    const nowN = (s.start - base + P / 10n) / P;
    if (nowN <= nDue) continue;                       // this period already had its step
    const skipped = nowN - nDue - 1n;
    const due = base + (nDue + 1n) * P;
    const late = s.start > due ? Number(s.start - due) / cyclesPerUs : 0;
    r.misses += Number(skipped);
    r.cycles += Number(skipped) + 1;
    nDue = nowN;
    if (s.end !== null && s.end > base + (nowN + 1n) * P) r.misses++;
    const lateUs = Math.floor(late);
    r.max_late_us = Math.max(r.max_late_us, lateUs);
    r.late_us.push(lateUs);
    let b = 0;
    while (b < HIST_EDGES_US.length && lateUs >= HIST_EDGES_US[b]) b++;
    r.hist[b]++;
  }
  return r;
}

// Generic base: the timer expiries in [from, to) put on a grid of one period;
// the base is the earliest phase, so the lateness of the timer itself counts too.
export function baseFromFires(fires, periodCyc, from, to) {
  const inWin = fires.filter((t) => t >= from && t < to);
  if (inWin.length === 0) return null;
  const first = inWin[0];
  let best = first;
  for (const t of inWin) {
    const k = (t - first + periodCyc / 2n) / periodCyc;
    const phase = t - k * periodCyc;
    if (phase < best) best = phase;
  }
  return best - periodCyc;              // step 1 is due one period after the base
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}
