#!/bin/bash
# Vigil dev helper: (re)boot the image in the background and wait for "Startup complete".
cd "$(dirname "$0")/.." || exit 1
taskkill //F //IM qemu-system-x86_64.exe >/dev/null 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File run-qemu.ps1 -Vm "${1:-vm}" > "${1:-vm}/qemu.log" 2>&1 < /dev/null &
powershell -NoProfile -ExecutionPolicy Bypass -File tools/qemu-timer.ps1    # fine timers (G7 lesson)
python - <<'PY'
import sys,time; sys.path.insert(0,'tools'); import qcon
s=qcon.connect(60); t=time.time(); out=""
while time.time()-t<120 and "Startup complete" not in out: out+=qcon.read_for(s,2)
out+=qcon.read_for(s,4)
print("boot seconds:",int(time.time()-t)); print(out[-900:])
PY
