// Shapes of the agent's JSON (target/agent.c) and of public/evidence.json (tools/extract.py).
export type Dose = { pid: number; period_us: number; prio: number; cycles: number; misses: number; last_late_us: number;
  max_late_us: number; flow_mlh_x10: number; sensor_errors: number; hist: number[] };
export type Sync = { pid: number; prio: number; load_on: number; threads: number; locked: number };
export type Guard = { sensor_pid: number; restarts: number; last_recovery_us: number; alarm: number; alarm_limit_us: number };
export type Tick = { type: 'tick'; t_ms: number; dose: Dose; sync: Sync; guard: Guard };
export type Proc = { pid: number; name: string; prio: number; threads: number; uid: number; type_id: number; vigil: boolean };
export type Procs = { type: 'procs'; list: Proc[]; links: { from: number; to: number }[] };
export type Probe = { phase: 'before' | 'after'; action: string; allowed: boolean; err: string };
export type AgentEvent = { type: 'event'; t_ms: number; what: string; ok: boolean; err: string };

export type PhaseTick = { t_s: number; cycles: number; misses: number; late_us: number; max_late_us: number;
  dose_prio: number; sync_prio: number; load_on: number };
export type Phase = { phase: 'baseline' | 'inverted' | 'fixed'; ticks: PhaseTick[]; cycles: number; misses: number;
  max_late_us: number; hist: number[] };
export type Evidence = {
  note: string; hist_edges_us: number[]; period_us: number;
  timing: { name: string; phases: Phase[] }[];
  recovery: { name: string; restarts: { restart: number; recovery_us: number; pump_misses: number }[];
    pump_misses_total: number; alarm_limit_us: number }[];
  lock: { name: string; probes: Probe[] }[];
  system: { procs: Proc[]; links: { from: number; to: number }[]; tick: Tick };
};

export const ms = (us: number) => (us / 1000).toFixed(us < 100000 ? 1 : 0);
