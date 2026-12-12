# Vigil demo film (v3): script

Target 2:45 (rules: under 3:00) · 1920x1080 · 60 fps · narrator: Edge neural voice "Andrew" ·
original score made in code · two versions: with word-lit subtitles, and clean.

**Rules for the film.** Every number the narrator says is on screen at that moment, from a real
recording, and is in `docs/QNX_EVIDENCE.md` or in the film's own evidence folder
(`docs/evidence/film/`). The SIMULATION label is said out loud in scene 3 and shown in every
recording. No logos (QNX's or anyone's), no copyrighted music, no footage presented as Vigil's system.
Palette and fonts are the website's (paper #EEECE7, ink #1F1F1D, accent #FF5B1F, pass #2F7A55,
fail #B93C1B; Inter Tight, JetBrains Mono).

**The guide.** A small one-arm robot is Vigil itself ("vigil": keeping watch), the same shape as
the arm the demo protects. It sleeps folded on its base for the first two seconds, wakes with a chime,
stretches up, and moves beside each highlight as the voice reaches it, pointing with its gripper:
worried (a blip) at each finding, glad (a chime) at each fix and at exit 0. At the close it waves
and keeps watch. It is an original drawing (src/v3/Arm.tsx; the earlier round bot in src/v3/Bot.tsx
renders with --props '{"guide":"bot"}'); its keys are in scene time, the same clock as the
callouts. Sound: a quiet pad made in code (scripts/sfx-v3.mjs), minor until the
fixes and major after, dipping under the voice.

**What is real footage.** Scenes 3, 5 and 6 replay recordings made on QNX 8.0 in QEMU, at their true
pace (idle waits cut, and the cut is shown). Scene 3 and 5 are `vigil run` in a terminal, recorded
byte by byte with the time each byte arrived. Scene 6 is the QNX serial console, recorded the same
way. Scene 4 is the website's attack lab, recorded frame by frame. Scenes 1, 2, 7 and 8 are drawn.

| # | Scene | What you see | ~s |
|---|---|---|---|
| 1 | The problem | Drawn: a robot arm's loop as a ring of 100 ms ticks; beside it, a neural network. Around the loop, four parts light up one by one: a driver freezes, a driver crashes, the CPU floods, a hand reaches for a locked door. | 22 |
| 2 | Vigil | The contract file, typed: `deadline`, `untrusted`, `attacks`. Then the loop: contract → attacks → kernel trace → verdict. "The program under test is not changed." | 18 |
| 3 | Before | Real terminal: `vigil run contracts/arm.yaml` on the image without the fixes. One line per attack turns FAIL; summary; `exit 1`. Callouts on the hang line and the escape line. SIMULATION label. | 30 |
| 4 | The trace | Real recording of the attack lab: the hang attack's kernel trace replays; the frozen driver's lane turns red, the steps climb past the deadline line. Callout on the worst step. | 14 |
| 5 | After | The four fixes as four short cards, each with its QNX API. Then the real terminal: the same contract on the fixed, policy-enforced image, every line PASS, `exit 0`, `junit.xml`. | 26 |
| 6 | Built on QNX | Real QNX console on the fixed image: `pidin` shows the driver's process ID; `echo "hang joint_sensor 6000" > /dev/vigil` freezes it; the guardian kills it after ~55 ms ("hung 56317 us: killed") and it is restarted, so `pidin` shows a new process ID while arm_ctl keeps its own; `slog2info -b vigil` shows Vigil's lines. Labels: resource manager, message passing, signals, process manager, slog2 + kernel trace. | 24 |
| 7 | A tool | Drawn cards from the stored reports: the brake loop 2 → 0 findings; the QNX services, an image setup finding; "4 bugs found in Vigil itself, fixed". | 20 |
| 8 | Close | "Find where your robot breaks, before it does." The repo name, and one line of limits: simulated systems, emulator timings, real kernel traces. | 10 |

## Narration (draft; numbers in [brackets] are filled in from the recordings)

**1 · The problem.** A robot arm runs a safety loop ten times a second, and right beside it, a neural
network now decides where the arm should go. The loop must never be late. So what happens when a part
around it goes wrong? A driver freezes. A driver crashes. The AI floods the processor, or reaches for
rights it was never given.

**2 · Vigil.** Vigil finds out before the field does. You write down what your QNX system must never
do. Vigil attacks the running system until that breaks, and judges every attack from QNX's own kernel
trace, without changing the program under test.

**3 · Before.** This is a real run on QNX 8.0, in an emulator. The arm is simulated; its neural network
is real. Freeze the sensor driver for three seconds: [29] of [40] deadlines missed. The AI's security
type reaches [7] rights it was never given. [5] findings, and exit code one.

**4 · The trace.** Every verdict comes with the kernel trace. The driver stops, the loop waits on it,
and step after step lands late: the worst, almost [three] seconds.

**5 · After.** The findings led to four fixes: a time limit on every sensor call, a watchdog that
restarts a frozen driver, the loop above the AI's priority, and a security policy recorded by QNX
itself, then enforced. Same contract, run again: no findings. Exit code zero, ready for CI.

**6 · Built on QNX.** Vigil is made of QNX's own parts. Its agent is a resource manager, so an attack
works straight from the QNX shell. It talks to the system with native message passing, starts its probe
with the untrusted program's own security type, and writes every verdict to the system log.

**7 · A tool.** And it works on more than one system. A ten-millisecond brake loop: two findings, then
none. QNX's own services in this image: nothing restarts them after a crash, an image setup finding.
The second system even found four bugs in Vigil itself, all fixed.

**8 · Close.** Simulated systems, real kernel traces, every number traced to its file. Vigil: find where
your robot breaks, before it does.

About 350 words: 2:20 of voice, 2:45 with the pauses.

## Sources

| Said | Source |
|---|---|
| 100 ms loop ("ten times a second") | contracts/arm.yaml `deadline.period_ms` |
| [29] of [40], [7] rights, [5] findings, exit 1 | docs/evidence/film/before/report.json (the recorded run) |
| worst almost [3] s | same report, hang result, `worst lateness` |
| no findings, exit 0 | docs/evidence/film/after/report.json |
| four fixes | README "What it found"; NOTES G4, G6 |
| brake 2 → 0 | docs/evidence/g8/before, after report.json |
| services not restarted | docs/evidence/g9/report.json |
| four bugs in Vigil | NOTES G8 |

## Stills for review (before any voice or render)

1. Scene 1: the drawn loop with the four parts lit.
2. Scene 3: the terminal at the end of the before run, with its callouts.
3. Scene 4: the attack lab at the worst step, with its callout.
4. Scene 5: the four fix cards over the after run's `exit 0`.
5. Scene 6: the QNX console, `pidin` before and after (new process ID), and its labels.
6. Scene 8: the close.
