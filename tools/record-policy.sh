#!/bin/bash
# Vigil: record a least-privilege security policy with QNX's secpolgenerate.
# 1. Builds the "open" image (secpolgenerate watches everything the programs do).
# 2. Boots it and runs ONLY the normal, recovery and short timing scenarios, then Vigil's own
#    harness work (runner/record-harness.mjs). Never the escape probe or a probe "as" a type.
# 3. Saves /dev/secpolgenerate/policy to image/policy/vigil-recorded.secpol.
# Then: tools/capture-secure.sh (adds image/policy/vigil-test-mode.secpol for the escape test).
cd "$(dirname "$0")/.." || exit 1
set -e
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1 || true
sleep 2
powershell -NoProfile -ExecutionPolicy Bypass -File image.ps1 -SecPol open -Vm vm-open
bash tools/boot.sh vm-open | tail -3
for s in normal recovery timing-short; do node bridge/bridge.js --script bridge/scenarios/$s.json; done
node runner/record-harness.mjs
python tools/qcon.py run "vgctl status; echo status > /dev/vigil; cat /dev/vigil; slog2info -b vigil | tail -2" 10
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
