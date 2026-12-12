#!/bin/bash
# Vigil self-test (B3): the arm contract must FAIL before the fixes and PASS after them.
#
#   bash tools/selftest.sh            (images built first: image.ps1, tools/capture-secure.sh)
#
# 1. Host unit tests (node --test).
# 2. BEFORE: boot `vm` (no security policy) and put back the three settings the fixes changed,
#    each through the agent, said here openly:
#      watchdog 0          guardian's hang watchdog off (G4 showed: same result as the old guardian)
#      sensor_timeout 0    arm_ctl waits on the sensor driver without a limit (as before G6)
#      prio arm 12         arm_ctl below the AI (18), as before the storm fix
#    Run contracts/arm.yaml: expect exit 1 (findings).
# 3. AFTER: boot `vm-secure` (recorded policy enforced, fixes at their shipped defaults).
#    Run contracts/arm.yaml: expect exit 0.
# Reports go to docs/evidence/selftest/before and .../after (G6's first run: docs/evidence/g6).
cd "$(dirname "$0")/.." || exit 2
fail=0
note() { printf '\n== %s\n' "$*"; }

note "host unit tests"
(cd runner && node --test test/ 2>&1 | grep -E "^# (tests|pass|fail)") || fail=1

run_contract() {   # $1 = vm, $2 = out dir, $3 = expected exit code, rest = agent commands first
  local vm=$1 out=$2 want=$3; shift 3
  taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1; sleep 3
  bash tools/boot.sh "$vm" | tail -1
  for i in $(seq 1 30); do node runner/vigil.mjs agent status >/dev/null 2>&1 && break; sleep 2; done
  sleep 5                                       # let the arm and the CNN settle after boot
  for c in "$@"; do node runner/vigil.mjs agent "$c" | cut -c1-100; done
  rm -rf "$out"
  node runner/vigil.mjs run contracts/arm.yaml --out "$out" --image "$vm/output/disk-qemu"
  local got=$?
  if [ "$got" = "$want" ]; then echo "selftest: $vm exit $got (expected $want) OK"
  else echo "selftest: $vm exit $got, expected $want: FAILED"; fail=1; fi
}

note "BEFORE the fixes: vm, no policy, watchdog off, untimed sensor reads, arm priority 12"
run_contract vm docs/evidence/selftest/before 1 "watchdog 0" "sensor_timeout 0" "prio arm 12"

note "AFTER the fixes: vm-secure, recorded policy enforced, shipped defaults"
run_contract vm-secure docs/evidence/selftest/after 0

# Keep the repo small: compress the traces (traceprinter reads them after gunzip).
for d in docs/evidence/selftest/before docs/evidence/selftest/after; do gzip -9 -f "$d"/*.kev 2>/dev/null; done

note "selftest $([ $fail = 0 ] && echo PASSED || echo FAILED)"
exit $fail
