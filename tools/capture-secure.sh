#!/bin/bash
# Vigil: build the secure image (recorded policy enforced), boot it and record its evidence.
# Run tools/record-policy.sh first.
cd "$(dirname "$0")/.." || exit 1
set -e
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1 || true
sleep 2
# The secure image enforces the recorded policy, the additions Vigil found missing (production
# fixes, see that file) and the test-mode rules (test images only, see that file).
mkdir -p captures
cat image/policy/vigil-recorded.secpol image/policy/vigil-additions.secpol image/policy/vigil-test-mode.secpol > captures/vigil-secure-test.secpol
powershell -NoProfile -ExecutionPolicy Bypass -File image.ps1 -SecPol secure -Policy "$(cygpath -m "$PWD/captures/vigil-secure-test.secpol")" -Vm vm-secure
bash tools/boot.sh vm-secure | tail -8
node bridge/bridge.js --capture timing-secure --script bridge/scenarios/timing-short.json
node bridge/bridge.js --capture recovery-secure --script bridge/scenarios/recovery.json
node bridge/bridge.js --capture lock-secure --script bridge/scenarios/lock.json
for n in timing-secure recovery-secure lock-secure; do python tools/summary.py $n; done
# G5: the escape test, probe launched AS vision_ai_t with vision_ai's uid
node runner/g5-escape.mjs g5-secure-as-vision_ai_t --policy image/policy/vigil-recorded.secpol --as vision_ai_t --uid 501 || true
cp captures/vigil-secure-test.secpol docs/evidence/g5/
