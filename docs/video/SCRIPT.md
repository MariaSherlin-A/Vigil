# Vigil demo film: script

2:47 · 1920x1080 · 60 fps · narrator: Edge neural voice "Andrew" · original score made in code.
Two versions: with word-lit subtitles, and clean.

Every number the narrator says is in `docs/QNX_EVIDENCE.md` or is on screen from a real recording.
No QNX logo, no other company's logo, no copyrighted music. The SIMULATION label is said out loud in
scene 3 and shown in every dashboard shot and at the close.

| # | Time | Scene | What you see |
|---|---|---|---|
| 1 | 0:00 | The problem | Drawn: a pump at night, its dose clock ticking every 100 ms, one tick late. |
| 2 | 0:16 | The risks | Drawn: three cards (Starved, Crashed, Tampered) built from the real program names. |
| 3 | 0:35 | Vigil | The name, the three claims, and the SIMULATION stamp. |
| 4 | 0:51 | The system | The real QNX serial console, replayed from a recorded session, with the five programs named. |
| 5 | 1:07 | Timing | Live tab, recorded from the target: load above the pump, misses climb; pump raised, misses stop. |
| 6 | 1:26 | Evidence | Evidence tab replaying the captures; Run 0's 3 misses shown on purpose. |
| 7 | 1:39 | Recovery | Live tab: the sensor driver is killed twice and comes back; 0 missed doses. |
| 8 | 1:56 | Lock | Policy tab, the two lock tables, then the live runtime lock test. |
| 9 | 2:20 | Codelab | The heart of `deadline.c` and its three runs: 0, then 15, then 0 misses. |
| 10 | 2:33 | Close | Timing, Recovery, Lock checked; "Vigil: proof, not promises"; the limits in one line. |

## Narration

**1 · The problem.** An infusion pump has one job: the right dose, at the right moment, every time. Its
software runs to a deadline, ten times a second. Miss one, and the dose is late. In a system like this,
late means wrong.

**2 · The risks.** Three things can break that promise. A busy task can push the pump aside. A driver can
crash. And a program that should only sync records could reach in and change the pump. Before a system
like this ships, someone has to prove it holds.

**3 · Vigil.** Vigil is that proof. It runs a simulated pump on QNX, the real-time operating system, tests
it while it runs, and keeps every result as evidence. It drives no hardware, and it doses no one.

**4 · The system.** Five small programs boot on QNX 8.0, in an emulator: the dosing loop, a sensor driver,
a guardian that watches it, a background sync task, and an agent that streams everything to the dashboard.

**5 · Timing.** First, timing. We start a heavy load and rank it above the pump. Deadlines start slipping:
nearly two in every three are missed. Now we raise the pump above the load. QNX's fixed-priority scheduler
does exactly what it's told, and the misses drop to zero.

**6 · Evidence.** Every run is captured. Across four recorded runs, the misses fell from about a hundred
and ninety to zero in three of them. Run zero still missed three, and Vigil shows that too.

**7 · Recovery.** Second, recovery. We kill the sensor driver. Its guardian, waiting in waitpid, wakes the
moment it dies and starts it again, back in a few tens of milliseconds, before the next dose is due. The
pump misses nothing.

**8 · Lock.** Third, the lock. QNX's secpolgenerate watched the system run normally and recorded every
permission each program used. With that policy enforced, the sync task tries to signal the pump,
reschedule it, and raise its own priority. All three are denied. A runtime lock, tested live, adds a
second layer.

**9 · Codelab.** Vigil also ships a codelab. In forty-five minutes, you build the same periodic task, watch
a busy neighbour cause fifteen missed deadlines, and fix it with one number.

**10 · Close.** Timing. Recovery. Lock. Checked on the running system, with every number traced to a
capture. Vigil: proof, not promises.

## Where each number comes from

| Said or shown | Source |
|---|---|
| a dose every 100 ms, "ten times a second" | `dose_ctl` period, `docs/QNX_EVIDENCE.md` setup |
| "nearly two in every three are missed" | live recording: 99 misses in about 160 starved cycles; captures: 187–190 of about 300 |
| "misses drop to zero" | live recording: 0 / 139 after the pump was raised; captures runs 1–3 |
| "about a hundred and ninety to zero in three of them", "Run zero still missed three" | `timing-run0..3.jsonl` (188/187/187/190 → 3/0/0/0) |
| "a few tens of milliseconds" | live recording: 20.3 ms and 36.6 ms (shown in the Live tile); captures: 11.4–17.2 ms |
| "the pump misses nothing" | live recording: 0 / 289 misses through both crashes; captures: 0 |
| "all three are denied" | `lock-secure.jsonl`, enforced policy, before any lockdown |
| runtime lock "allowed, then denied" | live lock test on the base image (`docs/video/logs/lock.json` recording) |
| codelab 0, 15, 0 misses | `docs/codelab/README.md`, runs on the target |

The live numbers (20.3 ms, 36.6 ms, 99 misses) are from the recording made for the film on 29 Nov 2026.
They are a little slower than the captured runs (11.4–17.2 ms); the narration says "a few tens of
milliseconds" so it is true for both, and the screen shows the exact live value.

## How it was recorded

- **Live tab** (`video/capture/live.mjs`): Chrome's screencast at real speed while the QNX target runs.
  The dashboard updates four times a second because the agent sends a tick every 250 ms. Every click and
  every box the film points at is logged from the page with its time (`docs/video/logs/live.json`).
- **Evidence and Policy tabs** (`video/capture/shots.mjs`): frame by frame at exactly 60 fps, since their
  data is the fixed captures.
- **Console** (`video/capture/console.py`): reboots QEMU and logs every byte of the serial console with
  its arrival time (`docs/video/logs/console.json`). The film replays it at that pace, with the idle
  wait before the second command cut out.
- Callouts and the pointer are placed from those logs, never by eye.
