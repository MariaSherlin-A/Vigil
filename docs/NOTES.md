# Vigil: build notes

> **SIMULATION.** Vigil is a simulated infusion pump. It drives no hardware, doses nothing and is not a medical device.
> Every timing number below is our own application's deadline behaviour inside QEMU on one Windows laptop.
> None of it is a measurement of QNX itself.

## What works (Goal 1)

| Part | Status | Evidence |
|---|---|---|
| Five C programs build with `qcc -Werror` (build.ps1) | Done | the build output |
| Boot image from mkqnximage snippets; all programs start at boot | Done | `image/snippets/post_start.custom` |
| Live JSON from the target to Windows (agent on TCP 5050, bridge.js) | Done | `docs/evidence/normal.jsonl` |
| **Timing**: priority inversion shown, then fixed | Done | `timing-run0..3.jsonl` |
| **Recovery**: sensor killed, guardian restarts it | Done | `recovery.jsonl` |
| **Lock**: runtime least privilege (procmgr_ability + setuid) | Done | `lock.jsonl` |
| **Policy**: secpolgenerate records a per-program policy | Done | `image/policy/vigil-recorded.secpol` |
| Enforced policy (secure image), ward_sync as uid 501 | Done | `lock-secure`, `timing-secure`, `recovery-secure` |

### Results recorded so far (base image, no policy)
- Timing (100 ms dose period, 300 cycles per run): with the sync load above the pump, about 187 missed deadlines.
  After the priority fix, four runs gave **3, 0, 0, 0** misses. All four are reported, and the cause of run0's stall is untested.
- Recovery: the sensor was killed 3 times. The guardian restarted it in 11-16 ms each time. Pump misses: 0.
- Lock: before lockdown, all 3 forbidden actions were allowed. After lockdown, all 3 were denied (EPERM).

### Results with the recorded policy enforced (secure image)
The policy was recorded while running only the normal, recovery and timing scenarios, never the attack probes,
so it grants each program just what normal operation needed. ward_sync, for example, gets only
`nonroot, prot_exec, map_fixed, public_channel`.
- Lock: all 3 forbidden actions were **denied by the policy alone**, before lockdown. After lockdown they stayed denied (two layers).
- Timing: with the bad priorities, 125 misses in 198 cycles. After the fix, **0 misses in 299 cycles**.
- Recovery: 3 sensor crashes, restarted in 17.2, 16.4 and 13.8 ms. Pump misses: 0.
- Side effect: the shell on the console can't create pipes under this policy, because the recording never saw one. Vigil itself is unaffected.

### Why 100 ms and not 10 ms
QEMU runs in software emulation (tcg) on a Windows host, and the host sometimes stalls the whole guest for about 40 ms.
A 10 ms deadline would fail because of the host, not our code, so we use a period we can show honestly. On real hardware it would be configurable (`dose_ctl -p`).

## Every QNX API we use, and where

| API | File | Function | What it does for us |
|---|---|---|---|
| `name_attach()` | dose_ctl.c, guardian.c, ward_sync.c | `main` | registers a server name under /dev/name/local |
| `name_open()` + `MsgSend()` | agent_sys.c | `sys_send` | the agent asks a server for stats or a command |
| `MsgReceive()` / `MsgReply()` | dose_ctl.c, guardian.c, ward_sync.c | `main` | each server's receive loop |
| `timer_create()` + `SIGEV_PULSE_INIT` | dose_ctl.c | `arm_timer` | a periodic timer that delivers a pulse each dose cycle |
| `ClockCycles()` + `SYSPAGE_ENTRY(qtime)` | dose_ctl.c `dose_cycle`, guardian.c `watch`, vigil.h `vigil_cycles_to_us` | | lateness and restart time in microseconds |
| `pthread_setschedparam()` | dose_ctl.c `set_priority`, ward_sync.c `set_priority`/`main`/`probe`, guardian.c `main`, agent.c `main` | | real-time priorities (SCHED_FIFO / SCHED_RR) |
| `resmgr_attach()`, `dispatch_create()`, `iofunc_*` | flow_sensor.c | `main`, `io_read` | the simulated flow sensor is a resource manager at /dev/flow |
| `posix_spawn()` | guardian.c | `start_driver` | starts the sensor driver |
| `waitpid()` | guardian.c | `watch` | wakes the moment the driver dies, so it can restart it |
| `procmgr_ability()` (DENY + LOCK) | ward_sync.c | `lockdown` | gives up signal / schedule / priority abilities for good |
| `setuid()` | ward_sync.c | `lockdown` | stops running as root |
| `SchedGet()` / `SchedSet()` | ward_sync.c | `probe` | the "reschedule the pump" probe |
| `kill(pid, 0)` | ward_sync.c | `probe` | the "signal the pump" probe (permission check only) |
| `devctl()` on /proc/&lt;pid&gt;/ctl (`DCMD_PROC_INFO`, `DCMD_PROC_TIDSTATUS`) | agent_sys.c | `read_proc` | process and thread details for the live system map |
| `ConnectServerInfo()` | agent_sys.c | `sys_proc_json` | who is connected to whom (the channel graph) |
| secpolgenerate / secpol (`mkqnximage --secpol=open/secure`) | image.ps1 | | record a policy, then enforce it |
| mkqnximage snippets `START_P` / `STARTU_P` | image/snippets/post_start.custom | | start each program in its security type, with ward_sync as uid 501 |

## Stretch items (not started)
- A dose period shorter than 100 ms on hardware that doesn't stall.
- Diffing the recorded policy between builds.
