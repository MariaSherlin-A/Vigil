# Vigil report schema: `vigil-report/1`

`vigil run` writes `report.json` (this schema) and `junit.xml` (the same results for CI) into the
evidence folder, next to one kernel trace (`.kev`) per measured attack and dumper core files.
Samples: `docs/evidence/g6/before/` (exit 1) and `docs/evidence/g6/after/` (exit 0).

The schema name changes only when a field is removed or changes meaning; new fields may be added.

## Top level

| field | type | meaning |
|---|---|---|
| `schema` | string | always `vigil-report/1` |
| `vigil_version` | string | the runner's version |
| `target` | string | `target` from the contract |
| `label` | string | `label` from the contract (for this repo: the SIMULATION notice) |
| `contract` | object | `file`, `sha256` of the contract text, `deadline`, `untrusted`, `policy`, `runs` |
| `started`, `finished` | string | ISO 8601 times (UTC) |
| `duration_s` | number | wall time of the run |
| `environment` | object | `target` (from the agent: `sysname`, `release`, `version`, `machine`, `cpus`, `cycles_per_sec`, `policy`, `policy_id`), `host` (`os`, `node`, `qemu`, `cpus`, optional `image` `{file, sha256}`), `note` |
| `summary` | object | `tests`, `passed`, `failed`, `errors`, `exit_code` |
| `results` | array | one entry per contract attack (below) |
| `evidence_dir` | string | where the traces, cores and this report are |

## `results[]`

| field | type | meaning |
|---|---|---|
| `id` | string | stable name, e.g. `hang-joint_sensor`, `storm-p10-15-20`, `escape-vision_ai_t`, `squeeze-50-20-10-5-2-1ms`, `policy-check` (also used in slog2 and file names) |
| `attack` | string | `crash`, `hang`, `storm`, `escape`, `wrong`, `squeeze`, `policy_check` |
| `params` | object | the attack's settings from the contract |
| `contract_line` | number | the line of this attack in the contract |
| `verdict` | string | `PASS` (the rule held), `FAIL` (a finding: the rule broke), `ERROR` (Vigil could not judge) |
| `key` | string | the one-line result shown in the CLI, e.g. `29 of 41 deadlines missed while joint_sensor was frozen 3000 ms` |
| `rule` | string | the rule in words |
| `runs` | array | one object per run (below); with `runs > 1` the verdict is the worst run |
| `stats` | object | only with `runs > 1`: per number, `{n, min, median, p99, max}` |

## `results[].runs[]`

Always present: `verdict`, `key`, `rule`, `numbers` (the attack's figures), `run` (1-based),
`seconds`, `evidence` (file names relative to `evidence_dir`), `notes` (things a reader must know,
e.g. `no core file: ...`). Per attack:

| attack | extra fields | `numbers` |
|---|---|---|
| crash | `phases`, `trace`, `supervisor` (the target's own counters when it reports them) | `misses`, `cycles`, `restart_ms` (from the trace: crash mark to the new process's PROCCREATE_NAME) |
| hang | `phases`, `trace`, `supervisor` | `misses`, `cycles`, `worst_late_us` |
| storm | `phases`, `trace`, `started` (each helper: type, uid, policy) | `misses`, `per_priority` |
| escape | `identity` (uid, type id, policy in force), `rows` (per right: policy grants, OS answer, result), `not_tried` | `escapes`, `tried`, `controls_ok` |
| wrong | `checks`, `phases`, `trace` | `outside`, `refused`, `target_min_mdeg`, `target_max_mdeg`, `safe_zone_mdeg`, `misses`, `cnn_infer_us_p50`, `cnn_infer_us_p99`, `cnn_mae_mdeg` |
| squeeze | `phases` (one per period, `squeeze_<N>ms`), `trace` (first run) | `required_period_ms`, `tightest_held_ms`, `first_miss_ms`, `per_period[]`: `period_ms`, `held`, `misses`, `cycles`, `worst_late_us`, `step_run_us_p50`, `timer_fires`, `timer_gap_us` (gaps between the kernel's TIMER expiries for the process), `expiry_to_receive_us` (expiry to the process receiving its pulse). Verdict is about the contract period only; the rest is a margin figure for that emulator or board. |
| policy_check | `findings[]` (`severity` high/medium/info, `type`, `role` app/harness, `right`, `why`, `limited_to`, `nonroot`, `test_only`, `file`, `line`), `reach` (per type: the server types it may connect to) | `high`, `medium`, `info` (app types only), `harness_findings`, `ability_blocks`. Static: reads the policy files, runs nothing. FAIL on any high finding in an app type. |

`phases[]`: one per trace mark (`baseline`, the attack phase(s), `after`): `label`, `from_ms`,
`to_ms`, `cycles`, `misses`, `lateness_us {min, p50, p99, max}`, `step_run_us`, `timer_late_us`, `hist`.

The deadline rule (since G8): each expiry of the loop's timer (a kernel TIMER event that delivers
the loop's pulse) starts one step, in order; that step must end within one period of that expiry.
`cycles` = timer expiries in the phase; `misses` = expiries whose step ended later, or never ran
while later expiries came. `lateness_us` = step start minus its expiry. `timer_late_us` = how much
longer than one period the gap before each expiry was: the timer's own lateness, kept apart so
it is neither folded into the misses nor hidden (an emulated timer jitters by milliseconds).
`trace`: `cycles_per_sec`, `events`, `duration_ms`, `qnx`, `cpus`, `tracelogger`, `buffers`, `gaps`.

## Exit codes and JUnit

`0` every rule held, `1` at least one `FAIL`, `2` at least one `ERROR` (an error wins over a failure).
In `junit.xml` each result is a `<testcase classname="vigil.<target>" name="<id>">`; `FAIL` becomes
`<failure type="vigil.finding">`, `ERROR` becomes `<error type="vigil.harness_error">`.

## Timelines: `vigil-timeline/1`

Beside each trace `<name>.kev` Vigil writes `<name>.timeline.json` for the report viewer
(`vigil run` does it after measuring; `vigil timeline <dir>` re-creates them for stored evidence).
Every value comes from the same measurement as the verdict. Times are ms from the trace's first event.

| field | meaning |
|---|---|
| `source` | the trace file it came from |
| `process`, `period_ms`, `rule` | the deadline process, its period and the deadline rule |
| `marks[]` | `{label, at_ms}`: Vigil's phase marks (the moment each attack phase began) |
| `steps[]` | one per timer expiry: `t` expiry, `s` step start (null: no step), `run_ms`, `late_ms` (start - expiry), `miss` 0/1 |
| `lanes[]` | `{process, role, cpu_share, spans}`. `spans` are `[from_ms, to_ms, state]` at 0.1 ms resolution, state `run`, `ready` (wants a CPU), `stopped` (SIGSTOP), `gone` (no thread left); a gap means blocked (waiting). `role`: `deadline`, `stopped`, `restarted`, `ended`, `started` or `busy`, chosen from the trace alone |
