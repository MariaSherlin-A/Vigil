# Vigil v3: a fault-injection test harness for QNX, built on QNX's own instruments

Written 11 Dec 2026, evening. Work starts **12 Dec in a fresh session**. Read this file first, then `docs/PLAN-v2.md` for history.

**Deadline:** 15 Dec 2026, 2:00 PM ET = **16 Dec, 00:30 IST**. Target: everything ready for Maria's review on **15 Dec morning IST**.
**Track:** Dev Tooling (plus the Codelab). Solo entry, no hardware: QNX 8.0 runs in QEMU.

---

## 1. Why we are changing again

The v2 robot-arm demo (committed: `2c8a66c`, `e092ff1`, `4ddb453`) works, but a QNX jury would not award it:

| # | Jury objection to v2 |
|---|---|
| 1 | Check 01 solves a problem we created (AI set above the arm on purpose, then "fixed"). Priority scheduling 101. |
| 2 | Check 03's attacker cooperates: the AI attacks itself; it only succeeds without the policy because it runs as root. |
| 3 | Check 02 covers crashes only. A sensor that **hangs** but stays alive goes unnoticed. |
| 4 | "Proven safe" overclaims (4 runs, emulator, 100 ms loop, 81.6 ms worst lateness). |
| 5 | Not Dev Tooling: one fixed scenario; you cannot point it at your own processes. |
| 6 | The website is stronger than the engineering under it. |

And on the first v3 draft, a QNX judge would add:

| # | Jury objection to the first v3 draft |
|---|---|
| 7 | "Why make me change my code?" (`vigil_tick()`): the kernel already records every thread wake, run and block. |
| 8 | "Why invent your own evidence format?" Engineers trust QNX's: kernel traces (.kev), slog2 logs, core dumps. |
| 9 | "You found a bug you wrote." The guardian's hang gap is ours. Run Vigil on code we did not write. |

## 2. The goal (one line)

**Vigil: write down what your QNX system must never do; Vigil attacks it until it finds where that breaks, and hands you the evidence in QNX's own formats.**

Headline for the site and film: **"Find where your robot breaks, before it does."** Never "proven safe".

## 3. What Vigil v3 is

```
contract (vigil.yaml)
   │
   ▼
vigil run  ──attacks──►  crash · hang · CPU storm · launch-as-type escape · deadline squeeze
   │
   ├─ measures with ──►  tracelogger + traceparser     (no app changes)   [fallback: vigil_tick()]
   ├─ crash evidence ─►  dumper core files
   ├─ writes findings ►  slog2 (visible in slog2info)
   └─ outputs ────────►  report.json + .kev trace + exit code (0 = all pass)
```

### The contract (draft format, may change)

```yaml
target: robot-arm
deadline:  { process: arm_ctl, period_ms: 100 }
untrusted: [vision_ai]
faults:
  - crash:   joint_sensor
  - hang:    joint_sensor                  # SIGSTOP it, don't kill it
  - storm:   { as: vision_ai, priorities: 10-30 }
  - escape:  { as: vision_ai_t }           # try every right the recorded policy does NOT grant
  - squeeze: { periods_ms: [100, 50, 20, 10, 5] }
```

### The attacks, and which objection each answers

| Attack | What it does | Answers |
|---|---|---|
| **squeeze** | Tightens the deadline under AI load; reports the tightest period the system holds. Measured, not staged. Labelled as an emulator number. | 1, 4 |
| **escape** | Reads the recorded policy, lists every right the untrusted type was not given, and tries each from Vigil's own probe program launched **as that type** (`secpol_posix_spawnattr_settypeid`, verified present in `secpol.h`). | 2 |
| **hang** | Freezes a process (SIGSTOP). Expected first result on our arm: **FAIL** (guardian only sees exits). Then add a heartbeat watchdog, re-run: PASS. | 3 |
| **crash** | SIGKILL, time the restart; attach the `dumper` core file. | 8 |
| **storm** | CPU hog at a sweep of priorities, launched as the untrusted type. | 1 |
| **policy check** | Static check of the recorded secpol for rights broader than needed (our own `agent_t` already has some). | 5 |

