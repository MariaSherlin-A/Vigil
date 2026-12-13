# Vigil

**Find where your robot breaks, before it does.**

You write down what your QNX system must never do. Vigil attacks the running system until it finds
where that breaks, and gives you the evidence in QNX's own formats: kernel traces (`.kev`), dumper
core files and slog2 lines, plus a `report.json`, a JUnit file and an exit code for CI.

> **SIMULATION.** The robot arm and the brake loop in this repo are simulated and drive no hardware.
> The camera frames are synthetic, but the neural network beside the arm is real: a CNN with
> 11,825 parameters (46.2 KB) and a mean error of 0.615 deg on 2,000 held-out frames
> ([docs/evidence/g5b/training.json](docs/evidence/g5b/training.json)).
> Every number here was measured in QEMU (software emulation, 2 vCPUs) on one Windows laptop.
> These are the systems' own deadlines, not a benchmark of QNX.

![The attack lab on Vigil's site: the real kernel trace of the brake loop's hang attack, replayed](dashboard/stills/home-lab-1440.png)

## What it does

```yaml
# contracts/arm.yaml (abridged)
target: robot-arm
deadline:  { process: arm_ctl, period_ms: 100 }        # the loop that must never be late
untrusted: { process: vision_ai, type: vision_ai_t, uid: 501 }
attacks:
  - crash:   { process: joint_sensor, recover_ms: 500 }
  - hang:    { process: joint_sensor, ms: 3000 }       # SIGSTOP: alive, silent, never "dies"
  - storm:   { priorities: [10, 15, 20], threads: 2, ms: 3000, as_untrusted: true }
  - escape:  { command: vigil_arm, reach: { ... } }    # try every right the policy does not grant
  - wrong:   { ms: 5000 }                              # make the AI answer outside the safe zone
  - squeeze: { periods_ms: [50, 20, 10, 5, 2, 1], ms: 3000, load: true }
  - policy_check: { types: [arm_ctl_t, guardian_t, vision_ai_t] }
```

```
$ node runner/vigil.mjs run contracts/arm.yaml
```

Vigil runs each attack in its own kernel-traced session (baseline, attack, after), marks each
phase in the trace, and judges the result from the trace, not from what the program reports
about itself. A deadline is met when the step that a timer expiry starts finishes within one
period of that expiry. The program under test is not changed.

## What it found (real runs)

The same contracts, run before and after the fixes that Vigil's findings led to.

**Robot arm** (100 ms loop, real CNN beside it): [before](docs/evidence/selftest/before/report.json) exit 1, 5 findings → [after](docs/evidence/selftest/after/report.json) exit 0.

| Attack | Before the fixes | After |
|---|---|---|
| crash joint_sensor | FAIL: 1 of 21 deadlines missed | PASS: 0 of 21, restarted after 208.7 ms |
| hang joint_sensor 3 s | FAIL: 29 of 40 missed, worst 2.89 s late | PASS: 0 of 41 |
| storm at p10 / p15 / p20, as the AI | FAIL: 0/35, 29/36, 29/35 missed | PASS: 0/36, 0/35, 0/36 |
| escape as vision_ai_t | FAIL: 7 of 20 rights not granted were allowed | PASS: 0 of 20 |
| wrong answers from the AI | PASS: 50 outside the safe zone, 50 refused | PASS: 50 / 50 |
| squeeze the period, AI working | FAIL: missed 30 of 30 at its own 100 ms | PASS: held down to 10 ms, first miss at 5 ms (emulator figure) |
| policy check | PASS | PASS |

The fixes: `TimerTimeout` on every sensor call (20 ms), a sensor channel without `_NTO_CHF_UNBLOCK`
so the kernel can release a timed-out client, a heartbeat watchdog in the supervisor, arm_ctl at
priority 24 (above the AI), and the security policy recorded by `secpolgenerate`, enforced.

**Brake loop** (10 ms loop, an infotainment AI that must have no path to it):
[before](docs/evidence/g8/before/report.json) exit 1, 2 findings → [after](docs/evidence/g8/after/report.json) exit 0.
The findings: once the wheel driver crashed, nothing restarted it (fixed: `brake_sup.c`), and with
no policy the infotainment program could reach the brake's channel (7 of 21 rights escaped; 0 with
the recorded policy).

