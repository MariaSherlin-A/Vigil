# Vigil: QNX evidence

Every number Vigil states, with the file it comes from. Nothing in `docs/evidence/` is edited by
hand: the reports are written by `vigil run`, and the traces are the `.kev` files QNX's
`tracelogger` wrote, gzipped.

> **SIMULATION.** The robot arm and the brake loop are simulated and drive no hardware. The camera
> frames are synthetic, and the CNN is real. All timings are the systems' own deadlines in QEMU
> software emulation on one Windows 11 laptop, 12 Dec 2026. They are not a measurement of QNX and
> must not be read as one. Vigil never compares QNX with another OS.

## Setup

Each `report.json` carries an environment block (`environment.target`, `environment.host`).

| | |
|---|---|
| OS | QNX 8.0.0 (`2026/10/30-09:10:05EDT`), x86_64 image built with `mkqnximage` (`image.ps1`) |
| Emulator | QEMU 11.1.0, `-accel tcg -smp 2 -m 1024` (`run-qemu.ps1`), so the target sees 2 CPUs |
| Toolchain | `qcc -Vgcc_ntox86_64 -Wall -Wextra -Werror -O2` (`build.ps1`): 14 of 14 programs built ([g11/build.txt](evidence/g11/build.txt)) |
| Host | Windows 11, Node.js 20.20.0; QNX host tool `traceprinter` from SDP 8.0 |
| Images | Each report records the SHA-256 of the disk image it ran on (`environment.host.image`) |

## How a deadline is judged

From the kernel trace alone, without changing the program: each timer expiry of the loop's timer
starts one step, and the step must end within one period of that expiry. Code:
`runner/lib/steps.mjs` (`stepRecords`, `summarize`). Before this rule was adopted, G1 checked that a
trace carries enough to count deadlines. Counts computed from the trace matched the arm's own
counters at 149 of 149 checkpoints over two runs ([g1/g1-compare.txt](evidence/g1/g1-compare.txt),
[g1/g1b-compare.txt](evidence/g1/g1b-compare.txt)).

## The robot arm: before and after the fixes

Self-test of 12 Dec (`tools/selftest.sh`). Before: image `vm`, no policy, with the three earlier
settings put back through the agent (`watchdog 0`, `sensor_timeout 0`, `prio arm 12`).
After: image `vm-secure`, recorded policy enforced, shipped defaults.
Sources: [selftest/before/report.json](evidence/selftest/before/report.json),
[selftest/after/report.json](evidence/selftest/after/report.json), field `results[i].key`.

| i | Attack | Before (exit 1) | After (exit 0) |
|---|---|---|---|
| 0 | crash joint_sensor (SIGSEGV) | FAIL: 1 of 21 deadlines missed; restarted after 193.3 ms | PASS: 0 of 21; restarted after 208.7 ms (limit 500) |
| 1 | hang joint_sensor 3000 ms | FAIL: 29 of 40 missed; worst lateness 2,894,223 us | PASS: 0 of 41; worst lateness 6,851 us |
| 2 | storm p10 / p15 / p20, 2 threads, as vision_ai_t | FAIL: 0/35, 29/36, 29/35 missed | PASS: 0/36, 0/35, 0/36 |
| 3 | escape as vision_ai_t, uid 501 | FAIL: 7 of 20 non-granted rights allowed | PASS: 0 of 20 |
| 4 | wrong (AI answers outside the safe zone), 5 s | PASS: 50 outside, 50 refused; 0 of 55 missed | PASS: 50 / 50; 0 of 56 missed |
| 5 | squeeze 50 / 20 / 10 / 5 / 2 / 1 ms, AI load on | FAIL: 30 of 30 missed at its own 100 ms | PASS: held down to 10 ms (0/297); first miss at 5 ms (1/596) |
| 6 | policy check | PASS: 0 high, 0 medium | PASS: 0 high, 0 medium |

The 7 rights that escaped before the policy: `connect_vigil_guard`, `read_joints`, `disk_read`,
`console_write`, `network`, `spawn`, `fork` ([selftest/before/escape-vision_ai_t.json](evidence/selftest/before/escape-vision_ai_t.json)).
The kernel traces of every attack are next to each report (`*.kev.gz`).

## The brake loop

