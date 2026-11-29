# Vigil: submission checklist

Status as of 26 Nov 2026. ✓ = done and checked · ✗ = not done · **Maria** = only Maria can do it.
The rules facts come from qnx.devpost.com/rules (read 26 Nov). **Re-read the official page before submitting**, because this list is not a substitute for it.

## Rules and licence

| Item | Status | Where / note |
|---|---|---|
| Uses QNX (SDP 8.0) | ✓ | five programs in `target/`, image via mkqnximage |
| Track: Developer Tooling & Host Tools | ✓ | dashboard + bridge + evidence tooling |
| Codelab (bonus; one bonus prize per project) | ✓ draft | `docs/codelab/`; results in it are real runs |
| Simulation only, no high-risk use (licence §4.2.5) | ✓ | SIMULATION label: README, dashboard header and footer, every program's banner, LICENSE |
| No QNX performance claims or OS comparisons (§4.6(i)) | ✓ | stated in README, QNX_EVIDENCE.md, dashboard footer, codelab |
| No SDK files, QNX binaries or images in git (§4.6(g), §10) | ✓ | `.gitignore`; `git ls-files` checked: sources, captures, our policy text only |
| Licence key never shared | ✓ | none in repo (`*.qlic`, `license*.txt` ignored) |
| Not hosted in the cloud with QNX (§4.2.6) | ✓ | QNX runs only in local QEMU; the dashboard's replay mode has no QNX in it |
| Open-source licence | ✓ | MIT, `LICENSE`. **Maria:** put your name in the copyright line if you want it there |
| Every number traceable to a capture | ✓ | `docs/QNX_EVIDENCE.md` → `docs/evidence/*.jsonl` |

## Submission pieces

| Item | Status | Note |
|---|---|---|
| README with run steps | ✓ | `README.md` |
| Evidence write-up | ✓ | `docs/QNX_EVIDENCE.md` |
| API map for judges | ✓ | `docs/NOTES.md` |
| Screenshots | ✓ | `dashboard/stills/` (1440 and 390) |
| Fresh-clone test | ✓ | 26 Nov: clean clone on D: → `build.ps1` (5/5 ok) → `npm ci` + `npm run build` → Evidence and Policy tabs served from the clone's own files |
| Demo video | ✓ approved by Maria (29 Nov) | 2:47, 1080p60, subtitled + clean, -16 LUFS; script and number sources in `docs/video/SCRIPT.md`, stills in `docs/video/stills/`. upload `video/out/vigil-film-subtitled.mp4` |
| Public repo | ✗ **Maria** | nothing is pushed yet; push only on your word |
| Devpost form, description, video upload | ✗ **Maria** | video must be public on YouTube; under 3 min ✓, no copyrighted music ✓, no other companies' logos ✓ |
| Submit 3 days early (target 13 Dec) | ✗ | deadline 15 Dec 2026, 2:00 PM ET |

## Known limits (already disclosed in README and QNX_EVIDENCE.md)
- 100 ms dosing period, because the emulator on a Windows host stalls for tens of milliseconds.
- Timing run 0 had 3 misses after the fix. Its cause wasn't investigated.
- The enforced policy blocks pipes in the console shell.
