# Vigil v2: robot arm + "AI proposes, QNX guarantees" (plan, 11 Dec 2026)

Deadline: 15 Dec 2026, 2:00 PM ET (16 Dec, 00:30 IST). Target: submit on 14 Dec.

## Why
QNX's 2026 message is safe, deterministic foundations for Physical AI and robotics (Embedded World, Robotics Summit, CES).
Vigil already shows exactly that. The pump story hid it, and the dashboard was full of jargon (ward_sync, prio 24, SIGKILL).

## The new story (one line)
**Vigil proves a robot's safety loop stays on time, recovers, and stays locked down, even when its AI misbehaves.**

| Old program | New program | Role |
|---|---|---|
| dose_ctl | `arm_ctl` | the arm's safety/motion loop, one step every 100 ms (a real deadline) |
| flow_sensor | `joint_sensor` | reads the (simulated) joint encoders |
| guardian | `guardian` | restarts the sensor when it dies |
| ward_sync | `vision_ai` | **simulated** AI vision process: untrusted, CPU-heavy. No model runs: the load is a busy loop that stands in for inference, and we say so |
| agent | `agent` | sends data to the dashboard |

The three checks, in plain words:
1. **AI overload:** when the AI hogs the CPU, does the arm still meet every deadline?
2. **Sensor crash:** when the joint sensor crashes, is it back before the next arm step?
3. **Rogue AI:** can the AI process stop, slow down or out-prioritise the arm? (QNX security policy + ability lock)

## Work, in order
1. **Design (now):** 3 dashboard directions as stills (1440 and 390). Maria picks one.
2. **QNX side (Claude, alone):** rename programs, labels and policy types; rebuild; record a fresh policy; capture all evidence again
   (4 timing runs, recovery, lock, secure image). Every number in the docs comes from the new captures.
3. **Dashboard (Claude, alone):** rebuild in the chosen direction. Plain-language first, jargon on hover.
   Guided "Run a check" flow in Live. New **Ship-readiness report** export (printable HTML → PDF).
4. **Docs:** README, QNX_EVIDENCE, NOTES, codelab wording, CHECKLIST, Devpost description draft
   (problem → what it does → QNX features used → results → limits).
5. **Film:** new script with a 10-second pitch at the start, new narration, new live footage, render. ~5 key stills first.
6. **Maria only:** review, say "push", YouTube upload (public), Devpost form. Re-read the official rules page before submitting.

## Rules that still hold
SIMULATION label everywhere (now "simulated robot arm, drives no hardware"). No QNX benchmarks or OS comparisons.
No SDK files, binaries or images in git. Never invent numbers. Nothing pushed or published without Maria.
The AI is simulated and is called that everywhere.

## Cut order if time runs short
Film polish → report export → Live guided flow. Never cut the fresh evidence.
