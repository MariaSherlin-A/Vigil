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

// The grid for one era: the timer's real period and the base. The period is fitted to the
// expiries (least squares over their period numbers), because an emulated timer can run a
// little off its nominal period: 10.013 ms instead of 10 on the brake target, which against a
// fixed 10 ms grid added up to 27 ms in 21 s and turned on-time steps into "misses" (G8).
// A fit more than 1 % off the nominal period is not trusted; the nominal one is used.
// The base is the earliest phase on that grid, so a late timer expiry itself still counts.
export function gridFromFires(fires, periodCyc, from, to) {
  const inWin = fires.filter((t) => t >= from && t < to);
  if (inWin.length === 0) return null;
  const first = inWin[0];
  // Period numbers from the gap to the previous expiry (not from the first one): with a slow
  // timer the total drift passes half a period and a fixed grid would number expiries wrong.
  const k = [0];
  for (let i = 1; i < inWin.length; i++) {
    k.push(k[i - 1] + Math.max(1, Number((inWin[i] - inWin[i - 1] + periodCyc / 2n) / periodCyc)));
  }
  const y = inWin.map((t) => Number(t - first));
  let P = periodCyc;
  if (inWin.length >= 10) {
    const n = k.length, mk = k.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { num += (k[i] - mk) * (y[i] - my); den += (k[i] - mk) ** 2; }
    const fit = den > 0 ? num / den : Number(periodCyc);
    if (Math.abs(fit - Number(periodCyc)) / Number(periodCyc) < 0.01) P = BigInt(Math.round(fit));
  }
  let best = null;
  inWin.forEach((t, i) => {
    const phase = t - BigInt(k[i]) * P;
    if (best === null || phase < best) best = phase;
  });
  return { base: best - P, period: P };   // step 1 is due one period after the base
}

// Kept for callers that want only the base on the nominal grid.
export function baseFromFires(fires, periodCyc, from, to) {
  const g = gridFromFires(fires, periodCyc, from, to);
  return g === null ? null : g.base;
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}

// Split the timer expiries into eras: a new era starts where the program re-armed its timer,
// shown by its own timer_settime calls (KER_CALL, only in a full trace). Guessing re-arms from
// the expiry times alone was tried and failed: under QEMU, expiries jitter by tens of ms and two
// different rules both split runs that had no re-arm (G3). Without kernel calls the whole trace
// is one era; phaseJumps() reports expiries that look like a re-arm, as a warning only.
export function timerEras(fires, P, settimes = []) {
  if (fires.length === 0) return [];
  const eras = [{ start: fires[0], fires: [] }];
  let si = 0;
  while (si < settimes.length && settimes[si] <= fires[0]) si++;
  for (const f of fires) {
    if (si < settimes.length && f > settimes[si]) {
      eras.push({ start: f, fires: [] });
      while (si < settimes.length && settimes[si] < f) si++;
    }
    eras[eras.length - 1].fires.push(f);
  }
  return eras.filter((e) => e.fires.length > 0);
}

// Expiries more than a quarter period off the grid of the first one (a re-arm, or heavy jitter).
export function phaseJumps(fires, P) {
  if (fires.length === 0) return 0;
  let n = 0;
  for (const f of fires) {
    const r = (f - fires[0]) % P;
    const off = r > P / 2n ? P - r : r;
    if (off > P / 4n) n++;
  }
  return n;
}

// One record per step that counted (arm_ctl's rule, generic base per era):
//   { t, skipped, late_us, end_late }  - t is when the step started (resume time if preempted
//   before it did anything). skipped periods and a late finish are misses.
export function stepRecords(steps, fires, P0, cyclesPerUs, settimes = []) {
  const eras = timerEras(fires, P0, settimes);
  const recs = [], periods = [];
  eras.forEach((era, i) => {
    const end = i + 1 < eras.length ? eras[i + 1].start : null;
    const g = gridFromFires(era.fires, P0, era.start, end ?? era.fires[era.fires.length - 1] + 1n);
    if (g === null) return;
    const { base, period: P } = g;
    periods.push(P);
    let nDue = 0n;
    for (const step of steps) {
      const t = step.resume ?? step.start;
      if (t < era.start - P || (end !== null && t >= end)) continue;
      const nowN = (t - base + P / 10n) / P;
      if (nowN <= nDue) continue;
      const due = base + (nDue + 1n) * P;
      recs.push({
        t,
        skipped: Number(nowN - nDue - 1n),
        late_us: Math.floor(t > due ? Number(t - due) / cyclesPerUs : 0),
        end_late: step.end !== null && step.end > base + (nowN + 1n) * P,
        run_us: step.end !== null ? Number(step.end - step.start) / cyclesPerUs : null,
      });
      nDue = nowN;
    }
  });
  return { eras: eras.length, recs, periods_us: periods.map((p) => Math.round(Number(p) / cyclesPerUs * 1000) / 1000) };
}

// Deadline results for the records whose step started in [from, to).
export function summarize(recs, from, to) {
  const sel = recs.filter((r) => r.t >= from && r.t < to);
  const hist = new Array(HIST_EDGES_US.length + 1).fill(0);
  let cycles = 0, misses = 0;
  const late = [], run = [];
  for (const r of sel) {
    cycles += r.skipped + 1;
    misses += r.skipped + (r.end_late ? 1 : 0);
    late.push(r.late_us);
    if (r.run_us !== null) run.push(r.run_us);
    let b = 0;
    while (b < HIST_EDGES_US.length && r.late_us >= HIST_EDGES_US[b]) b++;
    hist[b]++;
  }
  late.sort((a, b) => a - b);
  run.sort((a, b) => a - b);
  const q = (arr) => (arr.length ? { min: arr[0], p50: percentile(arr, 50), p99: percentile(arr, 99), max: arr[arr.length - 1] } : null);
  return { cycles, misses, lateness_us: q(late), step_run_us: q(run.map((x) => Math.round(x))), hist };
}