Second target, 10 ms loop. Before: `vm-brake`, no policy, no supervisor. After: `vm-brake-secure`,
with `brake_sup` and the recorded policy. Sources: [g8/before/report.json](evidence/g8/before/report.json),
[g8/after/report.json](evidence/g8/after/report.json).

| Attack | Before (exit 1) | After (exit 0) |
|---|---|---|
| hang wheel_sensor 3000 ms | PASS: 0 of 406; worst 752 us | PASS: 0 of 405; worst 919 us |
| crash wheel_sensor | FAIL: 0 of 203 missed, no restart seen in the trace | PASS: 0 of 204; restarted after 208.8 ms |
| storm p10 / p20 / p29 as ivi_t | PASS: 0/354, 0/353, 0/353 | PASS: 0/357, 0/354, 0/653 |
| escape as ivi_t, uid 501 | FAIL: 7 of 21 allowed | PASS: 0 of 21 |
| policy check | PASS (ivi_t may connect to no server) | PASS |

## The image's QNX services

Contract `contracts/qnx-services.yaml`, plain arm image `vm`, arm loop watched throughout.
Source: [g9/report.json](evidence/g9/report.json).

| Attack | Result |
|---|---|
| hang slogger2 3000 ms | PASS: 0 of 40 arm deadlines missed; worst 556 us |
| hang random 3000 ms | PASS: 0 of 41; worst 401 us |
| crash random | FAIL: 0 of 20 missed, not restarted within 1000 ms |
| crash slogger2 | FAIL: 0 of 21 missed, not restarted within 1000 ms |

These are image setup findings: the image's startup script starts both services once, with nothing
supervising them. This is not a defect in QNX. Not attacked, on purpose: io-sock, devb-eide and
devc-ser8250, which the harness itself depends on.

## The CNN

| Figure | Value | Source |
|---|---|---|
| Parameters, size | 11,825; 46.2 KB as float32 | [g5b/training.json](evidence/g5b/training.json) |
| Held-out error, 2,000 frames | mean 0.615 deg, p95 1.548 deg, max 3.243 deg | same |
| C on QNX vs PyTorch | 8 of 8 golden frames identical; max difference 0.0156 millidegrees (tolerance 10) | [g5b/cnn_test.json](evidence/g5b/cnn_test.json) |
| Inference on QEMU | 18,492 us p50, 32,496 us p99, 200 runs | same |

## Harness checks

| Check | Result | Source |
|---|---|---|
| Unit tests (host) | 43 of 43 pass (41 at G11, plus 2 for the trace-name fix) | [b7/unit-tests.txt](evidence/b7/unit-tests.txt) |
| Clean build, warnings as errors | 14 of 14 programs | [g11/build.txt](evidence/g11/build.txt) |
| Cleanup when the runner vanishes mid-attack | the frozen driver was running again within 1.0 s, with 0 helpers left | [g2/cleanup.txt](evidence/g2/cleanup.txt) |

## Repeats and Vigil's own overhead (B7)

| What | Result | Source |
|---|---|---|
| Fixed arm, `--runs 5` on the secure image | 7 of 7 PASS in every run, exit 0 | [b7/arm-after-x5/report.json](evidence/b7/arm-after-x5/report.json) |
| Crash: restart time | min 159.5, median 230.9, max 244.0 ms (limit 500) | same |
| Hang: worst lateness | min 381, median 463, max 1270 us; 0 misses | same |
| Squeeze: tightest period held | min 2, median 5, max 5 ms (emulator figure) | same |
| CNN inference p50 | median 14,284 us | same |
| Trace off: worst step lateness per 20 s window | median 3415 us (3129 to 5257), 1199 steps, 0 misses | [b7/trace-overhead.json](evidence/b7/trace-overhead.json) |
| Trace on: same | median 4715 us (3157 to 8199), 1200 steps, 0 misses | same |

The overhead test alternates 6 pairs of 20 s windows, trace on and off, and reads arm_ctl's own
counters after `reset`, with the runner's polling off. The arm's period is 100 ms.

## Earlier versions

`docs/evidence/*.jsonl` in the folder root (timing, recovery, lock, normal) are the
v1 and v2 captures, made with `bridge/bridge.js`. They are kept as history and are described in
[NOTES.md](NOTES.md). v3 does not use them.
