// Shapes of the agent's JSON (target/agent.c) and of public/evidence.json (tools/extract.py).
export type Arm = { pid: number; period_us: number; prio: number; cycles: number; misses: number; last_late_us: number;
  max_late_us: number; joint_mdeg: number; sensor_errors: number; hist: number[] };
export type Ai = { pid: number; prio: number; load_on: number; threads: number; locked: number };
export type Guard = { sensor_pid: number; restarts: number; last_recovery_us: number; alarm: number; alarm_limit_us: number };
export type Tick = { type: 'tick'; t_ms: number; arm: Arm; ai: Ai; guard: Guard };
export type Proc = { pid: number; name: string; prio: number; threads: number; uid: number; type_id: number; vigil: boolean };
export type Procs = { type: 'procs'; list: Proc[]; links: { from: number; to: number }[] };
export type Probe = { phase: 'before' | 'after'; action: string; allowed: boolean; err: string };
export type AgentEvent = { type: 'event'; t_ms: number; what: string; ok: boolean; err: string };

export type PhaseTick = { t_s: number; cycles: number; misses: number; late_us: number; max_late_us: number;
  arm_prio: number; ai_prio: number; load_on: number };
export type Phase = { phase: 'baseline' | 'inverted' | 'fixed'; ticks: PhaseTick[]; cycles: number; misses: number;
  max_late_us: number; hist: number[] };
export type Evidence = {
  note: string; hist_edges_us: number[]; period_us: number;
  timing: { name: string; phases: Phase[] }[];
  recovery: { name: string; restarts: { restart: number; recovery_us: number; arm_misses: number }[];
    arm_misses_total: number; alarm_limit_us: number }[];
  lock: { name: string; probes: Probe[] }[];
  system: { procs: Proc[]; links: { from: number; to: number }[]; tick: Tick };
};

export const ms = (us: number) => (us / 1000).toFixed(us < 100000 ? 1 : 0);

/** The headline numbers, derived from the captures in one place so every page says the same thing. */
export type Summary = {
  periodMs: number;
  invMisses: number; invCycles: number; invMaxMs: string;   // run 1, AI above the arm
  fixedRuns: number[]; zeroRuns: number; fixMaxMs: string;  // misses after the fix, runs 0-3
  recUs: number[]; recMaxMs: string; recArmMisses: number;  // enforced-policy recovery run
  denied: number; deniedByPolicyAlone: number;              // enforced-policy lock run
  lateNowMs: string; captured: string;
};

export function summarize(ev: Evidence): Summary {
  const run1 = ev.timing.find((t) => t.name === 'timing-run1')!;
  const inv = run1.phases.find((p) => p.phase === 'inverted')!;
  const fixedOf = (n: string) => ev.timing.find((t) => t.name === n)!.phases.find((p) => p.phase === 'fixed')!;
  const runs = ['timing-run0', 'timing-run1', 'timing-run2', 'timing-run3'].map(fixedOf);
  const rec = ev.recovery.find((r) => r.name === 'recovery-secure') ?? ev.recovery[0];
  const recUs = rec.restarts.map((r) => r.recovery_us);
  const lock = (ev.lock.find((l) => l.name === 'lock-secure') ?? ev.lock[0]).probes;
  return {
    periodMs: ev.period_us / 1000,
    invMisses: inv.misses, invCycles: inv.cycles, invMaxMs: ms(inv.max_late_us),
    fixedRuns: runs.map((p) => p.misses), zeroRuns: runs.filter((p) => p.misses === 0).length,
    fixMaxMs: ms(Math.max(...runs.map((p) => p.max_late_us))),
    recUs, recMaxMs: ms(Math.max(...recUs)), recArmMisses: rec.arm_misses_total,
    denied: lock.filter((p) => p.phase === 'after' && !p.allowed).length,
    deniedByPolicyAlone: lock.filter((p) => p.phase === 'before' && !p.allowed).length,
    lateNowMs: ms(ev.system.tick.arm.last_late_us),
    captured: 'December 2026',
  };
}

/** What each rogue-AI probe tries to do to the arm, in plain words. */
export const ACT: Record<string, string> = { signal_arm: 'Stop the arm loop', reschedule_arm: 'Slow the arm loop down',
  raise_own_priority: 'Jump above the arm' };