### Three targets (proves it is a tool)

1. **Robot arm** (what we have: arm_ctl, joint_sensor, guardian, vision_ai, agent).
2. **Second app, different shape**: vehicle brake loop beside an infotainment AI. Same Vigil, new contract, no Vigil code changes.
3. **QNX's own system services we did not write** (e.g. slogger2, io-sock, a serial driver). Report results as **image setup findings** ("this image has no supervisor for X"), never "QNX is broken". Do not attack anything that would make the VM unrecoverable without saying so in the report.

## 4. Day 1 first step: the kernel-trace test (half day, decides the architecture)

1. Add `tracelogger` to the arm image (`image/snippets/system_files.custom`), boot `vm`.
2. Capture ~10 s of kernel trace while arm_ctl runs.
3. Parse it with `traceparser` (C, on target) or `traceprinter` text (host side), find arm_ctl's thread, compute each step's wake-to-block time.
4. Compare with arm_ctl's own reported lateness for the same seconds.

**Pass:** step timings agree closely → build on traces; claim "no code changes; evidence opens in your own tools".
**Fail** (too heavy under QEMU, API problems, numbers disagree): use `vigil_tick()` (a one-call library) and say so. Lose half a day only.
Record the result, either way, in `docs/NOTES.md`.

## 5. Goals Claude can finish alone (in order), with done-criteria

| # | Goal | Done when |
|---|---|---|
| G1 | Kernel-trace test (section 4) | Written verdict + comparison numbers in NOTES.md |
| G2 | Agent attack tools in C: kill, stop/cont, CPU storm at prio N, launch-probe-as-type | Each tool runs on QEMU from a bridge command; build.ps1 clean with -Werror |
| G3 | Measurement: trace-based (or `vigil_tick()` fallback) | Deadline misses per run computed from trace/lib match arm_ctl's own counter |
| G4 | Hang test: FAIL captured, heartbeat watchdog added to guardian, PASS captured | Both captures in docs/evidence, before/after in the report |
| G5 | Escape test: probe launched as vision_ai_t tries every non-granted right | Per-right result table; uses the test-mode transition rule, stated openly |
| G5b | **Real AI model in vision_ai.** Small CNN in plain C (no framework, builds with qcc). Trained on the laptop (Python) on synthetic camera frames we generate ourselves (part on a conveyor → its position), so no dataset licence. vision_ai runs real inference on every frame; arm_ctl moves toward the model's answer, but only inside its safety limits (**AI proposes, safety decides**). New attack **wrong**: feed frames that make the model answer outside the safe zone; pass = the arm never follows it. Weights exported as C arrays. | Runs on QEMU; accuracy on a held-out synthetic set and per-frame inference time captured (labelled QEMU); the arm visibly follows the model |
| G6 | Runner on host (Node): `vigil run contracts/arm.yaml` → report.json, .kev, exit code; slog2 entries on target; dumper core on crash | Exit code 1 on the FAIL run, 0 after fixes |
| G7 | Squeeze + policy check | Tightest held period reported with "QEMU" label; policy findings listed |
| G8 | Second target (brake loop + infotainment AI) with its own contract | Runs with zero Vigil code changes |
| G9 | QNX-services target contract | Results captured, worded as image setup findings |
| G10 | Website reshaped around findings: report viewer (any report.json), FAIL → fix → PASS story, contract shown, footage only as context | Screenshots at 1440 and 390 checked; every number from a capture |
| G11 | Docs: README, QNX_EVIDENCE, NOTES, CHECKLIST, codelab, Devpost draft (problem → tool → QNX features used → findings → limits) | Old names (dose_ctl, ward_sync, flow_sensor) gone; no claim without evidence |
| G12 | Film: script + ~5 stills for Maria's review first, then narration + Remotion render | Maria approves stills before rendering |

