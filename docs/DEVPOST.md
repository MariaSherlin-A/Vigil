# Devpost draft: Vigil

Draft for Maria to paste into the Devpost form. Category: **Developer Tooling & Host Tools**.
Repo and video are public (13 Dec).

---

**Tagline:** Find where your robot breaks, before it does. Fault-injection testing for QNX 8.0, judged from QNX's own kernel traces.

## Inspiration

Robots, cars and medical devices now run a neural network next to the loop that must never be late.
The usual question, "does it work?", is the wrong one. The useful question is: when the parts around
that loop go wrong (a driver freezes, a driver crashes, the AI floods the CPU or reaches for rights it
was never given), does the loop still keep its deadline? Teams answer this by hand, once, and rarely
with evidence a QNX engineer would accept. I wanted a tool that asks it the same way every time and
answers in QNX's own formats.

## What it does

You write down what your system must never do, in a short contract (`vigil.yaml`): the loop and its
deadline, the program you do not trust, and the attacks to run. `vigil run` attacks the running QNX
system, one attack at a time:

- **crash**: segfault a driver, then time its restart from the trace
- **hang**: freeze a driver with SIGSTOP, so it is alive but silent and nothing notices
- **storm**: CPU threads at a sweep of priorities, started as the untrusted program's own security type
- **escape**: a probe launched *as* the untrusted type tries every right its policy does not grant
- **wrong**: make the real neural network answer outside the safe zone, and check the safety code refuses
- **squeeze**: shorten the period with the AI working until a deadline is missed
- **policy check**: read the recorded policy for rights wider than each program needs

Each attack is judged from the **QNX kernel trace**, without changing the program under test. A
deadline is met when the step that a timer expiry starts finishes within one period of that expiry.
Out come `report.json` (versioned schema), `junit.xml` for CI, the `.kev` trace of every attack,
dumper core files, `VIGIL PASS` / `VIGIL FINDING` lines in slog2, and an exit code (0 held, 1
finding, 2 harness error). A static website replays the stored traces, opens any report and checks
contracts in the browser with the CLI's own parser.

## What it found

All targets are **SIMULATION**: no hardware, synthetic camera frames, QEMU on one laptop. The CNN is
real (11,825 parameters, 46.2 KB, mean error 0.615 deg on 2,000 held-out frames).

- **Robot arm, 100 ms loop: 5 findings, then 0.** Before the fixes, a frozen sensor driver cost 29 of
  40 deadlines (worst 2.89 s late), and the AI's type could use 7 of 20 rights it was never granted.
  After the fixes (a `TimerTimeout` on every sensor call, a heartbeat watchdog, the loop above the AI's
  priority, the policy recorded by `secpolgenerate` and enforced), the same contract passes: 0 of 41,
  0 of 20, exit 0.
- **Vehicle brake loop, 10 ms: 2 findings, then 0.** A crashed wheel driver was never restarted, and
  without a policy the infotainment AI could reach the brake's channel.
- **The QNX services in the arm's own image:** freezing or crashing slogger2 and random cost the arm
  no deadline, but nothing restarted them after a crash. That is an image setup finding (the image's
  startup script starts them once, without supervision), not a QNX defect.
- **Vigil found bugs in itself, too.** The second target exposed four, each fixed in its own commit.
  The most important: a deadline rule built on a fixed grid gave 9 or 181 misses for the same trace on
  an emulated timer that drifts. It was replaced by the per-expiry rule above.

## How I built it

- **Target (C, QNX 8.0, `qcc -Wall -Wextra -Werror`):** the agent is a **resource manager**
  (`/dev/vigil`, `target/agent_rm.c`), so `echo "hang joint_sensor 3000" > /dev/vigil` works from the
  QNX shell. It commands the loop and its supervisor with **native message passing**
  (`target/agent_sys.c`). Attack tools: `vg_hold.c` (SIGSTOP/SIGCONT), `vg_storm.c` (SCHED_FIFO),
  `vg_probe.c`, started with `secpol_posix_spawnattr_settypeid()` (`target/agent_atk.c:168`).
  Traces: `tracelogger` plus `TraceEvent()` phase marks (`target/agent_atk.c:374`, `:429`).
- **Host (Node.js):** the contract parser with line-numbered errors, attack sessions with guaranteed
  cleanup, the trace reader built on QNX's `traceprinter` (`runner/lib/kev.mjs`, `steps.mjs`), and
  report, JUnit and timeline writers. 45 unit tests.
- **Systems under test:** the arm (`arm_ctl.c`, `joint_sensor.c`, `guardian.c`, `vision_ai.c` with a
  CNN in plain C) and the brake loop (`brake_ctl.c`, `wheel_sensor.c`, `brake_sup.c`, `ivi.c`), with
  images built by `mkqnximage` and policies recorded by `secpolgenerate` (`image/`).
- **Proof:** the README's "Where QNX is used" table links every QNX feature to its file and line. Every
  report, trace and timeline is in `docs/evidence/`, and `docs/QNX_EVIDENCE.md` maps each number to its file.

## Challenges

- **Measuring without touching the program.** The first plan had the loop call a Vigil function. A
  QNX engineer would ask why their code should change. A test showed the kernel trace alone matched
  the loop's own counters at 149 of 149 checkpoints.
- **An emulator's timer.** QEMU's timer drifts and jitters by milliseconds, which broke the first
  deadline rule. I replaced it, and I report squeeze results as emulator figures, never as hardware ones.
- **Testing with the attacker's real rights.** A probe running as root proves nothing. Launching it
  as the untrusted type needed one test-mode policy rule, kept in its own file and out of shipped images.
- **The recorded policy itself had a gap,** found by Vigil: under it, dumper could not write a core
  file, so crashes left no evidence. The fix is in `image/policy/vigil-additions.secpol`, with the finding.

## Accomplishments I am proud of

The same tool found real problems in two different systems, and the fixes it led to can be checked:
before exit 1, after exit 0, with the kernel traces to show why. It found its own bugs and they were
fixed. Every number on the website and in the docs shows the file it came from.

## What I learned

QNX already records the truth about timing in its kernel trace, and already offers the rights model
to run an attacker with exactly an untrusted program's permissions. A test tool should use those
instead of asking the system to report on itself.

## What's next

Repeated runs as the default (they exist as `--runs n` today), runs on real hardware, and more attack
kinds (message floods, memory pressure).

## Limits

Simulated systems, emulator timings, one run per attack in most stored reports (one five-run report).
The kernel trace adds about a millisecond of worst-case lateness in the emulator. A PASS means the rule
held under these attacks on this image, not that a system is safe. Vigil supports the kind of fault
injection testing that functional-safety standards describe. It certifies nothing.

## Built with

QNX SDP 8.0, qcc, mkqnximage, tracelogger, traceprinter, secpolgenerate, dumper, slog2, QEMU, C,
Node.js, PyTorch (training only), Next.js.

**Links:** code https://github.com/MariaSherlin-A/Vigil · video https://youtu.be/JE3wzWy2tWc · codelab: `docs/codelab/README.md` in the repo
