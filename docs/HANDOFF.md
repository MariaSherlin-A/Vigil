# Vigil: where to restart (written 26 Nov 2026, session paused at ~98% context)

## State: Goal 1 is ~90% done. Goals 2-4 (design, dashboard, docs) are combined and next.
Maria asked to run Goals 2-4 straight after Goal 1 without stopping. Pick the best design direction, note why, and she reviews at the end. Never push or publish.

## Environment (verified)
- SDP 8.0 is at D:\qnx800 (not C:). Windows Smart App Control has been switched OFF by Maria, which unblocked the QNX tools.
- **C: is FULL (about 200-400 MB free).** QEMU images live on D:\vigil-vm\{vm,vm-open,vm-secure}, linked in via junctions in the repo.
  Ask Maria to free space on C:. Keep all large output on D:.
- QEMU 11.1, software emulation (tcg), -smp 2. WHPX fails ("LAPIC Timer not supported"). Boots in about 10 s.
- Scripts: build.ps1 (qcc, -Werror, all 5 programs OK), image.ps1 [-SecPol no|open|secure -Policy file -Vm dir],
  run-qemu.ps1, tools/boot.sh [vmdir] (reboot and wait), tools/qcon.py (serial console on 4555), bridge/bridge.js (--capture NAME --script FILE), tools/summary.py.
- image.ps1 refuses to build while QEMU runs. Run `taskkill /F /IM qemu-system-x86_64.exe` first.

## Done, with real evidence (docs/evidence/*.jsonl, base image, no policy)
- Timing (dose period 100 ms; 10 ms is not provable on this laptop because the Windows host adds about 40 ms stalls, see the dose_ctl.c notes):
  load above the pump gives about 187 misses in 300 cycles; after the priority fix, 4 identical runs gave **3, 0, 0, 0** misses (run0 to run3; report all four, the cause of run0's stall is untested).
- Recovery: sensor killed 3 times; guardian restarted it in 11-16 ms; pump misses = 0.
- Lock (runtime abilities): before lockdown all 3 forbidden actions were allowed; after procmgr_ability deny+lock and setuid(501), all 3 were denied (EPERM).
- secpolgenerate (--secpol=open) recorded a real per-program policy (types guardian_t, dose_ctl_t, ward_sync_t, agent_t).
- Secure image (enforced policy, first recording): system boots and runs; timing 125 misses before the fix, then 0; recovery OK;
  raise_own_priority denied by the policy alone; signal/reschedule still ALLOWED because ward_sync ran as root (same uid).
  Those runs were overwritten; the files in docs/evidence/attempts/ are from interrupted or misconfigured runs. **Don't cite them.**

## BLOCKER (26 Nov, later session)
Smart App Control is back ON (VerifiedAndReputablePolicyState=1) and blocks mkqnx6fsimg/secpolcompile/qcc again.
Maria must switch it off (Windows Security > App & browser control > Smart App Control > Off). Then resume step 1 below.
docs/NOTES.md (step 3) is written.

## In progress when paused (resume HERE)
1. image/snippets/post_start.custom now starts ward_sync with STARTU_P(ward_sync_t,501), which means non-root under a policy.
   The old policy blocked that launch ("on: Operation not permitted"), so **re-record**:
   image.ps1 -SecPol open -Vm vm-open -> boot vm-open -> bridge normal.json -> `cat /dev/secpolgenerate/policy` via qcon
   -> clean it into D:\vigil-vm\policy.clean.txt (drop the echoed command line) -> image.ps1 -SecPol secure -Policy that file -Vm vm-secure
   -> capture lock-secure, timing-secure (scenarios/timing-short.json), recovery-secure. Expect all 3 probes denied.
   The last run was interrupted mid-way: check D:\vigil-vm\policy.clean.txt is complete (it should end with the mount_point comments), or just redo step 1.
2. Rebuild the base image (vm) once so it matches the final snippet; its behaviour is unchanged.
3. Write docs/NOTES.md: what works, stretch items, every QNX API with file and function
   (name_attach/name_open/MsgSend/MsgReceive/MsgReply, timer_create+SIGEV_PULSE_INIT, ClockCycles+qtime, pthread_setschedparam,
   resmgr_attach/iofunc/dispatch, posix_spawn/waitpid, procmgr_ability, SchedGet/SchedSet, /proc ctl devctl DCMD_PROC_INFO/TIDSTATUS,
   ConnectServerInfo, secpolgenerate/secpol, mkqnximage snippets START_P/STARTU_P).
4. Then Goals 2-4: design stills (3 directions, real data) -> Next.js dashboard -> README, QNX_EVIDENCE.md, MIT LICENSE, codelab, CHECKLIST.md, fresh-clone test.

## Rules that still apply
SIMULATION label everywhere; never benchmark QNX or compare it with Linux; no QNX SDK files, binaries or images in git; never invent numbers; no push or publish without Maria.