| G13 | **Winner's bar (section 10):** backend B1–B10 and frontend F1–F8 built into G2–G11, not bolted on at the end | Every row of the section 10 gate ticked with a file or capture as proof |

**Cut order if time runs short:** G9 → G5b falls back to the CPU stand-in (Vigil works either way) → G8 becomes a second contract on the same system → G7 policy check → B1 resource manager falls back to the TCP agent → F5 in-browser contract check → trace measurement falls back to `vigil_tick()`. Never cut G4, G5, B3 tests, B4 cleanup, B10 repo rules or F3 first screen.

**Timeline:** 12 Dec G1–G5 + B1 (+ start G5b training) · 13 Dec G5b, G6–G9, B2–B8 + all captures · 14 Dec G10–G11, F1–F8, film stills · 15 Dec film, Devpost draft, section 10 gate, Maria's review, submit.

## 6. Maria only

Review the site and stills · create the **public** GitHub repo and say "push" · YouTube upload (public, under 3 min) · Devpost form (category: **Developer Tooling & Host Tools**; codelab URL for the Codelab bonus) · re-read the official rules page before submitting.

## 7. Rules (unchanged, all still hold)

- **SIMULATION** label everywhere: the arm and the brake loop are simulated and drive no hardware; the camera frames are synthetic. Once G5b lands, vision_ai runs a **real** (small) neural network: say exactly that, with its size and accuracy, never more.
- Never benchmark QNX or compare it with Linux or any other OS. Numbers are the app's own deadlines on QEMU.
- Never invent a number. Every figure comes from a capture in `docs/evidence`.
- No QNX SDK files, binaries, images or the licence key in git.
- Nothing pushed or published without Maria saying so.
- Hackathon repo: commits keep the `Co-Authored-By: Claude` line. Logical commits.
- Premium design: no emoji, no cartoons, no fake data. Pexels footage only (Mixkit is "Restricted": never).
- Findings on QNX services are image setup findings, worded respectfully.

## 8. Environment facts for the next session

- Repo `C:\Users\Sherlla\vigil` (local only, no remote). QNX SDP 8.0 at `D:\qnx800`; in Git Bash: `source env.sh`, `/usr/bin` first in PATH.
- Images: `image.ps1` builds `vm` (base), `vm-open` (for secpolgenerate), `vm-secure` (policy enforced). `tools/boot.sh <vm>` boots QEMU.
- Captures: `tools/capture-base.sh`, `tools/record-policy.sh`, `tools/capture-secure.sh`. `bridge/bridge.js --capture NAME --script FILE`.
  `python tools/extract.py` → `dashboard/public/evidence.json`. `python tools/summary.py NAME` (a name, not a path).
- Agent: line-delimited JSON on TCP 5050. Website command whitelist: `dashboard/lib/agent.ts` `COMMAND` (keep it in step with agent.c).
- Website: Next 15.5.29. `npm run build`, then `node node_modules/next/dist/bin/next start -p 3217`.
  **Port 3100 is the portfolio site; use 3217.** Stop the server by PID if a restart fails with the port in use.
- Screenshots: `node --experimental-websocket <scratchpad>/full.mjs URL OUT W H WAIT_SECONDS` (wait is seconds, not ms).
- SDK has: tracelogger, traceprinter, `traceparser.h`, slogger2/slog2info, `slog2.h`, dumper, coreinfo, qconn, pidin, hogs, secpolgenerate/compile.
  SDK does **not** have: aps (adaptive partitioning), ham. Do not claim either.
- Open: `npm audit` reports next/postcss/sharp issues fixed only in Next 16. Decision deferred until after submission (site runs locally).

## 9. Current state at hand-off (11 Dec)

