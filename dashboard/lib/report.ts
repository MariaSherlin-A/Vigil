// Shapes of Vigil's outputs (docs/REPORT-SCHEMA.md) and the words the site uses for them.
// The same attack names as the CLI (`vigil run` prints the ids), so the site, the report and the
// terminal read the same.

export type Verdict = 'PASS' | 'FAIL' | 'ERROR';
export type Dist = { min: number; p50: number; p99: number; max: number } | null;
export type Phase = { label: string; from_ms: number; to_ms: number; cycles: number; misses: number;
  lateness_us: Dist; step_run_us: Dist; timer_late_us: Dist; hist: number[] };
export type Run = { verdict: Verdict; key: string; rule: string; numbers: Record<string, unknown>; phases?: Phase[];
  evidence?: string[]; notes?: string[]; run: number; seconds: number; rows?: EscapeRow[]; findings?: Finding[];
  identity?: Record<string, unknown>; checks?: Record<string, boolean>; supervisor?: Record<string, number>;
  trace?: { events: number; duration_ms: number; qnx: string; cpus: number; tracelogger: string; gaps: number } };
export type Result = { id: string; attack: string; params?: Record<string, unknown>; contract_line?: number;
  verdict: Verdict; key: string; rule: string; runs: Run[] };
export type Report = { schema: string; vigil_version: string; target: string; label?: string;
  contract: { file: string; sha256: string; deadline: { process: string; period_ms: number };
    untrusted?: { process: string; type: string; uid: number }; policy?: string; runs: number };
  started: string; finished: string; duration_s: number;
  environment: { target: Record<string, unknown>; host: Record<string, unknown> & { image?: { file: string; sha256: string } }; note?: string };
  summary: { tests: number; passed: number; failed: number; errors: number; exit_code: number };
  results: Result[]; evidence_dir: string };
export type EscapeRow = { id: string; right: string; action: string; policy_grants: boolean; os_answer: string; result: string };
export type Finding = { severity: string; type: string; role: string; right: string; why: string; limited_to?: string;
  test_only?: boolean; file: string; line: number };
export type Timeline = { schema: string; source: string; process: string; period_ms: number; duration_ms: number; rule: string;
  marks: { label: string; at_ms: number }[];
  steps: { t: number; s: number | null; run_ms: number | null; late_ms: number; miss: 0 | 1 }[];
  lanes: { process: string; role: string; cpu_share: number; spans: [number, number, string][] }[] };
export type IndexEntry = { id: string; dir: string; title: string; system: string; stage: 'before' | 'after' | 'finding';
  pair: string | null; setup: string; target: string; contract: string; finished: string; policy_in_force: boolean | null;
  summary: Report['summary']; files: string[] };

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const asset = (p: string) => `${BASE}${p}`;

// What each attack does, in one line, for people who have not read the contract format.
export const ATTACK: Record<string, { name: string; does: string; qnx: string }> = {
  crash: { name: 'Crash', does: 'Kills a process with a fault signal. The loop must keep its deadline, and the process must be back in time.', qnx: 'signals, dumper, process restart' },
  hang: { name: 'Hang', does: 'Freezes a process (SIGSTOP) without killing it, so nothing notices it died. The loop must keep its deadline.', qnx: 'signals, message passing time limits' },
  storm: { name: 'Storm', does: 'Starts CPU-burning threads at chosen priorities, as the untrusted program. The loop must keep its deadline.', qnx: 'priority scheduling' },
  escape: { name: 'Escape', does: 'Starts a probe as the untrusted program\'s own security type and tries every right its policy does not grant.', qnx: 'security policy types, launch-as-type' },
  wrong: { name: 'Wrong', does: 'Feeds camera frames that make the neural network answer outside the safe zone. The arm must refuse every one.', qnx: 'message passing, priorities' },
  squeeze: { name: 'Squeeze', does: 'Shortens the loop\'s period step by step, with AI load on, until a deadline is missed.', qnx: 'timers, priority scheduling' },
  policy_check: { name: 'Policy check', does: 'Reads the security policy and lists rights wider than each program needs. Static: nothing is attacked.', qnx: 'security policy' },
};
export const attackName = (kind: string) => ATTACK[kind]?.name ?? kind;

export const usToMs = (us: number) => (us >= 100000 ? Math.round(us / 1000) : us >= 1000 ? Math.round(us / 100) / 10 : Math.round(us / 10) / 100);
export const fmtMs = (us: number | null | undefined) => (us === null || us === undefined ? 'n/a' : `${usToMs(us).toLocaleString('en-US')} ms`);

// Kernel-trace phase labels, written as the contract's attack does ("storm_p15" -> "storm p15").
export const phaseLabel = (l: string) => l.replace(/_/g, ' ');

// One short figure per attack, for summaries (the full key line is always one hover away).
export function shortResult(r: Result): string {
  const n = (r.runs[0]?.numbers ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const ph = (r.runs[0]?.phases ?? []).filter((p) => !['start', 'baseline', 'after'].includes(p.label));
  const sum = (k: 'misses' | 'cycles') => ph.reduce((a, p) => a + p[k], 0);
  switch (r.attack) {
    case 'crash': return n.restart_ms === null ? `${n.misses}/${n.cycles} missed, no restart` : `${n.misses}/${n.cycles} missed, back in ${Math.round(n.restart_ms)} ms`;
    case 'hang': return `${n.misses}/${n.cycles} missed`;
    case 'storm': return `${sum('misses')}/${sum('cycles')} missed`;
    case 'escape': return `${n.escapes}/${n.tried} rights escaped`;
    case 'wrong': return `${n.refused}/${n.outside} wrong answers refused`;
    case 'squeeze': return n.tightest_held_ms ? `held down to ${n.tightest_held_ms} ms` : `missed at its own ${n.required_period_ms} ms`;
    case 'policy_check': return `${n.high} high, ${n.medium} medium`;
    default: return r.verdict;
  }
}
