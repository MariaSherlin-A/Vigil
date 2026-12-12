// Vigil: measure a periodic thread's deadlines from a QNX kernel trace, with no changes
// to the program under test.
//
// From the trace we take, for the target process:
//   timer expiry   SYSTEM :TIMER pid:<target>          (the kernel fired its periodic timer)
//   step start     COMM   :REC_PULSE pid:<target>      (the thread received the timer pulse;
//                  only on the timer's connection, from SND_PULSE_EXE scoid)
//   step end       the thread goes back for its next item: its MsgReceive call (full trace),
//                  the next pulse/message it receives, or THREAD :THRECEIVE (it blocked)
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

// COMM events that only the running thread itself can cause (not interrupt-driven deliveries).
const ACTIVITY = new Set(['SND_MESSAGE', 'SND_PULSE', 'REPLY_MESSAGE', 'SND_PULSE_DIS']);

// Walk the timeline once and collect everything the target did.
export function collect(events, pid, cyclesPerSec) {
  const running = new Map();            // cpu -> "pid/tid" now on that CPU
  const out = { fires: [], steps: [], msgs: [], settimes: [], tid: null };
  const pendingTimer = new Map();       // cpu -> time of a TIMER expiry for the target
  const oneMs = BigInt(Math.round(cyclesPerSec / 1000));
  const pendingMsg = new Map();         // cpu -> time of REC_MESSAGE for the target
  let timerScoid = null;
  let open = null;                      // step in progress
  // A step ends the first time the thread goes back for its next item: its MsgReceive call
  // (full trace), the next pulse or message it receives, or blocking (THRECEIVE). Waiting for
  // a block alone missed steps that ran straight on into queued pulses (seen in G3's hang).
  const close = (t) => {
    open.end = t;
    out.steps.push(open);
    open = null;
  };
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
      // Only an expiry that delivers the loop's pulse is a tick. The program's other timers
      // (TimerTimeout limits on driver calls) expire too, and counting them bent the grid on a
      // 10 ms loop (seen on the brake target, G8).
      pendingTimer.set(e.cpu, e.t);
    } else if (e.cls === 'COMM' && e.name === 'SND_PULSE_EXE' && epid === pid) {
      const tt = pendingTimer.get(e.cpu);
      if (tt !== undefined && e.t - tt < oneMs) out.fires.push(tt);
      pendingTimer.delete(e.cpu);
      timerScoid = e.f.scoid;           // the connection the kernel delivers timer pulses on
    } else if (e.cls === 'COMM' && e.name === 'REC_PULSE' && epid === pid &&
               (timerScoid === null || e.f.scoid === timerScoid)) {
      // Only timer pulses start a step. Other pulses (e.g. the disconnect pulse a client's
      // name_close() sends) are not work; counting them made fake steps (seen in G3).
      if (open) close(e.t);             // went straight on to the next pulse: that ends the step
      // resume: if the thread is preempted after receiving the pulse but before its first
      // kernel call, its own code has not run yet, so its step really starts when it runs again.
      open = { start: e.t, end: null, calls: 0, preempted: false, resume: null };
      const r = running.get(e.cpu);
      if (r) out.tid = r.split('/')[1];
    } else if (e.cls === 'THREAD' && e.name === 'THRECEIVE' && epid === pid) {
      if (open && (out.tid === null || String(e.f.tid) === out.tid)) close(e.t);
    } else if (e.cls === 'COMM' && e.name === 'REC_PULSE' && epid === pid) {
      if (open) close(e.t);             // another kind of pulse: the thread is back in MsgReceive
    } else if (e.cls === 'COMM' && e.name === 'REC_MESSAGE' && epid === pid) {
      if (open) close(e.t);             // a message: likewise
      pendingMsg.set(e.cpu, e.t);       // the target received a message; its contents follow
    } else if (pendingMsg.has(e.cpu) && e.cls === 'KER_EXIT' && e.name.startsWith('MSG_RECEIVEV')) {
      // Only a MsgReceive return that follows REC_MESSAGE pid:<target> on the same CPU is ours.
      // (Matching on "who was running" alone picked up other servers' receives: G1 notes.)
      if (e.f.rmsg0 !== undefined) out.msgs.push({ t: pendingMsg.get(e.cpu), type: e.f.rmsg0 & 0xffff });
      pendingMsg.delete(e.cpu);
    } else if (mine && e.cls === 'KER_CALL') {
      if (open && e.name.startsWith('MSG_RECEIVE')) close(e.t);   // full trace: exact end
      else if (open) open.calls++;
      if (e.name.startsWith('TIMER_SETTIME')) out.settimes.push(e.t);
    } else if (mine && open && e.cls === 'COMM' && ACTIVITY.has(e.name)) {
      // The thread's own code is running (it sent something). Used when the trace has no
      // kernel-call class (tracelogger -F1), so the preemption rule still works.
      open.calls++;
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

export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}