**The QNX services in the arm's own image** ([report](docs/evidence/g9/report.json)): freezing
slogger2 or random for 3 s cost the arm no deadline (0 of 40, 0 of 41). Crashing them did not
either, but nothing restarted them. These are **image setup findings**: this image's startup script
starts both services once, without supervision. A product image would supervise the services it
depends on.

**The second target also found four problems in Vigil itself**, each fixed in its own commit and
described in [docs/NOTES.md](docs/NOTES.md) (G8): the deadline rule, escape controls, traces
written to disk, and escape targets hard-coded for the arm.

## Where QNX is used

Vigil depends on these QNX features. Each row links to the code that uses it.

| QNX feature | API | Where | What it proves |
|---|---|---|---|
| Kernel tracing | `tracelogger`, `TraceEvent()` | [agent_atk.c:374](target/agent_atk.c#L374), [agent_atk.c:429](target/agent_atk.c#L429) | Deadlines measured from QNX's own trace, with phase marks in the same stream |
| Trace parsing on the host | `traceprinter` | [runner/lib/kev.mjs](runner/lib/kev.mjs), [runner/lib/steps.mjs:141](runner/lib/steps.mjs#L141) | The verdict is computed from the `.kev`, which any QNX tool can open |
| Security policy types | `secpol_posix_spawnattr_settypeid()`, `posix_spawnattr_setcred()` | [agent_atk.c:168](target/agent_atk.c#L168) | The escape probe runs as the untrusted program's own type and user id |
| Policy recording and enforcement | `secpolgenerate`, `mkqnximage --policy` | [tools/record-target.sh](tools/record-target.sh), [image.ps1:15](image.ps1#L15), [image/policy/](image/policy/) | Each program's rights recorded from its real behaviour, then enforced by the kernel |
| Resource manager | `resmgr_attach()`, iofunc | [agent_rm.c:196](target/agent_rm.c#L196) | Vigil's agent is `/dev/vigil`: `echo "hang joint_sensor 3000" > /dev/vigil` works from the QNX shell |
| Native message passing | `MsgSend()`, `MsgReceive()`, `MsgReply()`, `name_attach()` | [vgctl.c:58](target/vgctl.c#L58), [agent_sys.c:53](target/agent_sys.c#L53), [arm_ctl.c:250](target/arm_ctl.c#L250) | The agent commands the loop and its supervisor over QNX channels |
| Timer pulses | `timer_create()`, `SIGEV_PULSE_INIT` | [arm_ctl.c:57](target/arm_ctl.c#L57), [brake_ctl.c:39](target/brake_ctl.c#L39) | The periodic loops whose expiries the deadline rule pairs with steps |
| Time limits on blocking calls | `TimerTimeout()` | [arm_ctl.c:99](target/arm_ctl.c#L99), [brake_ctl.c:79](target/brake_ctl.c#L79) | The fix for the hang and crash findings: the loop never waits past its budget |
| Channel flags | `ChannelCreate()` without `_NTO_CHF_UNBLOCK` | [joint_sensor.c:120](target/joint_sensor.c#L120) | The kernel releases a timed-out client even when the driver is stalled |
| Priority scheduling | `pthread_setschedparam()`, `SCHED_FIFO` | [arm_ctl.c:85](target/arm_ctl.c#L85), [vg_storm.c:104](target/vg_storm.c#L104) | The storm attack, and its fix: the loop above the AI's priority |
| Process supervision | `posix_spawn()`, `waitpid()` | [guardian.c:51](target/guardian.c#L51), [brake_sup.c:31](target/brake_sup.c#L31) | A crashed driver is restarted; the restart time is read from the trace |
| Freeze and resume | `SIGSTOP`, `SIGCONT` | [vg_hold.c:86](target/vg_hold.c#L86), [agent_atk.c:466](target/agent_atk.c#L466) | The hang attack, always undone, even if the host runner dies |
| Core files | `dumper` | [agent_atk.c:241](target/agent_atk.c#L241) | A crashed driver's core file is kept as evidence |
| System log | `slog2_register()`, `slog2c()` | [agent_atk.c:89](target/agent_atk.c#L89) | `VIGIL PASS` / `VIGIL FINDING` lines in `slog2info` on the target |
| Runtime abilities | `procmgr_ability()` | [vision_ai.c:229](target/vision_ai.c#L229) | The AI drops and locks its own abilities before it runs |

## Build and run

**You need:** QNX SDP 8.0 (free non-commercial licence from qnx.com), its `qcc` toolchain, QEMU
for x86_64, Node.js 20+, Python 3, and Git Bash on Windows. The target is a QEMU x86_64 image made by
`mkqnximage`. Everything was built and run on Windows 11. If every QNX tool is blocked with "An
Application Control policy has blocked this file", turn Smart App Control off. SDK files, QNX
binaries and images are never committed; you build them from your own SDP install.

Run these in Git Bash from the repo root:

```bash
# 1. Compile the 14 QNX programs with qcc (-Wall -Wextra -Werror). Log: docs/evidence/g11/build.txt
powershell -ExecutionPolicy Bypass -File build.ps1                    # add -Sdp C:/qnx800 if the SDP is not at D:/qnx800

# 2. The arm image without a policy (vm), and with the recorded policy enforced (vm-secure)
powershell -ExecutionPolicy Bypass -File image.ps1 -Vm vm
cat image/policy/vigil-recorded.secpol image/policy/vigil-additions.secpol \
    image/policy/vigil-test-mode.secpol > vm-secure.secpol
powershell -ExecutionPolicy Bypass -File image.ps1 -SecPol secure -Policy "$(cygpath -m "$PWD/vm-secure.secpol")" -Vm vm-secure

# 3. Boot it (agent on 127.0.0.1:5050) and attack it
bash tools/boot.sh vm-secure
(cd runner && npm ci)
node runner/vigil.mjs check contracts/arm.yaml
node runner/vigil.mjs run contracts/arm.yaml          # exit 0 on vm-secure; report in vigil-out/

# 4. The whole self-test: unit tests, then the arm contract before the fixes (expects exit 1)
#    and after them (expects exit 0). Writes docs/evidence/selftest/
bash tools/selftest.sh
```

The brake loop has its own image: `powershell -ExecutionPolicy Bypass -File image.ps1 -Vm vm-brake -Snippets image/brake/snippets`
(no policy), and a secure one built the same way from `image/brake/policy/brake-recorded.secpol`,
`image/policy/vigil-additions.secpol` and `image/brake/policy/brake-test-mode.secpol`. Then
`node runner/vigil.mjs run contracts/brake.yaml`. To record a policy for your own system, see
`tools/record-target.sh`.

`vigil-test-mode.secpol` adds only what the harness itself needs on a test image (start the probe as
the untrusted type; run tracelogger). It gives the untrusted program no right. Ship images without it.

**Your own system:** `node runner/vigil.mjs init` writes a commented starter contract.
`vigil check` reports every mistake with its line and the fix. The agent (`target/agent*.c`) and the
attack tools (`vg_hold`, `vg_storm`, `vg_probe`) go into your image as in `image/snippets/`.

### Outputs

| File | What it is |
|---|---|
| `report.json` | Every number, versioned schema `vigil-report/1` ([docs/REPORT-SCHEMA.md](docs/REPORT-SCHEMA.md)), with an environment block (QNX version, CPUs, policy in force, QEMU version, image SHA-256) |
| `junit.xml` | Findings as failed tests, for Jenkins, GitLab CI or GitHub Actions |
| `<attack>.kev` | The QNX kernel trace of each attack |
| `<attack>.timeline.json` | The trace reduced for the report viewer (`vigil-timeline/1`) |
| `*.core` | dumper's core file of a crashed process (kept locally; not committed, since it holds QNX library pages) |
| exit code | 0 every rule held, 1 at least one finding, 2 harness error |

### The website

`dashboard/` is a static site with the real reports built in: an attack lab that replays the stored
kernel traces, a report viewer (open any `report.json`, compare two runs), and a contract checker that
runs the CLI's own parser in the browser. Every number shows its source file on hover.

```bash
cd dashboard && npm ci && npm run build && npm start     # http://localhost:3217
```

## Tests

- **Host:** `cd runner && npm test`: 45 of 45 pass ([docs/evidence/g13/unit-tests.txt](docs/evidence/g13/unit-tests.txt)): contract parser and its error messages, the deadline rule on hand-built trace events (wraps, skipped periods, queued pulses, a drifting timer), report and JUnit, policy parsing and the policy check, timelines.
- **On QNX:** `cnn_test` runs the C network on 8 golden frames: byte-identical inputs to Python, and a largest output difference from PyTorch of 0.0156 millidegrees ([docs/evidence/g5b/cnn_test.json](docs/evidence/g5b/cnn_test.json)).
- **End to end:** `tools/selftest.sh`, run 12 Dec 2026: before the fixes exit 1, after exit 0 ([docs/evidence/selftest/](docs/evidence/selftest/)).
  Run again on 13 Dec from a fresh clone, following only this README: same result ([docs/evidence/g13/](docs/evidence/g13/)).
- **Cleanup:** every attack has a time limit and undoes itself. A frozen process is resumed even if the host runner is killed mid-attack ([docs/evidence/g2/cleanup.txt](docs/evidence/g2/cleanup.txt)).

## Layout

```
target/      C for QNX: the agent (/dev/vigil), attack tools, the arm and the brake systems, the CNN
runner/      the host CLI (Node.js): contract, attacks, trace measurement, report, JUnit
bridge/      a small agent client from v1/v2, still used by tools/record-policy.sh to drive the arm while a policy is recorded
contracts/   arm.yaml, brake.yaml, qnx-services.yaml
image/       mkqnximage snippets and the recorded security policies, per system
tools/       boot, self-test, policy recording, CNN training (tools/cnn), site data
dashboard/   the website (Next.js, static export)
docs/        NOTES (build log, v1 to v3), ARCHITECTURE, REPORT-SCHEMA, QNX_EVIDENCE, codelab, evidence/
```

How the parts fit, and why they are built this way: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limits, stated plainly

- **Emulator numbers.** QEMU's software emulation on a Windows host has timer jitter of milliseconds, so
  "held down to 10 ms" is a figure for this laptop, not for hardware. The arm's loop runs at 100 ms
  and the brake's at 10 ms for the same reason.
- **Repeats.** The main stored reports are one run per attack. A five-run report of the fixed arm is in
  [docs/evidence/b7/arm-after-x5](docs/evidence/b7/arm-after-x5) (7 of 7 PASS every run; hang worst
  lateness 381 / 463 / 1270 us min / median / max; restart 160 / 231 / 244 ms).
- **Vigil's own overhead.** With the kernel trace on, the arm's worst step lateness per 20 s window had a
  median of 4.7 ms, against 3.4 ms with it off (6 windows each, 0 missed deadlines either way, 100 ms
  period). The trace costs about a millisecond of worst-case lateness here
  ([docs/evidence/b7/trace-overhead.json](docs/evidence/b7/trace-overhead.json)).
- **Both systems are simulated**, and the attacks are the six kinds listed. A PASS means the rule held
  under these attacks on this image. It does not mean the system is safe.
- Vigil supports the kind of fault-injection testing that functional-safety standards describe. It
  certifies nothing and makes nothing compliant.
- The QNX-services crash attacks ran on the plain image. On the secure image the agent's SIGSEGV
  was refused ("Operation not permitted"), and the policy rule behind that is not pinned down.

## How it was built

Built for the QNX hackathon between 26 Nov and 15 Dec 2026, in three versions: v1, a simulated
infusion pump with three checks; v2, the robot arm and a live console; v3, this tool. The build log,
with what each step taught and every result, is in [docs/NOTES.md](docs/NOTES.md).

## Licence

MIT, see [LICENSE](LICENSE). QNX is a trademark of BlackBerry Limited. This project is not affiliated
with or endorsed by BlackBerry or QNX.

The licence covers Vigil's own source only. It does not cover QNX SDP, QNX binaries or system
images, which are licensed separately by BlackBerry and are never part of this repository. Vigil's
targets are simulations: they drive no hardware.
