#!/bin/bash
# Vigil: record a least-privilege security policy with QNX's secpolgenerate.
# 1. Builds the "open" image (secpolgenerate watches everything the programs do).
# 2. Boots it and runs ONLY the normal, recovery and short timing scenarios (never the attack probes).
# 3. Saves /dev/secpolgenerate/policy to image/policy/vigil-recorded.secpol.
# Then build the secure image with:  .\image.ps1 -SecPol secure -Policy image/policy/vigil-recorded.secpol -Vm vm-secure
cd "$(dirname "$0")/.." || exit 1
set -e
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1 || true
sleep 2
powershell -NoProfile -ExecutionPolicy Bypass -File image.ps1 -SecPol open -Vm vm-open
bash tools/boot.sh vm-open | tail -3
for s in normal recovery timing-short; do node bridge/bridge.js --script bridge/scenarios/$s.json; done
python - <<'PY'
import sys; sys.path.insert(0, 'tools'); import qcon
s = qcon.connect(30)
out = qcon.run(s, "cat /dev/secpolgenerate/policy", 60)
start = out.find("# This represents a policy")
assert start >= 0, "no policy text in the console output"
open("image/policy/vigil-recorded.secpol", "w", encoding="utf-8", newline="\n").write(out[start:].rstrip() + "\n")
print("saved", len(out[start:].splitlines()), "lines")
PY
grep -E '^type (arm_ctl_t|vision_ai_t|guardian_t|agent_t);' image/policy/vigil-recorded.secpol
