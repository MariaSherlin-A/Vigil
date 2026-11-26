# Vigil: QNX evidence

> **SIMULATION. NOT A MEDICAL DEVICE.** All numbers are Vigil's own deadline behaviour, measured inside QEMU
> (software emulation, 2 virtual CPUs) on one Windows 11 laptop, 25–26 Nov 2026. They are not a performance
> measurement of QNX and must not be read as one.

Every number below comes from a raw capture in `docs/evidence/`. The agent sends each line, `bridge/bridge.js` writes it, and nothing in those files is edited.
`python tools/summary.py <capture>` prints the same figures, and `python tools/extract.py` turns them into the dashboard's data.

## Setup

| | |
|---|---|
| OS | QNX SDP 8.0, x86_64 image built with `mkqnximage` (`image.ps1`) |
| Emulator | QEMU 11.1, tcg, `-smp 2`, user-mode network (port 5050 forwarded to 127.0.0.1) |
| Images | **base** (no security policy), **open** (secpolgenerate recording), **secure** (recorded policy enforced) |
| Dosing loop | `dose_ctl`: a 100 ms `timer_create()` pulse; each tick reads `/dev/flow` |
| Lateness | the tick's start time minus its due time, measured with `ClockCycles()` |
| Deadline miss | the tick finished after the next one was due, or a whole period passed with no tick |

## 1 · Timing

**Scenario** (`bridge/scenarios/timing.json`):
1. 30 s with no load.
2. 30 s with `ward_sync` burning both CPUs at priority 18, above the pump's 12.
3. 60 s with the pump raised to 24.

The counters are reset between phases.

| Capture | Image | No load: misses / cycles (worst late) | Load above pump | Pump raised |
|---|---|---|---|---|
| timing-run0 | base | 0 / 243 (29.1 ms) | **188** / 298 (278.1 ms) | **3** / 597 (127.8 ms) |
| timing-run1 | base | 0 / 297 (3.7 ms) | **187** / 300 (279.2 ms) | **0** / 598 (41.0 ms) |
| timing-run2 | base | 0 / 299 (4.3 ms) | **187** / 299 (274.9 ms) | **0** / 600 (2.9 ms) |
| timing-run3 | base | 0 / 299 (3.3 ms) | **190** / 301 (261.6 ms) | **0** / 599 (16.4 ms) |
| timing-secure | secure | (not run) | **125** / 198 (282.1 ms), 20 s phase | **0** / 299 (5.0 ms), 30 s phase |

**Reading it:**
- When the background task is above the pump, the pump misses about two doses in three.
- Raising the pump fixes it in 4 of 5 runs.
- **Run 0 still missed 3** after the fix, with one tick 127.8 ms late. The cause of that stall was not investigated.
  Run 0 also had a 29.1 ms stall with no load at all, which points at the host rather than Vigil, but this is not proven, so the run is reported as it is.
- The worst lateness after the fix varies (2.9–41.0 ms). Lateness spikes like that are why the period is 100 ms.

**QNX mechanisms:**
- the pulse timer (`timer_create` + `SIGEV_PULSE_INIT`)
- fixed-priority scheduling (`SCHED_FIFO`, `pthread_setschedparam`)
- `ClockCycles()` with `SYSPAGE_ENTRY(qtime)`

## 2 · Recovery

**Scenario** (`recovery.json`): the pump runs at 24, and the sensor driver is killed with `SIGKILL` three times.

| Capture | Image | Restart time (`waitpid()` sees the death → `/dev/flow` serves data again) | Pump misses |
|---|---|---|---|
| recovery | base | 16.0 ms, 11.4 ms, 14.7 ms | 0 |
| recovery-secure | secure | 17.2 ms, 16.4 ms, 13.8 ms | 0 |

**QNX mechanisms:**
- `flow_sensor` is a resource manager (`resmgr_attach`, `iofunc_*`).
- `guardian` starts it with `posix_spawn()` and sleeps in `waitpid()`, so it wakes the moment the child dies.
- The guardian measures the restart time with `ClockCycles()` and waits until `/dev/flow` is back before reporting.
- The pump sees one failed read per crash (`sensor_errors`) and keeps its schedule.

## 3 · Lock

**Scenario** (`lock.json`): `ward_sync` tries three actions it must never take, then runs `lockdown()`, then tries them again.

The three actions:
- **signal the pump:** `kill(pid, 0)`, a permission check only
- **reschedule the pump:** `SchedGet` and `SchedSet` with its own current values
- **raise its own priority to 200:** reverted at once if it works

`lockdown()` calls `procmgr_ability()` to DENY and LOCK the signal, schedule and priority abilities, then `setuid(501)`.

| Action | No policy, before lock | No policy, after | Recorded policy, before lock | Recorded policy, after |
|---|---|---|---|---|
| Signal the pump | allowed | denied (EPERM) | **denied** (EPERM) | denied |
| Reschedule the pump | allowed | denied | **denied** | denied |
| Raise own priority | allowed | denied | **denied** | denied |

Captures: `lock.jsonl` (base image), `lock-secure.jsonl` (secure image).

**The policy:**
- Recorded by booting the **open** image, which runs secpolgenerate, and running only the normal, recovery and timing scenarios. The attack probes were never part of the recording.
- Read with `cat /dev/secpolgenerate/policy`, saved as [`image/policy/vigil-recorded.secpol`](../image/policy/vigil-recorded.secpol), and enforced in the **secure** image.
- Each Vigil program gets its own type, started with `START_P` / `STARTU_P` in `image/snippets/post_start.custom`.
- `ward_sync` runs as uid 501 and its policy grants only `nonroot`, `prot_exec`, `map_fixed` and `public_channel`.
- So under the policy, the probes fail before any lockdown. The runtime lock is a second, independent layer.

**Side effect:** under the enforced policy, the console shell cannot create pipes, because the recording never saw one. A real product would record a longer, broader session.

## What is not claimed

- Nothing here says how fast QNX is, and nothing compares it with another OS.
- 100 ms is a choice for an emulator on a Windows host. It is not a statement about what the design could reach on real hardware.
- Vigil is a teaching and tooling demo, not a medical device, and it has no safety certification.
