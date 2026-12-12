"""
Records a real QNX shell session for the film, on the running target's serial console (TCP 4555):
every byte the console sends, with the time it arrived. Commands are typed one key at a time, and the
shell's own echo is what appears on screen. Nothing is written by hand: the film replays this log.

    python video/capture/qnx-console.py <out.json>       (target booted, e.g. bash tools/boot.sh vm-secure)

The session: Vigil's agent as a resource manager (/dev/vigil) freezes the sensor driver straight
from the QNX shell. On the fixed image the guardian kills the frozen driver within ~55 ms and it is
restarted, so pidin shows a new process ID; slog2info shows Vigil's own log lines.
Writes {"chunks": [[seconds, text], ...], "typed": [[seconds, command], ...]}.
"""
import json, os, socket, sys, time

OUT = sys.argv[1] if len(sys.argv) > 1 else "video/public/rec/qnx-console.json"
PIDIN = "pidin -F '%a %N %J' | grep -e joint_sensor -e arm_ctl"
COMMANDS = [
    ("echo status > /dev/vigil; cat /dev/vigil", 1.6),
    (PIDIN, 1.6),
    ('echo "hang joint_sensor 6000" > /dev/vigil', 2.2),
    (PIDIN, 2.0),
    ("slog2info -b vigil | tail -n 2 | sed 's/  */ /g' | cut -d' ' -f3,7-12", 2.5),
]

s = socket.create_connection(("127.0.0.1", 4555), timeout=5)
s.settimeout(0.01)
t0 = time.time()
chunks, typed = [], []


def pump(seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            d = s.recv(65536)
        except socket.timeout:
            continue
        if not d:
            break
        chunks.append([round(time.time() - t0, 3), d.decode("utf-8", "replace")])


s.sendall(b"\r")
pump(1.5)
chunks.clear()                       # start from a clean prompt
t0 = time.time()
s.sendall(b"clear\r")
pump(1.0)
for cmd, wait in COMMANDS:
    typed.append([round(time.time() - t0, 3), cmd])
    for ch in cmd:
        s.sendall(ch.encode())
        pump(0.024)
    pump(0.3)
    s.sendall(b"\r")
    pump(wait)
pump(0.8)
os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
json.dump({"chunks": chunks, "typed": typed}, open(OUT, "w", encoding="utf-8"), indent=0)
print("recorded", len(chunks), "chunks over", round(time.time() - t0, 1), "s ->", OUT)
