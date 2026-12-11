#!/bin/bash
# Vigil: build the secure image (recorded policy enforced), boot it and record its evidence.
# Run tools/record-policy.sh first.
cd "$(dirname "$0")/.." || exit 1
set -e
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1 || true
sleep 2
powershell -NoProfile -ExecutionPolicy Bypass -File image.ps1 -SecPol secure -Policy "$(cygpath -m "$PWD/image/policy/vigil-recorded.secpol")" -Vm vm-secure
bash tools/boot.sh vm-secure | tail -8
node bridge/bridge.js --capture timing-secure --script bridge/scenarios/timing-short.json
node bridge/bridge.js --capture recovery-secure --script bridge/scenarios/recovery.json
node bridge/bridge.js --capture lock-secure --script bridge/scenarios/lock.json
for n in timing-secure recovery-secure lock-secure; do python tools/summary.py $n; done
