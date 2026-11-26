# Vigil

**Ship-readiness evidence for a real-time system on QNX, shown on a simulated infusion pump.**

> **SIMULATION. NOT A MEDICAL DEVICE.** Vigil drives no hardware and doses nothing. The "pump" is a small set of
> QNX programs running in an emulator. Every number here is the app's own deadline behaviour inside QEMU on one
> Windows laptop. None of it is a benchmark of QNX.

![Vigil dashboard, Evidence tab](dashboard/stills/evidence-1440.png)

## What it does

A safety-relevant system needs three questions answered with evidence, not promises. Vigil answers each one on the running QNX system and records what happened:

| Claim | How Vigil checks it | Result (real captures) |
|---|---|---|
| **Timing.** The dose is on time when priorities are right. | A background task is put above the pump, then the pump is raised above it. Every dose tick's lateness is measured with `ClockCycles()`. | With load above the pump: **187–190** missed deadlines in about 300 cycles (4 runs). After the fix: **0, 0, 0** in three runs and **3** in one, out of about 600 cycles each. |
| **Recovery.** A crashed sensor driver comes back before the next dose. | The dashboard kills the driver (`SIGKILL`). Its parent, the guardian, wakes in `waitpid()` and restarts it. | 6 of 6 crashes (two runs) recovered in **11.4–17.2 ms**, with **0** pump deadline misses (the next dose is due within 100 ms). |
| **Lock.** The background task can't touch the pump. | ward_sync tries to signal the pump, reschedule it, and raise its own priority, both before and after locking itself down. | With no policy, all 3 were allowed until lockdown. With the policy recorded by QNX's own **secpolgenerate**, all 3 were **denied** even before lockdown. |

The full method and every number with its source file are in **[docs/QNX_EVIDENCE.md](docs/QNX_EVIDENCE.md)**.

## The dashboard

A Next.js app with four tabs:

- **Evidence** replays the real captures in `docs/evidence/`. It needs no QNX and no emulator. You can switch between runs, including the one that still missed 3 deadlines.
- **Live** connects to the running target. It streams every dose tick, and its buttons start the load, move the pump's priority, crash the sensor or run the lock test.
- **System** lists the processes and connections, read from `/proc` on the target.
- **Policy** shows what each program may do, straight from the recorded security policy.

![Live tab, driving the real target](dashboard/stills/live-1440.png)

## Run it

**Replay only (any computer with Node 20+):**
```bash
cd dashboard
npm install
npm run build && npm start      # http://localhost:3000
```

**Live, with the QNX target (Windows host):**
1. Install QNX SDP 8.0 (free non-commercial licence from qnx.com) and QEMU. Smart App Control must be off, or Windows blocks the QNX host tools.
2. `.\build.ps1`: compiles the five programs with `qcc` (warnings are errors).
3. `.\image.ps1`: builds the QEMU image with `mkqnximage`. Use `-SecPol open` to record a policy and `-SecPol secure -Policy image/policy/vigil-recorded.secpol` to enforce one.
4. `.\run-qemu.ps1`: boots it. The agent's port 5050 is forwarded to `127.0.0.1` only.
5. Start the dashboard and open the **Live** tab.

`node bridge/bridge.js --capture NAME --script bridge/scenarios/timing.json` re-runs a scenario and saves a new capture. `python tools/extract.py` rebuilds `dashboard/public/evidence.json` from the captures.

SDK files, QNX binaries and images are never committed (see `.gitignore`). You build them from your own SDP install.

## How it's built

```
 QNX 8.0 (in QEMU)                                            Windows host
 ┌──────────────────────────────────────────────┐
 │ flow_sensor  resource manager at /dev/flow   │
 │     ▲ spawned + watched by                   │
 │ guardian     posix_spawn / waitpid           │
 │ dose_ctl     pulse timer, 100 ms, ClockCycles │
 │ ward_sync    background load; procmgr_ability│
 │ agent        /proc + MsgSend → JSON over TCP ─┼──► Next.js server ──SSE──► browser
 └──────────────────────────────────────────────┘    (one connection, whitelisted commands)
```

The five C programs live in `target/`, about 1,200 lines including comments, and are commented for readers new to QNX. [docs/NOTES.md](docs/NOTES.md) maps every QNX API to the file and function that uses it.

## Limits, stated plainly

- The dosing period is **100 ms**, not a few milliseconds. QEMU runs in software emulation on Windows, and the host sometimes stalls the whole guest for tens of milliseconds. A shorter deadline would measure the laptop, not the design.
- One of the four timing runs still missed 3 deadlines after the fix. It is reported, and its cause was not investigated.
- With the enforced policy, the console shell can't create pipes, because the recording never saw one. Vigil itself is unaffected.

## Licence

MIT, see [LICENSE](LICENSE). QNX is a trademark of BlackBerry Limited. This project is not affiliated with or endorsed by BlackBerry or QNX.