// One record per timer expiry (G8 rule). Each expiry of the loop's timer starts one step,
// in order (QNX queues the pulses); that step must END within one period of ITS expiry.
// An expiry whose step ends later, or never runs, is a miss. No global grid: an emulated
// timer drifts (10.013 ms for 10) and jitters by milliseconds under load, and every grid we
// fitted to it either hid misses or invented them on a 10 ms loop (brake target, G8). How
// late the timer itself fired is kept apart (tick_late_us), never folded in or dropped.
//   { t: expiry, start, late_us: start - expiry, end_late, run_us, tick_late_us, skipped: 0 }
export function stepRecords(steps, fires, P, cyclesPerUs) {
  const recs = [];
  const us = (c) => Number(c) / cyclesPerUs;
  const starts = steps.map((s) => s.resume ?? s.start);
  // Steps already running when the trace began, without their expiry in it, are dropped.
  let j = 0;
  while (j < steps.length && fires.length && starts[j] < fires[0]) j++;
  for (let i = 0; i < fires.length; i++) {
    const f = fires[i];
    const tick = i > 0 ? Math.max(0, Math.round(us(f - fires[i - 1] - P))) : 0;
    const due = f + P;
    if (j < steps.length) {
      const s = steps[j];
      recs.push({ t: f, start: starts[j], skipped: 0, late_us: Math.max(0, Math.floor(us(starts[j] - f))),
                  end_late: s.end === null || s.end > due, run_us: s.end !== null ? us(s.end - s.start) : null,
                  tick_late_us: tick });
      j++;
    } else if (i < fires.length - 1) {
      // No step for this expiry although a later one fired: a miss. (The last expiry of the
      // trace may simply have its step after the trace ended: not counted.)
      recs.push({ t: f, start: null, skipped: 1, late_us: Math.floor(us(fires[fires.length - 1] - f)),
                  end_late: false, run_us: null, tick_late_us: tick });
    }
  }
  const n = fires.length;
  const mean = n > 1 ? us(fires[n - 1] - fires[0]) / (n - 1) : null;
  return { eras: 1, recs, periods_us: mean === null ? [] : [Math.round(mean * 1000) / 1000],
           unpaired_steps: Math.max(0, steps.length - j) };
}

// Deadline results for the records whose step started in [from, to).
export function summarize(recs, from, to) {
  const sel = recs.filter((r) => r.t >= from && r.t < to);
  const hist = new Array(HIST_EDGES_US.length + 1).fill(0);
  let cycles = 0, misses = 0;
  const late = [], run = [], tick = [];
  for (const r of sel) {
    tick.push(r.tick_late_us ?? 0);
    cycles += 1;                        // one record = one timer expiry
    misses += r.skipped || r.end_late ? 1 : 0;
    late.push(r.late_us);
    if (r.run_us !== null) run.push(r.run_us);
    let b = 0;
    while (b < HIST_EDGES_US.length && r.late_us >= HIST_EDGES_US[b]) b++;
    hist[b]++;
  }
  late.sort((a, b) => a - b);
  run.sort((a, b) => a - b);
  const q = (arr) => (arr.length ? { min: arr[0], p50: percentile(arr, 50), p99: percentile(arr, 99), max: arr[arr.length - 1] } : null);
  tick.sort((a, b) => a - b);
  return { cycles, misses, lateness_us: q(late), step_run_us: q(run.map((x) => Math.round(x))),
           timer_late_us: q(tick), hist };
}
