#!/bin/bash
# Vigil: record a least-privilege security policy for any target, with QNX's secpolgenerate.
#
#   bash tools/record-target.sh <snippets dir> <vm dir> <contract> <out.secpol>
#   bash tools/record-target.sh image/brake/snippets vm-brake-open contracts/brake.yaml image/brake/policy/brake-recorded.secpol
#
# 1. Builds the "open" image (secpolgenerate watches everything the programs do).
# 2. Boots it, lets the system run, then runs the contract's attacks EXCEPT escape and the
#    static policy check, with storm NOT "as untrusted": recording must see only what the
#    system and Vigil's harness really do, never the probe or a type switch (test mode adds those).
# 3. Saves /dev/secpolgenerate/policy to <out.secpol>.
# (The arm's original recording, with its bridge scenarios: tools/record-policy.sh.)
cd "$(dirname "$0")/.." || exit 1
set -e
snip=$1 vm=$2 contract=$3 out=$4
[ -n "$out" ] || { echo "usage: $0 <snippets> <vm dir> <contract> <out.secpol>"; exit 2; }
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1 || true
sleep 3
powershell -NoProfile -ExecutionPolicy Bypass -File image.ps1 -SecPol open -Vm "$vm" -Snippets "$snip"
bash tools/boot.sh "$vm" | tail -3
for i in $(seq 1 30); do node runner/vigil.mjs agent status >/dev/null 2>&1 && break; sleep 2; done
sleep 20                                        # normal running first
rec="captures/record-$(basename "$contract")"
sed -e 's/as_untrusted: true/as_untrusted: false/' "$contract" > "$rec"
# (captures/ sits at the same depth as contracts/, so the contract's ../image/ paths still hold)
node runner/vigil.mjs run "$rec" --only crash,hang,storm --out "captures/record-$(basename "$vm")" || true
python - "$out" <<'PY'
import sys; sys.path.insert(0, 'tools'); import qcon
s = qcon.connect(30)
out = qcon.run(s, "cat /dev/secpolgenerate/policy", 60)
start = out.find("# This represents a policy")
assert start >= 0, "no policy text in the console output"
open(sys.argv[1], "w", encoding="utf-8", newline="\n").write(out[start:].rstrip() + "\n")
print("saved", len(out[start:].splitlines()), "lines to", sys.argv[1])
PY
grep -E '^type [a-z_]+_t;' "$out" | tr '\n' ' '; echo
