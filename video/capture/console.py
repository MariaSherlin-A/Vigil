"""
Records a real QNX console session for the film: reboots the target in QEMU, then logs every byte the
serial console sends, with the time it arrived. Commands are typed one key at a time, and the shell's own
echo is what appears on screen. Nothing is written by hand: the film replays this log at its true pace.

    python video/capture/console.py        (from the repo root; QEMU must not be needed by anything else)

Writes video/public/rec/console.json: {"chunks": [[seconds, text], ...], "typed": [[seconds, command], ...]}
"""
import json, os, socket, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "video", "public", "rec", "console.json")
COMMANDS = [
    "pidin -F '%a %b %N %p' | grep -e flow -e guard -e dose -e ward -e agent",
    "head -n 4 /dev/flow",
]

subprocess.run(["taskkill", "/F", "/IM", "qemu-system-x86_64.exe"], capture_output=True)
for _ in range(40):
    if b"qemu-system" not in subprocess.run(["tasklist"], capture_output=True).stdout:
        break
    time.sleep(0.5)
subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(ROOT, "run-qemu.ps1")],
                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)

s = None
for _ in range(120):
    try:
        s = socket.create_connection(("127.0.0.1", 4555), timeout=2)
        break
    except OSError:
        time.sleep(0.25)
if not s:
    sys.exit("console not reachable")
s.settimeout(0.05)
t0 = time.time()
chunks, typed = [], []


def pump(seconds, until=None):
    end = time.time() + seconds
    buf = ""
    while time.time() < end:
        try:
            d = s.recv(65536)
        except socket.timeout:
            continue
        if not d:
            break
        txt = d.decode("utf-8", "replace")
        chunks.append([round(time.time() - t0, 3), txt])
        buf += txt
        if until and until in buf:
            return True
    return False


if not pump(150, "Startup complete"):
    sys.exit("no 'Startup complete' within 150 s")
s.sendall(bytes([13]))
pump(3.0)
for c in COMMANDS:
    typed.append([round(time.time() - t0, 3), c])
    for ch in c:
        s.sendall(ch.encode())
        pump(0.055)
    pump(0.35)
    s.sendall(b"\r")
    pump(3.0)
pump(1.0)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"chunks": chunks, "typed": typed}, open(OUT, "w", encoding="utf-8"), indent=0)
print("recorded", len(chunks), "chunks over", round(time.time() - t0, 1), "s ->", OUT)
