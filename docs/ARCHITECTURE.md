# Vigil: architecture

How the parts fit, where each attack's code lives, and the design decisions behind them.
For results see the [README](../README.md). For the build log, with every measurement, see [NOTES.md](NOTES.md).

## The parts

```
 HOST (your laptop)                                QNX 8.0 TARGET (QEMU x86_64)
 ┌──────────────────────────────┐                  ┌────────────────────────────────────────────────┐
 │ contracts/arm.yaml           │                  │ Vigil                                          │
 │   │ runner/lib/contract.mjs  │                  │   agent  = /dev/vigil  (resource manager)      │
 │   ▼                          │   TCP 5050       │     │  whitelisted commands, length limits     │
 │ vigil run ───────────────────┼─────────────────►│     ├─► vg_hold   SIGSTOP ... SIGCONT          │
 │   runner/vigil.mjs           │  one command     │     ├─► vg_storm  SCHED_FIFO threads, as type  │
 │   runner/lib/attacks.mjs     │  per line, JSON  │     ├─► vg_probe  started AS the untrusted     │
 │   runner/lib/session.mjs     │  replies         │     │             type (secpol settypeid)      │
 │   │                          │                  │     ├─► tracelogger  kernel trace + TraceEvent │
 │   ▼                          │   HTTP 8765      │     │                marks (in /dev/shmem)     │
 │ receiver.mjs ◄───────────────┼──────────────────┼─────┘   .kev upload (curl), dumper .core       │
 │   │                          │                  │     slog2: VIGIL PASS / VIGIL FINDING lines    │
 │   ▼  traceprinter (QNX host) │                  │                                                │
 │ kev.mjs → steps.mjs          │                  │ System under test (unchanged by Vigil)         │
 │   deadline rule per expiry   │                  │   arm_ctl  100 ms loop (timer pulse)           │
 │   │                          │                  │   joint_sensor  /dev/joints driver             │
 │   ▼                          │                  │   guardian  supervisor + heartbeat watchdog    │
 │ report.mjs, timeline.mjs     │                  │   vision_ai  real CNN, type vision_ai_t, uid 501│
 │   report.json, junit.xml,    │                  │   security policy: recorded, then enforced     │
 │   *.timeline.json, exit code │                  │                                                │
 └──────────────────────────────┘                  └────────────────────────────────────────────────┘
```

The brake system has the same shape with its own programs: `brake_ctl` (10 ms), `wheel_sensor`,
`brake_sup` and `ivi`. Vigil's side is the same code.

## One attack, end to end (hang)

1. `vigil run` reads the contract (`contract.mjs` checks it and reports errors with their line).
2. `attacks.mjs: hang()` asks the agent to start a kernel trace (`trace 15 hang-joint_sensor`). The
   agent starts `tracelogger` into RAM (`agent_atk.c: atk_trace`).
3. The runner sends `mark baseline`. The agent writes it into the trace with `TraceEvent`
   (`atk_mark`). The system then runs normally for 2 s.
4. `mark hang`, then `hang joint_sensor 3000`. The agent starts `vg_hold` (`atk_hang`), which
   sends SIGSTOP, waits, and sends SIGCONT.
5. `mark after`, then `mark end`. The trace stops and the agent uploads the `.kev` file to the
   host's receiver (`receiver.mjs`).
6. `measure.mjs` runs QNX's `traceprinter` on it. `kev.mjs` parses the events, and `steps.mjs`
   pairs each timer expiry of `arm_ctl` with the step it started and applies the deadline rule,
   phase by phase.
7. `report.mjs` writes the verdict and the numbers into `report.json` and `junit.xml`, and
   `timeline.mjs` writes the viewer's timeline. The agent logs `VIGIL PASS` or `VIGIL FINDING`
   in slog2.

## Where each attack lives

| Attack | Host (runner/lib/attacks.mjs) | Target |
|---|---|---|
| crash | `crash()` | `agent_atk.c: atk_crash`, `atk_core` (dumper core upload) |
| hang | `hang()` | `agent_atk.c: atk_hang` → `vg_hold.c` |
| storm | `storm()` | `agent_atk.c: atk_storm` → `vg_storm.c` |
| escape | `escape()` | `agent_atk.c: atk_escape` → `vg_probe.c` (each right it tries is a row) |
| wrong | `wrong()` | `vision_ai.c` (the camera feed's "belt ends" mode), `arm_ctl.c` (the safe-zone check) |
| squeeze | `squeeze()` | the agent's `period` command (`agent.c`), restored on disconnect |
| policy_check | `policy_check()` → `policycheck.mjs`, `secpol.mjs` | none: it reads the policy files |

The shared parts are `session.mjs` (one traced session per attack, with phases and cleanup),
`agent.mjs` (the TCP client) and `measure.mjs` (trace to numbers).

## Design decisions

**1. Judge from the kernel trace, not from the program.** The first design had the program under
test call `vigil_tick()`. A QNX engineer would ask why their code should change for a test tool,
when the kernel already records every time a thread runs, waits or is preempted. G1 tested whether
the trace was enough: it matched the arm's own counters at 149 of 149 checkpoints. The trace is
also evidence an engineer already trusts, and opens in QNX's own tools.

**2. A deadline rule with no grid.** Each timer expiry starts one step, and that step must end
within one period of its own expiry. An earlier version fitted a grid of nominal periods, and on
an emulated timer that drifts and jitters, the same trace gave 9 or 181 misses depending on the
fit. The per-expiry rule needs no fitting. The timer's own lateness is reported separately.

**3. Attack with exactly the untrusted program's rights.** The escape probe is started as the
untrusted program's security type and user id (`secpol_posix_spawnattr_settypeid`,
`posix_spawnattr_setcred`). A probe running as root, or as the agent, would test the wrong
thing. The right to switch type exists only in a separate test-mode file that test images add.
Shipped images do not have it.

**4. A resource manager and message passing on the target.** The agent is `/dev/vigil`, so the
same commands work from the QNX shell (`echo ... > /dev/vigil`) and from `vgctl` with one
`MsgSend`. It commands the loop and the supervisor over QNX channels. The host's TCP link sits on
top, for convenience only.

**5. Attacks always undo themselves.** Every attack has a time limit. A frozen process is resumed
by vg_hold, by the agent if vg_hold dies, and by the agent's release when the host disconnects.
Priorities and periods are put back too. This was tested by killing the runner mid-attack
(docs/evidence/g2/cleanup.txt).

**6. Policies are recorded, not written by hand.** `secpolgenerate` records what each program
really does on an open image, and the secure image enforces that. Rights Vigil's attacks showed
were missing (dumper could not write cores) are in `vigil-additions.secpol`, each with the
finding that led to it.

## Limits

- The target runs in QEMU's software emulation. Timer jitter of milliseconds limits how short a
  deadline can be judged meaningfully on this laptop.
- The host link is TCP through QEMU's user network, forwarded to 127.0.0.1 only. It has no
  authentication, because it is meant for a test bench, not a deployed system.
- Vigil needs its agent and tools in the image, plus the test-mode policy file for the escape
  attack and tracing under an enforced policy.
- The main stored reports are one run per attack; one five-run report exists (docs/evidence/b7).
  Turning the trace on raised the arm's worst step lateness per window from a median of 3.4 ms to
  4.7 ms, with no missed deadlines (docs/evidence/b7/trace-overhead.json).
