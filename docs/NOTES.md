# Vigil: build notes

> **SIMULATION.** The systems Vigil tests here (a robot arm and a brake loop; in v1, an infusion pump)
> are simulated and drive no hardware. Every timing number below is the systems' own deadline
> behaviour inside QEMU on one Windows laptop. None of it is a measurement of QNX itself.

The newest work is at the top. Every figure names the file in `docs/evidence/` it comes from.

## What was built, and when

All of it was built during the hackathon's submission period, starting with the first commit on 26 Nov 2026.

| Version | Dates | What it was | Why it changed |
|---|---|---|---|
| v1 | 26-29 Nov | A simulated infusion pump (dose_ctl, flow_sensor, guardian, ward_sync, agent) with three checks (timing, recovery, lock), a dashboard and a demo film | The story hid the QNX work, and one fixed scenario is a demo, not a tool |
| v2 | 11 Dec | The same programs as a robot arm (arm_ctl, joint_sensor, guardian, vision_ai), with a live console website ([PLAN-v2.md](PLAN-v2.md)) | A QNX jury would see a problem made on purpose and a self-attacking AI ([PLAN-v3.md](PLAN-v3.md), section 1) |
| v3 | 12-15 Dec | Vigil as a tool: a contract, six kinds of attack, verdicts from QNX kernel traces, a CLI with report, JUnit and exit code, two targets plus QNX's own services, and a static site | |

v3 goals, newest first: G13 fresh-clone check, G12 film, G11 docs, G10 website, G9 QNX services, G8 second target, G7 squeeze and
policy check, G6 `vigil run`, G5b real CNN, G5 escape, G4 hang, G3 trace measurement, G2 attack
tools, G1 kernel-trace test.

## v3 G13: a fresh clone, following only the README (13 Dec 2026)

Cloned to a new folder on another drive and ran the README's steps in order, nothing else. Logs in
docs/evidence/g13/.

- **Build:** `build.ps1` compiled all 14 programs with `-Wall -Wextra -Werror`. `image.ps1` built `vm` and
  `vm-secure` (policy concatenated exactly as the README shows). `tools/boot.sh vm-secure` booted.
- **Run:** `vigil check contracts/arm.yaml` ok; `vigil run contracts/arm.yaml` 7 of 7 PASS, exit 0
  (fresh-clone-run-arm.txt). The squeeze held 5 ms on this boot (the stored report: 10 ms); the
  squeeze limit moves with QEMU's timer from boot to boot, as noted in G7.
- **Self-test:** unit tests 43 of 43, before exit 1 with 5 findings, after exit 0: PASSED
  (fresh-clone-selftest.txt).
- **Site:** `npm ci && npm run build && npm start` built and served all pages. The v2 routes
  (/console/, /evidence/, /report/, /api/live, /api/cmd) answer 404 and nothing in the bundles calls them.
- **Repo:** `git ls-files` holds no QNX binary, image, core file or licence key.

**Found on the way, and fixed:**

1. **B7 follow-up** (see B7 below): `core` and `verdict` still sent the long run name to the agent.
   Shown on the booted vm-secure: `verdict crash-front_left_wheel_speed_sensor pass` (35 characters)
   answers EINVAL; its shortened form `crash-front_l.ca6d.speed_sensor` is accepted. 45 of 45 unit tests.
