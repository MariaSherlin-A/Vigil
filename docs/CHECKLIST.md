# Vigil: submission checklist

Status as of 12 Dec 2026, end of G11. Done = done and checked · Open = not done · **Maria** = only Maria can do it.
Deadline: 15 Dec 2026, 2:00 PM ET = 16 Dec 00:30 IST. **Re-read the official rules page before submitting.**

## Hard requirements (fail one and nothing else counts)

| Item | Status | Where / note |
|---|---|---|
| Uses QNX 8.0, builds and runs on it | Done | 14 programs, `qcc -Werror` (docs/evidence/g11/build.txt); every report's environment block says QNX 8.0.0 |
| Build and run steps name SDP 8.0, QEMU x86_64, qcc | Done | README, "Build and run" |
| Description points to files, functions and output that prove QNX use | Done | README "Where QNX is used" (file:line links); docs/DEVPOST.md, "How I built it" |
| Open-source licence | Done | MIT, `LICENSE`. **Maria:** check that GitHub shows it in About after the push |
| What was built in the submission period | Done | NOTES.md, "What was built, and when" (first commit 26 Nov) |
| Public repo | Open, **Maria** | nothing pushed; push only on your word |
| Video under 3 min, public on YouTube, shows the real QEMU run, no copyrighted music | Open | G12: stills for your review first |
| Devpost form, category Developer Tooling & Host Tools | Open, **Maria** | text drafted in docs/DEVPOST.md |
| Codelab URL (bonus) | Open, **Maria** | `docs/codelab/README.md`, tested on QEMU in v1; paste its URL after the push |

## Rules we hold ourselves to

| Item | Status | Where |
|---|---|---|
| SIMULATION label everywhere | Done | README, QNX_EVIDENCE, NOTES, DEVPOST, every contract's `label`, the site's footer, `vigil --help` |
| No QNX benchmark, no OS comparison | Done | stated in README, QNX_EVIDENCE, report environment note |
| No invented numbers | Done | QNX_EVIDENCE maps each number to its file; the site shows each source on hover |
| No compliance claims | Done | README and DEVPOST limits: "certifies nothing" |
| No SDK files, binaries, images or licence key in git | Done | `.gitignore` (images, build/, *.core, captures); recheck `git ls-files` before the push |
| QNX services findings worded as image setup findings | Done | README, QNX_EVIDENCE, the g9 report |

## Section 10 gate (PLAN-v3.md)

| Row | Status | Proof |
|---|---|---|
| B1 resource manager + message passing | Done | target/agent_rm.c, target/vgctl.c |
| B2 builds clean, input limits, whitelist | Done | docs/evidence/g11/build.txt; agent.c `ok_name`, `num` |
| B3 tests | Done | 41 unit tests; cnn_test on QNX; tools/selftest.sh before exit 1, after exit 0 |
| B4 safe to run | Done | docs/evidence/g2/cleanup.txt |
| B5 contract validation | Done | runner/lib/contract.mjs, runner/test/contract.test.mjs |
| B6 CI outputs | Done | report.json (docs/REPORT-SCHEMA.md), junit.xml in every evidence folder |
| B7 numbers an engineer trusts | **Done** | environment block with image SHA-256. `--runs 5` report of the fixed arm (7/7 PASS each run, docs/evidence/b7/arm-after-x5). Overhead, trace on vs off: worst lateness median 3.4 ms off, 4.7 ms on, 0 misses (docs/evidence/b7/trace-overhead.json). Found and fixed a Vigil bug on the way (trace names over 31 characters) |
| B8 CNN engineering | Done | docs/evidence/g5b (training.json, cnn_test.json) |
| B9 readable architecture | Done | docs/ARCHITECTURE.md |
| B10 proof map | Done | README "Where QNX is used" |
| F1-F8 frontend | Done | NOTES G10 and G13. Lighthouse after the G13 font and poster fixes (docs/evidence/g13/lighthouse.jsonl), mobile, 3 runs: home 85-91, contract 96-97, reports 94-97, layout shift 0; desktop home 99, contract 100 |
| Fresh clone → README only → build → selftest → site | **Done** | G13, 13 Dec: every README step worked as written; selftest PASSED (before exit 1, after exit 0); `git ls-files` has no QNX binary, image, core or key (docs/evidence/g13) |

## Still to do

- G12: film. Stills first, for Maria's review, then narration and render. The v1 film sources in `video/` and `docs/video/` are replaced then.
