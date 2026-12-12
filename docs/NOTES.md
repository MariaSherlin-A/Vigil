# Vigil: build notes

> **SIMULATION.** The systems Vigil tests here (a robot arm; earlier, an infusion pump) are simulated and drive no hardware.
> Every timing number below is our own application's deadline behaviour inside QEMU on one Windows laptop.
> None of it is a measurement of QNX itself.

## v3 G1: can a QNX kernel trace measure deadlines without changing the program? (12 Dec 2026)

**Verdict: yes. Vigil v3 measures from kernel traces; the `vigil_tick()` fallback is not needed.**
At every one of 149 checkpoints over two runs, the deadline counts computed only from the kernel trace
were identical to the counts arm_ctl keeps about itself. The worst-lateness figure agreed within 68 µs.

### The test
- Image: the base `vm` image, which already contains `tracelogger`. QEMU x86_64, 2 vCPUs, software emulation (tcg).
- `tools/g1_trace_test.py` runs `on -p 50 tracelogger -s 26 -w` on the target. During the trace it puts the arm in two setups:
  - **window A**: the AI load runs at priority 18, above the arm at 12 (the known-bad setup), about 10 s;
  - **window B**: the arm at 24, above the AI (the fix), about 10 s.
- The guest uploads the .kev to the host with `curl -T` to `tools/kev_receiver.py` (QEMU's 10.0.2.2 is the host).
  It is printed with QNX's host `traceprinter` and read by `runner/lib/kev.mjs`.
- arm_ctl's own counters arrive 4 times a second through the agent. Each poll is one GET_STATS message to arm_ctl,
  and that message is also in the trace. So the k-th poll after a window starts is compared with the trace
  counted up to the k-th GET_STATS in the trace. The two are lined up by message order, not by clocks.
- `runner/g1-compare.mjs` applies arm_ctl's own deadline rule to the trace events (`runner/lib/steps.mjs`).
  Step n is due at base + n x period. A miss is a period with no step, or a step that ends after the next one is due.
  - **mirror**: base = arm_ctl's `timer_settime` kernel call in the trace. Used only to validate.
  - **generic**: base estimated from the kernel's timer expiries alone. Needs only the process name and the period,
    so it works on code we did not write. **This is what Vigil will use.**

Trace events used: `SYSTEM :TIMER pid:X` (timer expiry), `COMM :REC_PULSE pid:X` (step starts),
`THREAD :THRECEIVE` (step ends), `THREAD :THREADY / THRUNNING` (preemption),
`COMM :REC_MESSAGE pid:X` + `KER_EXIT :MSG_RECEIVEV` (message type, used only for lining up windows).

### Results (`docs/evidence/g1/`)
| Run | Window | Checkpoints | Steps / misses (arm_ctl) | Steps / misses (trace) | Checkpoints identical | Worst lateness: arm_ctl / mirror / generic |
|---|---|---|---|---|---|---|
| 1 | A: AI above arm | 38 | 107 / 69 | 107 / 69 | 38 / 38 | 295,709 / 295,673 / 294,696 µs |
| 1 | B: arm above AI | 37 | 106 / 0 | 106 / 0 | 37 / 37 | 24,625 / 24,596 / 23,626 µs |
| 2 | A: AI above arm | 37 | 106 / 68 | 106 / 68 | 37 / 37 | 338,180 / 338,154 / 337,643 µs |
| 2 | B: arm above AI | 37 | 107 / 0 | 107 / 0 | 37 / 37 | 19,628 / 19,562 / 19,161 µs |

- Largest gap in worst lateness at any checkpoint: mirror 42 / 50 / 57 / 68 µs; generic 1,019 / 1,019 / 568 / 470 µs.
- The generic method reads up to about 1 ms **low**. The kernel's first timer expiry comes 0.4 to 1.0 ms after
  arm_ctl's own base (measured: 977, 970, 512, 401 µs), because a timer can only fire on a clock tick.
  Reports will state this.
- Lateness histograms differ by a few counts near bucket edges (100 µs, 250 µs), for the same reason.
- No events lost. Kernel buffer sequence numbers have no gaps: run 1 had 363 + 254 buffers (CPU 0 + CPU 1), run 2 had 411 + 260.
- Size: run 1 was 9.9 MB, 245,976 events in 26 s; run 2 was 10.8 MB, 267,122 events (full wide trace, every class).

### What the test taught us (each one changes the design)
1. **Polling the target changes the result.** In window A, 99.1 % (run 1) and 89.5 % (run 2) of arm_ctl's steps
   started within 2 ms after the agent sent it a message. In window B the share was 25.9 % and 27.7 %, roughly what you'd
   expect from the agent's 250 ms timer lining up with the arm's 100 ms timer. The agent runs at priority 40, and while
   arm_ctl serves a message it runs at the sender's priority (QNX priority inheritance). So in the bad setup the starved
   arm mostly ran *because Vigil polled it*. The v1/v2 numbers, measured by polling, hid part of the failure.
   **Rule for v3: no polling of the target during an attack. Measure from the trace only.** (`runner/g1-observer.mjs`)
2. **Lowering a priority through a blocking message can hang the harness.** First attempt: "prio arm 12" was sent while the
   AI load already ran. arm_ctl took the message at the agent's priority (40), set itself to 12 before replying, and was
   starved by the AI. The agent stayed reply-blocked, and so did the console. Recovery needed a VM reboot.
   **For B4:** every message the agent sends gets a timeout (`TimerTimeout`), and setup happens before the load starts.
3. **A message counts only if `REC_MESSAGE` names the target.** Attributing `MsgReceive` returns by "who was running on that
   CPU" also picked up vision_ai's and guardian's GET_STATS from the same poll (the first comparison was one checkpoint off).
4. **Preempted right after receiving the pulse.** If the thread is preempted after `REC_PULSE` but before its first kernel call,
   its own code has not started. arm_ctl reads its clock only when it runs again (example: pulse at 254.19 ms, ran at
   506.80 ms). The trace rule uses the resume time in that case. That brief gap is the only moment where "start" is ambiguous.
5. **tracelogger must outrank the load.** It runs at priority 50 so a CPU hog cannot starve it into losing events. It then
   briefly preempts the target itself. Vigil's overhead (trace on vs off) is still to be measured (B7).

### Costs and limits
- About 10,000 events/s and about 0.4 MB/s for a full wide trace. Attacks will filter classes to cut this.
- Single-threaded periodic loop driven by a timer pulse. A thread woken another way (a semaphore, a condvar,
  `InterruptWait`) needs another start event. This is not done yet; the report will say which wake source was used.
- Numbers are from QEMU in software emulation on a Windows host, which stalls the guest at times. They are not hardware figures and not QNX benchmarks.

## v3 G2: the attack tools (12 Dec 2026)

Every attack is its own small helper process with a hard deadline (at most 60 s), so it ends and cleans up
even if the agent or the host runner dies. The agent starts the helpers, tracks them and undoes them.

| Tool | File | What it does | How cleanup is guaranteed |
|---|---|---|---|
| crash | `target/agent_atk.c` `atk_crash` | SIGKILL a process by program name (never pid 0/1 or the agent) | nothing to undo |
| hang | `target/vg_hold.c` | SIGSTOP, wait, SIGCONT | SIGCONT at the deadline or on SIGTERM/INT/HUP; waits at priority 62; if vg_hold is killed, the agent sends SIGCONT (`atk_reap`) |
| storm | `target/vg_storm.c` | N threads spinning at priority P (SCHED_FIFO, one per CPU) | main thread runs at P + 1 and only sleeps, then exits the process; refuses to start if it cannot get P + 1 |
| probe | `target/vg_probe.c` | launched as a given security type and uid; reports its real uid, type and policy | runs once and exits |
| launcher | `target/agent_atk.c` `spawn_tool` | `posix_spawn` + `posix_spawnattr_setcred` (uid) + `secpol_posix_spawnattr_settypeid(..., SECPOL_TYPE_NAME)` (type) | helper output goes to one pipe; the agent forwards it as `{"type":"tool",...}` |

**Control paths (B1):** the agent is now a resource manager at `/dev/vigil` (`target/agent_rm.c`: `resmgr_attach`,
iofunc, our own OCB, read/write/msg handlers). From the QNX shell, `echo "hang joint_sensor 3000" > /dev/vigil`
runs a command and `cat /dev/vigil` shows the result. `vgctl hang joint_sensor 3000` (`target/vgctl.c`) sends a raw
`_IO_MSG` with `MsgSend()` on the open file descriptor (in QNX an fd is a connection id) and gets the JSON result in the reply.
The host keeps the TCP bridge on port 5050. Both paths use one command grammar (`agent.c` `run_command`).
Anything else is refused: names may only use `[A-Za-z0-9_.-]` (at most 31 characters), and numbers are range-checked.

**Findings in QNX's log:** every attack start, release and end goes to slog2 (buffer set `vigil`; read it with `slog2info -b vigil`).

**G1 lessons applied:** agent messages have a 1 s `TimerTimeout`. arm_ctl now replies before it lowers its own priority.

**Evidence (`docs/evidence/g2/`), QEMU:**
- `build.txt`: all 9 programs build clean with `-Wall -Wextra -Werror`.
- `tools.jsonl` (bridge scenario `bridge/scenarios/g2-tools.json`):
  - hang held 2001 ms of 2000 asked; storm ran 2001 ms of 2000 with 2 burners (as root and as uid 501);
  - probe reports uid 0 and uid 501 correctly; crash killed joint_sensor and guardian restarted it;
  - release stopped a 20 s hang after 1.2 s;
  - refused: pid 1 (EPERM), an unknown process (ESRCH), priority 70, a 999 s hang, the type name `bad;name`.
- `cleanup.txt` (B4, `tools/g2_cleanup_test.py`):
  - hang + storm running (joint_sensor STOPPED, 2 helpers);
  - host connection cut with a TCP reset; 1.0 s later joint_sensor is in RECEIVE again and 0 helpers are left;
  - vg_hold SIGKILLed mid-hang: the agent resumed joint_sensor itself (`exit=-1 signal=9 (target resumed by the agent)`);
  - slog2 lines for all of it.

**Not yet shown:** launch-as-type with a policy in force. This base image has no policy (probe reports `policy:false`,
type id 0), so the type request is a no-op here. G5 runs the probe on the secure image.
**Limit:** if the agent *and* a hang helper are both SIGKILLed, the frozen process stays stopped until someone sends
SIGCONT. G4's heartbeat watchdog is the supervisor that would catch that.

## What works (Goal 1, v1)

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