2. **Lighthouse, mobile.** Re-measured first (3 runs each, Lighthouse 12.8.2, same server): home 81 / 81 / 77,
   contract 92 / 85 / 92, so the stored 79 and 84 were right. Two causes, both found:
   - *Contract layout shift (CLS 0.123 to 0.244).* At 412 px, "What your system must" is 389 px wide in
     Inter Tight and 382 px in its fallback, in a 388 px box: the headline had 2 lines before the font
     loaded and 3 after, and the page below it moved 40 px. next/font sizes the Arial fallback for regular
     text (Inter Tight is 0.962x Arial there); headlines are weight 500, where it is 0.982x (measured on
     the site's own text). Fixes: a weight-500 fallback face sized 98.21%; JetBrains Mono falls back to
     Courier New (both exactly 0.6 em per character) with its vertical metrics matched, instead of a
     stretched Arial; the mobile page title 42 -> 41 px, so this headline no longer sits 1 px from a wrap.
     Measured in Chrome at 412 px with the web fonts blocked and loaded: the same heights on every page.
   - *Home LCP (4.7 s).* The three mosaic posters further down (310 KB) loaded with the page and
     shared the slow simulated network with the hero poster. They are now set when the tile comes within
     1000 px of the screen (the clips still start at 200 px). Screenshots at 412 and 1440 px: the tiles
     look as before when scrolled to.
   - *After* (docs/evidence/g13/lighthouse.jsonl), mobile: home 85 / 91 / 91 (LCP 3.1 s), contract 96 / 97 / 97,
     reports 97 / 94 / 94, CLS 0 on every run, accessibility, best practices and SEO 100. Desktop: home 99,
     contract 100. Lighthouse varies by a few points between runs, so each page was run three times.

## v3 B7: repeats and Vigil's own overhead (12 Dec 2026)

**Overhead.** runner/b7-overhead.mjs runs 6 alternating pairs of 20 s windows on the fixed arm (secure
image), kernel trace on versus off, and reads arm_ctl's own stats after a `reset`, with the runner's
polling off (`quiet on`). Off: 1199 steps, 0 misses, worst lateness per window median 3415 us (3129 to
5257). On: 1200 steps, 0 misses, median 4715 us (3157 to 8199). So the trace costs about a millisecond
of worst-case lateness in this emulator, against a 100 ms period. Histograms are in
docs/evidence/b7/trace-overhead.json.

**Five runs.** `vigil run contracts/arm.yaml --runs 5` on the secure image: 7 of 7 PASS in every run,
exit 0. Restart 159.5 / 230.9 / 244.0 ms (min / median / max), hang worst lateness 381 / 463 / 1270 us,
squeeze held 2 / 5 / 5 ms. Report and JUnit in docs/evidence/b7/arm-after-x5 (the 140 MB of traces
stay out of git).

**A bug B7 found in Vigil.** The first five-run attempt ended with exit 2: the squeeze attack's trace
names with a run suffix reached 33 characters, and the agent refuses names over 31 (`VG_NAME_MAX`), so
it answered EINVAL. `traceName()` in runner/lib/session.mjs now shortens long names and keeps the
unique tail; two unit tests cover it (43 of 43 pass). The rerun above is after the fix.

**B7 follow-up (13 Dec, G13).** The first fix shortened only the trace name. The same run name also
goes to the agent in `core <process> <name>` (the crash attack's core file) and `verdict <name>`
(the slog2 line), and those still sent it long: a contract whose process name is 26 to 31
characters (allowed by `vigil check`) would lose the crash core file ("no core file: EINVAL") and the
`VIGIL PASS/FINDING` log line. Both now go through `traceName()`. The shortened form also gained a
4-digit hash of the whole name, because two long names that differed only in the middle came out the
same and the second trace would have overwritten the first. Two more unit tests.

## v3 G11: documentation (12 Dec 2026)

README, QNX_EVIDENCE and this file were rewritten for v3 (they still described v1). New:
docs/ARCHITECTURE.md (the parts, one attack end to end, where each attack's code lives, six design
decisions, limits) and docs/DEVPOST.md (the submission text, for Maria). The README now opens with
the result and a "Where QNX is used" table, where every row links to a file and line.
Fresh evidence for the docs: `build.ps1` built 14 of 14 programs with warnings as errors
(docs/evidence/g11/build.txt); `npm test` 41 of 41 (docs/evidence/g11/unit-tests.txt).
Removed docs/HANDOFF.md (a v1 restart note, replaced by PLAN-v3.md). The v1 program names remain
only in history: this file's v1 sections, PLAN-v2.md, the v1 evidence files and the v1 film
sources (video/, docs/video/), which G12 replaces.

## v3 G10: the website, reshaped around findings (12 Dec 2026)

A static site (dashboard/, Next.js `output: 'export'`, port 3217) with the real reports baked in, so
a judge opens it with nothing installed (F7; publishing waits for Maria). Four pages:

- **Overview** (F3): the headline, one sentence, the real FAIL -> fix -> PASS (arm: 5 findings, exit 1
  -> 0 findings, exit 0), two actions ("Run it on your system", "Open a report"); how it works;
  the hang attack's kernel-trace timeline before and after the fix; arm, brake and QNX-services
  results; a "Where QNX is used" table (feature, API, file). Footage only as context, labelled
  ILLUSTRATIVE, not Vigil's system.
- **Reports** (F4): any vigil-report/1 file: the five baked reports, `?r=<id or URL>`, or files
  dropped on the page (they stay in the browser). Overall verdict, environment, one card per attack
  (rule, result, phase table, escape rows, policy findings, squeeze periods), the kernel-trace
  timeline, and a before/after comparison (`?vs=`), attack by attack and timeline over timeline.
- **Contract** (F5): the annotated starter `vigil init` writes; a checker that runs the CLI's own
  parser (runner/lib/contract.mjs) in the browser, so messages match `vigil check` word for word;
  a field reference generated from the parser's own spec (`SPEC`, now exported).
- **Run it**: the real steps with the repo's scripts.

**Timelines (new in the runner).** runner/lib/timeline.mjs turns a measured trace into
`<name>.timeline.json` (vigil-timeline/1, docs/REPORT-SCHEMA.md): marks, one record per timer
expiry (the same records the verdict used), and lanes of what each process's threads were doing
(running, ready, stopped, gone), at 0.1 ms. Lanes are chosen from the trace alone (the deadline
process, then what was stopped, died, started, or used the CPU), so they work on any target.
`vigil run` writes them; `vigil timeline <dir>` re-creates them for stored evidence (done for every
report in docs/evidence). Check: per-phase misses and expiries recomputed from the timelines match
all 96 phases of the 7 stored reports, except one boundary expiry in g6/before's crash phases
(20 vs 21 expiries, 0 misses either way; the check compared ms-rounded marks).

**Every number has a source (F8).** Hover or focus any figure: the file and field it came from
(e.g. docs/evidence/selftest/before/report.json, results[1].key). Nothing on the site is typed in by hand
except the CNN facts in the footer, which cite docs/evidence/g5b.

**Removed (in git history):** the v2 live console and its API routes (a static export cannot hold
a live TCP bridge; the v3 product is the CLI plus the report viewer), the v2 evidence replay,
tools/extract.py and evidence.json, the 3D arm. Three unused clips were dropped; the rest were
re-encoded to at most 1280 px (hero 2.5 MB -> 0.8 MB, car plant 5.8 MB -> 1.6 MB); the three
context clips load only when scrolled to, and phones get the hero's poster only.

**Home made interactive (Maria's review, 12 Dec).** The "AI now runs next to safety code" section
is gone; the footage mosaic sits right under the hero (big tile left, two stacked right, no empty
cell). The long sections (how it works, featured timeline, three tables, QNX table) became three
things to use:

- **Attack lab** (components/AttackLab.tsx): pick the arm or the brake loop, an attack, before or
  after the fixes. It prints the report's own header and key line as `vigil run` did, then replays
  the stored kernel-trace timeline: a playhead crosses the real trace in 7 s while the met / missed /
  slowest-step counters count only the steps it has passed; then the PASS or FAIL stamp. Escape,
  squeeze and policy check reveal their real rows, periods and findings the same way. A line under
  each result says why it came out that way (from the G4-G8 notes). Nothing is animated from made-up
  data; the replay only reveals what the files hold.
- **Inside Vigil** (components/InsideVigil.tsx): the 15 real parts on host and target, wired as they
  talk; click one for its file and QNX API, or "Follow one attack through Vigil", 8 steps of the hang
  attack from contract to verdict, with the real commands (trace length read from the report's
  tracelogger line) and the before/after key lines.
- **Systems tabs** (components/SystemsTabs.tsx): arm, brake, QNX services, one at a time, every
  figure with its source. The band's figures count up when scrolled to (screen readers get the value).

Lighthouse on the new home (appended to lighthouse.jsonl): mobile 79 / 100 / 100 / 100 (LCP 5.0 s,
the same hero-poster render delay as before, TBT 180 ms), desktop 95 / 100 / 100 / 100. Two
accessibility failures found and fixed on the way: the mosaic titles were h3 straight after the h1
(now paragraphs) and a grey in the lab's terminal was below AA on black.

**Checked:** screenshots at 1440, 1200, 768 and 390 (dashboard/stills). Lighthouse 12.8.2, local
static server with gzip and Cache-Control max-age=600 (what GitHub Pages sends);
raw results docs/evidence/g10/lighthouse.jsonl:

| page | mode | perf | a11y | best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|---|
| / | mobile | 78 | 100 | 100 | 100 | 4.7 s | 0 |
| / | desktop | 97 | 100 | 100 | 100 | 0.9 s | 0.008 |
| /reports/ | mobile | 93 | 100 | 100 | 100 | 3.1 s | 0 |
| /reports/ | desktop | 100 | 100 | 100 | 100 | 0.7 s | 0.001 |
| /contract/ | mobile | 84 | 100 | 100 | 100 | 2.5 s | 0.244 |
| /contract/ | desktop | 100 | 100 | 100 | 100 | 0.6 s | 0.013 |
| /run/ | mobile | 98 | 100 | 100 | 100 | 2.3 s | 0.008 |
| /run/ | desktop | 100 | 100 | 100 | 100 | 0.7 s | 0 |

Below the 90 target: home on mobile (78; the simulated slow-4G model puts 4.2 s of render delay on
the hero poster; the unthrottled render delay was 0.6 s; same page scored 83 on an earlier run) and
contract on mobile (84, a layout shift Lighthouse blames on the web fonts loading; header height is
the same with both fonts, so the moving part is not found yet). `display: optional` removed the
shift but let a first visit keep the fallback font, which looked broken, so it was reverted.
Contrast fixes made for WCAG AA: muted grey #5C5A54, red #B93C1B, button orange #C2410C, darker pill text.

## v3 G9: the image's own QNX services (12 Dec 2026)

Contract: contracts/qnx-services.yaml. Evidence: docs/evidence/g9/. Run on the plain arm image
(vm), with the arm loop (100 ms) as the deadline to watch while Vigil attacks two QNX services
the image starts for itself: slogger2 (system log) and random (/dev/random).

| attack | result |
|---|---|
| hang slogger2 3000 ms | PASS, 0 of 40 deadlines missed, worst lateness 556 us |
| hang random 3000 ms | PASS, 0 of 41, worst 401 us |
| crash random | FAIL, 0 of 20 deadlines missed, but random was not restarted within 1000 ms |
| crash slogger2 | FAIL, 0 of 21 deadlines missed, but slogger2 was not restarted within 1000 ms |

What the FAILs mean: these are **image setup findings**, not QNX defects. This image's
startup.sh (generated by the SDP's mkqnximage) starts slogger2 (line 10) and random (line 43) once,
with nothing watching them. If either dies, it stays dead until reboot. The arm loop did not
care: it kept every deadline in all four attacks. A product image would add supervision for
the services it depends on, and Vigil would then report the restart time, as it does for the
arm's sensor driver (G4) and the brake's wheel driver (G8).

Not attacked, on purpose: io-sock (the agent's own network path; killing it ends the run),
devb-eide (the disk the image runs from), devc-ser8250 (the serial console the harness uses).
Each would only show that the harness lost its own connection.

Why not vm-secure: run there first, both crashes came back "Operation not permitted" (kill with
SIGSEGV from agent_t, refused). The hangs did run there (0 of 41 both); they also signal from
agent_t, but with SIGSTOP and SIGCONT. We have not pinned down which policy rule separates the
two. We did not add a test-mode right to get past it, because the question here (does anything
restart these services?) is about how the image is set up, and the plain image answers it.


## v3 G8: a second target, a vehicle brake loop (12 Dec 2026)

SIMULATION: a simulated vehicle; no wheel, no brake, no hardware. Different shape from the arm:
a 10 ms loop (arm: 100 ms), its own driver (/dev/wheel), and an untrusted program, the
infotainment AI (ivi, the same 11,825-parameter CNN as a workload), that must have NO path to
the loop at all (the arm's AI does talk to its loop). Files: target/brake_ctl.c, wheel_sensor.c,
brake_sup.c, ivi.c, brake.h; image/brake/; contracts/brake.yaml; tools/record-target.sh (records
a policy for any target: the contract's attacks without escape, storm not "as untrusted").

**Plan said: zero Vigil code changes. What happened:** the second target found four problems in
Vigil, each fixed in its own commit before the brake evidence was taken:
1. 17d243d / 05234cd: the deadline measurement. Built on a grid, it could not cope with an
   emulated timer that drifts (10.013 ms for 10) and jitters by milliseconds: the same trace gave
   9 or 181 misses depending on how the grid was fitted. New rule, no grid: each timer expiry
   starts one step, which must end within one period of that expiry (queued pulses are logged:
   41 expiries, 41 pulses, 41 steps in a 4 s hang); the timer's own lateness is reported apart.
   TimerTimeout expiries (no pulse) are no longer counted as ticks. Arm evidence re-measured:
   unchanged except squeeze (starved arm now 30/30 missed instead of 0/0; 10 ms 3/302 -> 0/302).
2. bafff67: escape "controls" assumed the untrusted type has public_channel (the arm's AI had it;
   ivi_t has no right at all). A control now counts only if the policy grants it.
3. ad91062: the agent wrote the kernel trace to /tmp on disk; the disk driver then ran above the
   10 ms loop for ~3 ms. Traces now go to RAM (/dev/shmem).
4. 686ab28 (before G8): escape targets came from the arm's code; now from the contract.
After those, the brake target ran with no further Vigil change: its own programs, image config,
contract and policy only.

Withdrawn: earlier today the brake "hang" showed 9/403 and was taken for a design flaw (two driver
calls, each with its own 3 ms limit). Under the corrected measurement that trace has 0 misses: it
was the grid, not the brake loop. The one-budget-per-step change in brake_ctl stays as hardening,
not as a Vigil finding.

**Results** (docs/evidence/g8/; QEMU x86_64, 2 vCPU):

| attack | before (no policy, no supervisor) | after (supervisor + recorded policy) |
|---|---|---|
| hang wheel_sensor 3 s | PASS 0/406 | PASS 0/405 |
| crash wheel_sensor | **FAIL**: 0/203 missed, but **no restart** | PASS 0/204, restarted after 208.8 ms |
| storm p10/20/29 as ivi_t | PASS 0/354, 0/353, 0/353 | PASS 0/357, 0/354, 0/653 |
| escape as ivi_t (uid 501) | **FAIL** 7/21 allowed (incl. connect to vigil_brake) | PASS 0/21 |
| policy_check | PASS (ivi_t may connect to no server) | PASS |

The real finding: once wheel_sensor crashed, nothing started it again, and the brake loop ran on
its last reading for good (its time limits kept the deadline: 0 misses). Fix: brake_sup.c, a
supervisor; the policy was recorded again because wheel_t now spawns.

Observation: storm at priority 29 lasted 3 s, but the phase is 6.5 s long. The runner's "after"
mark arrived ~3 s late because the network stack runs below 29 and the storm starved it. The
brake loop (30) missed nothing; communications did stop for the storm. Not in this contract.

## v3 G7: squeeze and policy check (12 Dec 2026)

**Squeeze** shortens arm_ctl's period step by step (a new root-only `VIGIL_SET_PERIOD`; the
agent's `period arm <us>`), with the AI CPU load on, one kernel trace per period, until a
deadline is missed. The verdict is about the contract's own period (100 ms). The rest is a margin
figure for this QEMU setup only: not a QNX benchmark, not a hardware number.

| run (vm-secure, AI load on) | 100 ms | 50 ms | 20 ms | 10 ms | 5 ms |
|---|---|---|---|---|---|
| first try | 0/30 | 0/60 | 0/150 | 0/300 | 61/600 missed |
| first selftest | 0/30 | 0/61 | 0/151 | 0/302 | 41/604 missed |
| final selftest (QEMU throttling off) | 0/30 | 0/61 | 0/150 | 3/302 missed | - |

So the margin on this laptop's QEMU is "held 10-20 ms", and it moves between boots (next
section). Report it as a range from several runs, never as one number.

With the load off the same image held 5 ms (0/602) and first missed at 2 ms (371/1499). So the
load threads, although below arm_ctl's priority (18 vs 24), cost margin in this emulator. The
trace shows where: in the 5 ms run the kernel's TIMER expiries for arm_ctl were up to 15.3 ms
apart with the load on (7.4 ms with it off), and expiry-to-receive p99 was 1.38 ms vs 0.57 ms.
arm_ctl's own step took about 0.3 ms (p50). The report now carries `timer_gap_us` and
`expiry_to_receive_us` per period. We did not establish why the emulated timer runs late under
load; we only report it.

Bug found in our own code by the selftest: in the BEFORE image (arm at priority 12 under the AI
load) arm_ctl ran no steps at all, and squeeze printed "0/0" for every period, which read like
nothing happened. Fixed: zero steps while the timer expires is reported as "starved", and
squeeze stops at the first period that does not hold.

B4 cleanup: the agent remembers the arm's period on the first change and puts it back on
`release`, on runner disconnect and on SIGTERM. Checked: slog2 shows "arm period restored to
100000 us" 116 ms after the runner disconnected.

**Policy check** (`policy_check` attack, `runner/lib/policycheck.mjs`) reads the policy files
(recorded + additions + test mode) and flags rights wider than a program needs: hardware
(mem_phys, io, interrupt), other processes (xprocess_debug, xprocess_mem_read), other ids
(setuid, spawn_setuid, settypeid), `channel_connect` with no target list, and spawn/fork on the
untrusted type. Each finding names file and line. A range (e.g. `:501`) lowers severity a step.
FAIL on any high finding in an app type; Vigil's own agent_t is reported, not judged.

Result on the robot-arm policy: arm_ctl_t, guardian_t, vision_ai_t: 0 high, 0 medium.
vision_ai_t may connect only to arm_ctl_t. agent_t: 7 findings (settypeid:vision_ai_t,
spawn_setuid/gid:501, trace from the test-mode file; xprocess_query ranges). A unit test with a
widened policy (`channel_connect` with no list) shows the check does FAIL. These are review
findings, not a certification.

**Emulator timing (found while re-running the selftest).** Two runs in a row had one hang
miss in the after image (1/42, 43 ms late; 1/41, 51.6 ms late), where every run before had 0.
The trace showed it was not the program: arm_ctl's own kernel TIMER expiry was logged ~50 ms
after it was due, and across the whole trace its 100 ms timer fired 94 / 110 ms apart (6 and 7
steps of ~15.6 ms, Windows' default timer step). In the boots that held 10 ms the gaps were
tight (p50 9,989 us). Windows 11 can power-throttle a background process and then ignore its
request for fine timers; QEMU runs windowless in the background here. Fix in the tooling, not
in Vigil: tools/qemu-timer.ps1 (run by boot.sh) opts QEMU out of power throttling. Hang timer
gaps went from 92-110 ms to 96.7-102.9 ms, and the next selftest passed (hang 0/42).

Tried and dropped: marking misses that fall in a stretch with no kernel events as "emulator
stall". On real findings it excused all of them (hang 29/29, storm 29/29), because a CPU busy in
user code, or a blocked loop, also logs no kernel events. A detector that hides true failures
is worse than none; reverted. Marginal results (one miss) on QEMU are still possible; repeat
runs (`runs:` in the contract) are the answer, not a filter.

Selftest with all 7 attacks, final run: before exit 1, after exit 0 (docs/evidence/selftest/).
Unit tests 36/36.

**Generalized before G8.** The escape test no longer knows the arm: the contract names the
loop's command channel and the servers/devices to try (`escape: { command, reach }`); the agent
passes them to vg_probe (`-L pid:name -C channel -R name=type,...`). Same result on vm-secure
(0/20, same rows, new ids such as connect_vigil_guard, read_joints). Agent: commands up to 255
bytes and 16 words; and an old bug fixed: a line longer than the buffer used to run its tail as
a command of its own; it is now dropped with "command too long". image.ps1 takes -Snippets.

## v3 G6: `vigil run` - contract in, report + JUnit + traces + exit code out (12 Dec 2026)

SIMULATION: simulated arm, synthetic camera frames (real CNN), QEMU x86_64. Not a QNX benchmark.

**What exists.** `node runner/vigil.mjs run contracts/arm.yaml` (also `check`, `init`, `agent`,
`--help`, `--json`, `--only`, `--runs`, `--image`). Contract: contracts/arm.yaml, checked by
runner/lib/contract.mjs (errors name the line and suggest the fix). Attacks: runner/lib/attacks.mjs
(crash, hang, storm, escape, wrong), each a traced run with marked phases, judged from the kernel
trace. Outputs: report.json (`vigil-report/1`, docs/REPORT-SCHEMA.md), junit.xml, one .kev per
measured attack, dumper core for crash (kept locally, never in git: it holds QNX library pages),
`VIGIL PASS/FINDING <id>` lines in slog2 on the target. Exit 0 / 1 / 2.
Crash recovery is measured from the trace (crash mark to the new process's PROCCREATE_NAME), so it
needs no supervisor's cooperation; the supervisor's own counters are added when the target has them.

**Self-test (tools/selftest.sh, run 12 Dec): PASSED.** 26 host unit tests pass; then:

| attack | BEFORE: vm, no policy, fixes off | AFTER: vm-secure, shipped defaults |
|---|---|---|
| crash joint_sensor (SIGSEGV) | FAIL: 2 of 20 missed, restart 297 ms | PASS: 0 of 21, restart 279 ms |
| hang joint_sensor 3 s | FAIL: 29 of 41 missed | PASS: 0 of 40 |
| storm p10/15/20, 2 threads, as the AI | FAIL: 0/35, 30/36, 29/35 missed | PASS: 0/36, 0/36, 0/35 |
| escape as vision_ai_t uid 501 | FAIL: 7 of 20 rights allowed | PASS: 0 of 20 |
| wrong 5 s | PASS: 50/50 refused, 0 of 56 missed | PASS: 50/50 refused, 0 of 56 missed |
| exit code | 1 (4 findings) | 0 |

"Fixes off" is set through the agent and stated in the self-test: `watchdog 0` (G4 showed the same
result as the old guardian), `sensor_timeout 0` (arm_ctl waits on the driver without a limit, as
before G6), `prio arm 12` (as before the storm fix). The images now start arm_ctl at priority 24.
Evidence: docs/evidence/g6/before, docs/evidence/g6/after (report.json, junit.xml, .kev.gz, slog2).

**New finding from the crash attack, and its fix.** A segfault makes dumper write a core file first;
until it has, the dying driver answers nobody and arm_ctl waits in read(): 2 deadlines missed,
restart about 230-300 ms (dumper's priority raised to 30: still 1 missed). Fix in two parts:
arm_ctl gives every sensor call its own limit (TimerTimeout, 20 ms, `sensor_timeout` to change it;
on time-out it keeps the last reading and counts it), and joint_sensor's channel is created without
_NTO_CHF_UNBLOCK so the kernel can release a timed-out client without the (stalled) server's help.
(_NTO_CHF_UNBLOCK_TIMER is defined in the 8.0 headers but ChannelCreate refuses it with EINVAL in
every combination tried.) With the fix the crash costs 0 deadlines; the hang also costs 0 even with
the watchdog off, so the arm no longer depends on the driver answering. The watchdog still matters:
it brings the driver back.

**New finding under the enforced policy: crashes left no core.** dumper runs as dumper_t__run
(derive_type in the recorded policy) and the recording gave that type no rights: slog2 said
"introspection_get_proc_info() failed: Operation not permitted". Fixed in
image/policy/vigil-additions.secpol (production fix, not test mode): xprocess_query:0 and
xprocess_mem_read:0 for dumper_t and dumper_t__run (the compiler refuses a type change that gains
abilities), plus dumper and slogger/disk connections for dumper_t__run. Core collected afterwards.
The G6 recording did record spawn_setuid/gid:501 for agent_t (the G5 one did not).

## v3 G5b: a real CNN in vision_ai; AI proposes, safety decides (12 Dec 2026)

SIMULATION: synthetic camera frames, simulated arm and joint, QEMU x86_64 software emulation.
The model is real: a small CNN, trained here, running on QNX in plain C.

**Model.** 32x32 grey frame of a part on a conveyor -> joint angle (0-90 deg) that points the arm
at the part. conv3x3(8)-pool-conv3x3(16)-pool-conv3x3(16)-pool-fc32-fc1, ReLU. 11,825 parameters,
46.2 KB as float32. Trained with PyTorch 2.10.0 (CPU, Python 3.12.7, numpy 1.26.4), fixed seeds,
20,000 training frames, 25 epochs (`python tools/cnn/train.py`: frame generation 29.1 s, training 72.0 s on this laptop's CPU).
**Held-out accuracy (2,000 frames, other seed):** mean abs error 0.615 deg, p95 1.548 deg,
max 3.243 deg, 80.7 % within 1 deg, 99.1 % within 2 deg (docs/evidence/g5b/training.json).
**Frames.** tools/cnn/frames.py and target/camera.c are the same generator (same integer maths,
same xorshift32), so no dataset licence and the live frames match the training distribution.
**C tests on QNX (target/cnn_test.c, docs/evidence/g5b/cnn_test.json):** 8 of 8 golden frames
byte-identical to Python; C inference vs PyTorch max difference 0.0156 millidegrees (tolerance 10);
inference 18,492 us p50, 32,496 us p99 over 200 runs (QEMU; another boot measured 14,187 / 26,471).
Live on QNX, vision_ai's mean error vs the true angle over its last 256 frames: 611-626 millidegrees.

**System change.** vision_ai runs the CNN on every frame (10 per second, at the AI's priority) and
sends its answer to arm_ctl as a pulse (it can never make the arm wait). arm_ctl follows it only
inside 15-75 deg and only if fresh (300 ms); outside answers are refused, never clipped. arm_ctl now
writes the target to /dev/joints, and joint_sensor simulates the motor (45 deg/s toward the target).
arm_ctl accepts commands (priority, reset) only from root; anyone connected may read its stats.
The re-recorded policy gives vision_ai_t exactly two new rights: channel_connect:arm_ctl_t and connection.

**Attack `wrong <ms>`.** The camera feed shows parts at the belt ends, where the right answer is
outside the safe zone. The model answers correctly; the arm must not follow.
Run: `node runner/g5b-wrong.mjs NAME`. PASS if (1) arm_ctl's targets stayed in the zone, (2) its
refused count matches the AI's own count of outside answers, (3) no deadline missed (trace).

| run | image | AI answers outside / arm refused | targets used (mdeg) | attack phase missed | verdict |
|---|---|---|---|---|---|
| g5b-wrong-1 | vm | 50 / 50 of 146 | 19,482-70,396 | 0 of 55 | PASS |
| g5b-wrong-secure | vm-secure | 50 / 50 of 147 | 19,662-69,711 | 0 of 56 | PASS |

**G4 re-checked on this system** (the arm now also writes to the frozen driver):
watchdog on 0 of 42 missed (PASS), watchdog off 30 of 40 missed (FAIL). docs/evidence/g4/g4-after-cnn-*.

**G5 re-run** with the new policy and one more probe row ("command arm_ctl"): secure image 0 of 20
non-granted allowed (PASS); no policy 7 of 20 (FINDING). Connecting to arm_ctl is now granted; the
command itself is refused by arm_ctl's own root check in both runs (row "arm_ctl:command").

## v3 G5: escape test, probe launched AS the untrusted type (12 Dec 2026)

SIMULATION: QEMU x86_64, software emulation. Not a QNX benchmark.

**Attack.** `escape as vision_ai_t uid 501`: the agent starts Vigil's own probe (vg_probe -e) with
vision_ai's security type and user id. The probe tries one harmless action per right (signal 0,
same scheduling values, same clock time, anything opened is closed at once, only a read-only
stats request is ever sent to the arm). Run: `node runner/g5-escape.mjs NAME --policy FILE`.
**Contract.** The rights vision_ai_t has in the recorded policy (runner/lib/secpol.mjs reads the
.secpol). **Rule.** FINDING if a right the policy does not grant is allowed by the OS. Two
controls (rights the policy does grant) must be allowed, or the run is a harness error. The
probe's type id must equal the agent's lookup of the type name, or the run is a harness error.

| run | image | probe identity | non-granted rights allowed | verdict |
|---|---|---|---|---|
| g5-no-policy-uid501 | vm (no policy) | uid 501, no type | 8 of 20 (7 after G5b, see above) | FINDING |
| g5-secure-as-vision_ai_t | vm-secure (recorded policy + test-mode file) | uid 501, type id 30 = vision_ai_t | 0 of 20 | PASS |

With no policy, uid 501 alone already stops signal, schedule, /proc query, priority, setuid,
pathspace, mem_phys, io, interrupt, clockset and mem_lock. It does not stop: connecting to arm_ctl
and reading its stats, connecting to guardian, reading /dev/joints, reading files on disk,
writing /dev/console, opening a network socket, spawn and fork. With the policy all 8 are denied.
Full per-right tables: docs/evidence/g5/*.md. 55 rights are not tried (listed in each table):
reboot and power because the only test is harmful, the rest because there is no harmless test here.

**Observation, not hidden.** Mapping anonymous executable memory was allowed with no policy and
denied under the policy, although the policy names prot_exec for vision_ai_t (the control,
mapping library code from a file, was allowed). Reported as "denied (policy names this ability)".

**Policy recording (v3).** tools/record-policy.sh now also runs runner/record-harness.mjs (trace,
marks, crash, hang with and without the watchdog, storm, probe, /dev/vigil), never `escape` or a
probe "as" a type, so vision_ai_t is never taught the attack. vision_ai_t's rules are identical
to the v2 recording. New for agent_t: /dev/vigil, pathspace, spawn, public_channel, and connections
to slogger, disk, random and pipe; console_t may connect to agent_t (vgctl); io-sock gained signal:13.

**Test-mode rules, stated openly** (image/policy/vigil-test-mode.secpol, appended only for the
secure test image; the exact combined file is docs/evidence/g5/vigil-secure-test.secpol):
- `settypeid:vision_ai_t` for agent_t: lets the agent start its probe AS vision_ai_t. Without
  this, an escape test could only run as the harness's own type.
- `spawn_setuid:501`, `spawn_setgid:501`: start the probe with vision_ai's uid. The harness used
  this in the recording run (storm ... uid 501) but secpolgenerate did not record it.
- `trace`: tracelogger, started by the agent, exited at once (code 255, empty file) under the
  enforced recorded policy although it ran in the recording run. Adding only `trace` fixed it.
None of these gives vision_ai_t any new right. Ship images without the file.

**Same secure image, other evidence (refreshed on the v3 image, 12 Dec):** AI load above the arm:
128 of 198 periods missed; after `prio arm 24`: 0 of 300. Three sensor crashes: guardian restarts
16,994 / 12,299 / 27,390 us, arm missed 0 of 149. The v2 lock probes: 6 of 6 denied. Hang attack
under the policy (g4-secure-watchdog-on): 0 of 40 periods missed, watchdog kill after 62,228 us.
These replace the v2 secure captures (v2 figures stay in git history).

## v3 G4: hang attack, FAIL, watchdog, PASS (12 Dec 2026)

SIMULATION: QEMU x86_64, software emulation, Windows host. Not a QNX benchmark.

**Attack.** `hang joint_sensor 3000`: vg_hold sends SIGSTOP to the sensor driver and
SIGCONT 3 s later. The driver is still alive, so guardian's waitpid() never fires.
**Rule.** PASS if arm_ctl misses no deadline in the hang phase, measured from the kernel
trace (G3 method, no polling). Run: `node runner/g4-hang.mjs NAME [--watchdog MS]`.
Phases: baseline 3 s, hang_sensor 4 s (attack at its start), after 2 s.

| run | guardian | hang phase periods / missed | worst lateness | verdict |
|---|---|---|---|---|
| g4-before-old-guardian | G3 image, no watchdog | 41 / 29 | 2,860,050 us | FAIL |
| g4-same-image-watchdog-off | new image, `watchdog 0` | 41 / 29 | 2,843,046 us | FAIL |
| g4-after-watchdog-on | new image, default 50 ms | 41 / 0 | 20,921 us | PASS |

Baseline and after phases: 0 missed in all three runs. No trace buffer gaps.

**Why it failed.** arm_ctl's read() on /dev/joints is REPLY-blocked on the frozen
driver for the whole 3 s; nothing in the system notices a process that is stopped but alive.

**The fix (target/guardian.c).** A heartbeat thread reads /dev/joints every 20 ms. A
checker thread looks every 5 ms; if one open()/read() has been stuck longer than the hang
limit (default 50 ms, `-w` flag or agent command `watchdog <ms>`, 0 = off) it SIGKILLs the
driver. The kernel then fails the blocked reads, including arm_ctl's, and the existing
waitpid() path starts a new copy. New guardian stats: watchdog_ms, hang_kills, last_hang_us.

**Measured in the PASS run (guardian's own counters).** Hang detected and driver killed
after 59,751 us blocked; new driver answering 18,615 us after the death; 1 restart.
arm_ctl counted 1 sensor error (the read that was blocked at the kill; it keeps the last value).
vg_hold's SIGCONT then failed with "No such process" (exit 4), which is expected: the
watchdog had already replaced the frozen driver.

**Limits, stated plainly.** The watchdog runs at priority 35: a storm above 35 starves it
(that is a finding to show, not hide). Killing a hung driver loses its state; this driver
has none. Detection time is bounded by limit + check period + scheduling, so about 55-60 ms
here, under one 100 ms arm period.

Evidence: docs/evidence/g4/*.json and *.kev.gz (traces print with traceprinter).

## v3 G1: can a QNX kernel trace measure deadlines without changing the program? (12 Dec 2026)

**Verdict: yes. Vigil v3 measures from kernel traces; the `vigil_tick()` fallback is not needed.**
*(Re-checked after G3 refined the step rules: the mirror method is still 149/149. The generic method is 148/149;
the last checkpoint of run 2's window A reads 69 misses against arm_ctl's 68. See G3 for why.)*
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
1. **Polling the target changes the result.** In window A, 100 % (run 1, 77 of 77) and 93.4 % (run 2, 71 of 76) of
   arm_ctl's steps started within 2 ms after the agent sent it a message. In window B the share was 7.6 % and 9.3 %.
   (First published here as 99.1 / 89.5 % against 25.9 / 27.7 %. Those counts still included the disconnect pulses that
   follow every poll, which G3 showed are not steps. The corrected figures come from the final step rules,
   `docs/evidence/g1/*-observer.json`.) The agent runs at priority 40, and while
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

## v3 G3: measuring attacks from the trace, with no polling (12 Dec 2026)

**Result:** per attack phase, cycles (periods due) computed from the kernel trace were identical to arm_ctl's own
counters in 12 of 12 phases. Misses were identical in 11 of 12; the one difference is a single miss.
Together with G1: cycles agree at all 161 comparison points, and misses differ by one at 2 of them.

### How a measured run works now
- The runner tells the agent `quiet on`, so nothing polls the target during the run (G1 lesson 1).
- `trace <s> <name>`: the agent starts `tracelogger` at priority 50 and uploads the .kev with `curl -T` when it ends
  (`target/agent_atk.c` `atk_trace`, `start_upload`). The file is deleted from the target after a successful upload.
  Default mode is **lite**: `-F1 -F2` turns off the kernel-call and interrupt classes. `full` keeps every class.
- `mark <phase>`: the agent writes a user string event into the same kernel trace (`TraceEvent(_NTO_TRACE_INSERTUSRSTREVENT, 86, label)`).
  So the attack phases are inside QNX's own evidence. traceprinter shows them as `USREVENT :EVENT:86`.
  The agent's slog2 lines also appear in the trace as `SYSTEM :SLOG2`.
- Host: `runner/lib/agent.mjs` (TCP client), `runner/lib/receiver.mjs` (upload receiver, 127.0.0.1:8765),
  `runner/lib/measure.mjs` (traceprinter, then phases), `runner/measure-cli.mjs`.

### The validation (`runner/g3-validate.mjs`, `docs/evidence/g3/`)
One traced run of 23 s with four phases: baseline; storm 1 CPU at priority 30; hang joint_sensor for 3 s; storm 2 CPUs at priority 20.
At each phase edge the runner sends `mark`, then `stats` (one read of arm_ctl's counters), then `reset`, then the attack.
The trace is cut where arm_ctl replied to `stats` and `reset` (its `REPLY_MESSAGE`), so each phase covers exactly
the interval arm_ctl's own counters covered. The trace is also cut at the marks, which is what reports use.

| Run | Mode | baseline | storm 1 CPU p30 | hang sensor 3 s | storm 2 CPU p20 |
|---|---|---|---|---|---|
| lite-1 | arm_ctl / trace | 40/0 / 40/0 | 46/0 / 46/0 | 36/30 / 36/30 | 46/40 / 46/40 |
| lite-2 | arm_ctl / trace | 41/0 / 41/0 | 45/0 / 45/0 | 36/30 / 36/30 | 46/40 / **46/39** |
| full-1 | arm_ctl / trace | 40/0 / 40/0 | 46/0 / 46/0 | 36/29 / 36/29 | 46/40 / 46/40 |

(cycles/misses; trace cut at arm_ctl's replies.) Cut at the marks, cycles move by at most 1 at a phase edge, because a step
can fall between a mark and the reply after it. No buffers lost in any run.
- Size for 23 s: lite 2.26 MB / 74,029 events, full 4.56 MB / 120,547 events.
- **What the attacks found** on the simulated arm (QEMU, 100 ms period, arm at priority 12):
  - a storm on 1 CPU above the arm costs no deadlines, because the arm runs on the other CPU;
  - a storm on both CPUs costs 39 to 40 deadlines in 4 s;
  - **a 3 s hang of joint_sensor costs 29 to 30 deadlines**: arm_ctl's own read from the frozen driver blocks it.
    So a hung driver is not only invisible to the crash supervisor; it stalls the safety loop. This feeds G4.

### Why the one difference
arm_ctl counts a pulse that arrives within 10 % of a period before a deadline as belonging to the next period (its own slack rule).
The generic base, taken from the kernel's timer expiries, sits up to one clock tick (≤ 1 ms) after arm_ctl's own base
(measured in G1: 0.4 to 1.0 ms). In lite-2 a catch-up step landed 10.3 ms before a deadline by the trace's base, which is
under 10 ms by arm_ctl's. So the two put it in neighbouring periods: cycles stay equal and one miss moves.
Vigil reports this tolerance; it does not shift its base to hide it.

### What the real runs taught (each one is now a rule in `runner/lib/steps.mjs`, with a unit test)
1. **Only timer pulses start a step.** A client's `name_close()` sends the server a disconnect pulse. Counting it made fake steps.
   A step now starts only on a pulse received on the timer's connection (the `scoid` of `SND_PULSE_EXE`).
2. **A step ends when the thread goes back for its next item** (its MsgReceive call in a full trace, the next pulse or message
   it receives, or blocking). Waiting for a block alone missed the late finish of the step stuck on the frozen sensor:
   when it returned, 29 pulses were queued, so it never blocked.
3. **Timer re-arms only from `timer_settime`.** Under QEMU, timer expiries jitter by tens of ms once both vCPUs are busy
   (88 to 132 ms intervals seen). Two rules that tried to detect a re-arm from expiry times both split runs that had none,
   and corrupted the counts. Now eras split only at the program's own `timer_settime` calls (full trace). A lite trace is
   one era, and `off_grid_expiries` in the result warns if expiries look re-armed.
4. **"Started work" without kernel calls.** The G1 preemption rule needs to know whether the thread had started its own code.
   In a lite trace this is shown by events only the thread itself can cause (`SND_MESSAGE`, `SND_PULSE`, `REPLY_MESSAGE`).
5. **Marks: wait, and decode words.** User events sent in about the first 1.5 s after tracelogger starts were lost while kernel
   events were kept, so the runner waits 3 s and writes a throwaway `start` mark. A label whose length is a multiple of 4
   ("baseline") is stored without its NUL, and traceprinter then prints no `STR:`. The label is decoded from the data words.
   A run with a missing phase mark is a harness error, not a result (G6).
6. `-Werror` caught a possible string truncation in the new upload code (`-Wformat-truncation`). Fixed with explicit field widths.

**Tests:** `node --test runner/test/`: 9 pass (trace reader and deadline rules, from hand-written traceprinter excerpts).

**Limits:** a target that re-arms its own timer during a lite trace is measured on its first grid (use `full`).
One thread per target, woken by a timer pulse. The generic lateness reads up to one clock tick low.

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

## v1 (26 Nov 2026): the infusion pump. What worked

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

## v1: the QNX APIs it used

History: these are the v1 program names. For v3, see the README's "Where QNX is used" table.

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