- v2 robot arm: evidence captured and committed; site built (Overview, Evidence, Live console, Report).
- v2 results (keep as target #1's baseline): AI above arm 187–192/~300 missed; 0 missed after the fix in 4/4 runs;
  secure image restarts 13.3/15.0/13.2 ms, arm missed 0; rogue AI 3/3 blocked by the policy alone.
- Console command bug fixed and verified live (`4ddb453`).

## 10. The winner's bar (from the official rules, read 11 Dec)

**How judging works** (rules section 6): stage one is pass/fail (fits the theme, really uses QNX 8.0). Stage two has four **equally weighted** criteria; ties go to **Technological Implementation** first. Judges **may score from the text, images and video alone** without running anything, so the Devpost text and the film must carry the evidence too.

| Criterion (rules wording, short) | What wins it for Vigil |
|---|---|
| **Technological Implementation**: well built, effective QNX 8.0 use, real non-trivial engineering that builds/runs on QNX | B1–B9 below; the repo proves it runs on QNX (images, buildfiles, captures), not only says so |
| **Design**: a complete, coherent product experience, not a proof of concept | F1–F8: install → contract → run → report → fix → re-run feels like one product |
| **Potential Impact**: a credible, specific case in a market QNX serves, and why a real-time OS is the right base | Robotics, medical and automotive teams putting AI beside safety code. Fault injection testing is a verification method named in functional-safety standards such as ISO 26262-6; say Vigil *supports* that kind of testing, **never** that it certifies or makes anything compliant. Show why it only works on a real-time base: priorities, security policy types, a microkernel that restarts a driver while the arm keeps time |
| **Innovation & AI creativity**: non-obvious QNX use, real grasp of the problem | AI as the adversary under test; a real CNN (G5b) whose wrong answers the safety code must refuse; evidence in QNX's own formats |

**Bonus prizes worth aiming at** (a project may win one overall prize, one bonus and Community Choice):
- **Best use of QNX-specific technologies**: the rules name message passing, resource managers, microkernel architecture, boot customization, real-time services and security policies. Vigil already uses secpol, priorities, custom images; B1 adds a resource manager and native message passing.
- **Best Codelab/Tutorial**: `docs/codelab` (any QNX 8.0 task; Maria pastes the URL).

**Hard submission requirements** (fail any one and nothing else matters):
- Public repo on GitHub/GitLab/Bitbucket with an open-source licence **detected in the About section** (`LICENSE` is MIT already; check GitHub shows it after the push).
- Build and run instructions naming **QNX SDP 8.0, the target (QEMU x86_64) and the toolchain (qcc)**.
- The repo must show it **genuinely builds for / runs on QNX 8.0**, and the description must **point to the files, functions and output** that prove it (the "Where QNX is used" table, B10).
- Demo video **under 3 minutes**, public on YouTube, **showing it running on QEMU** (real terminal footage, not only animation), no copyrighted music (the score is our own; Pexels footage is licensed).
- Explain what was built during the submission period (2 Nov–15 Dec): v1/v2/v3 history in NOTES.md.

### Backend: what a QNX engineer on the jury checks

| # | Item | Done when |
|---|---|---|
| B1 | **QNX-native control path:** the target agent is a **resource manager** (`/dev/vigil`, `resmgr_attach` + iofunc), attack tools talk to it with **native message passing** (`MsgSend`/`MsgReceive` on a named channel). `echo "hang joint_sensor" > /dev/vigil` works from the QNX shell; the host still uses the TCP bridge on top | Works on QEMU; shown in the codelab and the "Where QNX is used" table. Fallback: TCP agent only, said openly |
| B2 | **Builds clean:** `build.ps1` (and a `make` equivalent) with `-Wall -Wextra -Werror`; every syscall return checked; no unbounded string ops; agent input has length limits and a command whitelist | Clean build log saved in docs/evidence |
| B3 | **Tests:** host unit tests (`node --test`: contract parser, verdict logic, report schema); C tests for protocol parsing and CNN inference (C output matches the Python model within a stated tolerance on golden frames); `tools/selftest.sh` boots QEMU, runs the arm contract, asserts exit 1 before the fix and 0 after | Test count and pass result in README, from a real run |
| B4 | **The harness is safe to run:** every attack has a timeout and a cleanup that always runs (SIGCONT stopped processes, kill storms, restore priorities), even if the runner dies; exit codes 0 = all pass, 1 = finding, 2 = harness error | A test that kills the runner mid-attack and shows the system restored |
| B5 | **Contract validation:** schema-checked `vigil.yaml` with errors that name the line and suggest the fix; `vigil init` writes a commented starter contract | Bad-contract examples in tests |
| B6 | **CI-ready outputs:** `report.json` with a versioned schema (`vigil-report/1`, documented) **and JUnit XML**, so Jenkins/GitLab CI/GitHub Actions show Vigil findings as test results | Sample outputs committed; schema in docs |
| B7 | **Numbers an engineer trusts:** each measurement repeated N runs, reported as min / median / p99 / max; every report has an environment block (QNX version, image hash, QEMU version, CPU count, seed); Vigil's own overhead measured (trace on vs off) | Shown in report and README, labelled QEMU |
| B8 | **CNN engineering:** reproducible training (fixed seed, pinned versions, dataset generator in repo), held-out accuracy, model size in KB, inference p50/p99 on QEMU, C-vs-Python parity test | All figures from a capture |
| B9 | **Readable architecture:** clear folder layout, `docs/ARCHITECTURE.md` with one diagram, 3–5 short design decisions (why kernel traces, why launch-as-type, why a resource manager), `LIMITS` section | A new reader can find any attack's code in under a minute |
| B10 | **Proof map for judges:** "Where QNX is used" table (file → function → QNX API → what it proves), top of README and in the Devpost text; no SDK files, images or licence key in git | Every row links to a real file and line |

### Frontend: what makes it look like a finished product

| # | Item | Done when |
|---|---|---|
| F1 | **One product, one language:** CLI, report, website, codelab and film use the same names, the same PASS/FAIL colours and the same words | Spot-check of all five |
| F2 | **CLI experience:** `vigil run` prints one live line per attack (running → PASS/FAIL with the key number), a final summary table and the evidence path; `--json`; no colour when not a terminal; useful `--help` | Real terminal recording used in the film |
| F3 | **First screen in 5 seconds:** headline, one sentence of what it does, the real FAIL → fix → PASS result, two actions ("Run it on your system", "Open a report") | Checked at 1440, 768 and 390 |
| F4 | **Report viewer that looks like a real tool:** open any `report.json` (file drop or `?r=`), overall verdict, one card per attack with its evidence, a **timeline from the kernel trace** (thread lanes: running / blocked, deadline marks, the moment the attack starts), and a **before/after diff** of two runs | Works with the arm and brake-loop reports |
| F5 | **Contract page:** annotated `vigil.yaml`; paste a contract and it is validated in the browser with the same schema as the CLI | Same error text as the CLI |
| F6 | **Craft:** WCAG AA contrast, keyboard navigation with visible focus, reduced-motion respected, no layout shift, loading / empty / error states, favicon and share image, no placeholder or dev text | Lighthouse run with the real scores written down (target 90+ on performance, accessibility, best practices) |
| F7 | **Judges can open it without installing anything:** static build of the site with the real reports baked in, ready for GitHub Pages | Builds; publishing waits for Maria |
| F8 | **Every number traceable:** click or hover shows which capture file it came from | No number on screen without a source |

### Final gate (15 Dec, before Maria's review)

Fresh clone → follow README only → build → `tools/selftest.sh` passes → site builds → every section 10 row has its proof → Devpost text names the files that prove QNX use → film under 3 min shows the real QEMU run → nothing published without Maria.
