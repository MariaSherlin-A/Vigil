"""Vigil G1: does a QNX kernel trace measure arm_ctl's deadlines as well as arm_ctl does itself?

Needs: the `vm` image booted (tools/boot.sh vm) and tools/kev_receiver.py running on port 8765.

What it does (about 40 s):
  1. Starts `tracelogger` at priority 50 on the target for TRACE_S seconds (full wide trace),
     so the AI load below it cannot starve it into dropping events.
  2. Inside the trace: "prio arm 12" (arm_ctl re-arms its timer: the base of its deadlines),
     then the known-bad setup: AI at priority 18, AI load on.
  3. Window A: "reset" zeroes arm_ctl's counters (no priority change, so it answers at once).
  4. Window B: "prio arm 24" (the fix: arm above the AI), timer re-armed, counters zeroed.
  Order matters: "prio arm 12" sent while the load runs would leave arm_ctl at 12 before it
  replies, starved by the AI, and the agent waiting on it (seen on the first attempt).
  5. The trace is uploaded to the host with curl; every agent line (arm_ctl's own counters,
     4 per second) is saved next to it.
Then runner/g1-compare.mjs compares the two, checkpoint by checkpoint.

Usage: python tools/g1_trace_test.py [name]      (default name: g1)
"""
import json, os, socket, sys, threading, time

sys.path.insert(0, os.path.dirname(__file__))
import qcon  # noqa: E402

NAME = sys.argv[1] if len(sys.argv) > 1 else "g1"
TRACE_S = 26
OUT = os.path.join(os.path.dirname(__file__), "..", "captures")
os.makedirs(OUT, exist_ok=True)

lines = []


def reader(sock):
    buf = b""
    while True:
        try:
            data = sock.recv(65536)
        except OSError:
            return
        if not data:
            return
        buf += data
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            obj["host_ms"] = int(time.time() * 1000)
            lines.append(obj)


def send(sock, cmd):
    sock.sendall((cmd + "\n").encode())
    lines.append({"type": "sent", "cmd": cmd, "host_ms": int(time.time() * 1000)})
    time.sleep(0.3)


agent = socket.create_connection(("127.0.0.1", 5050), timeout=5)
agent.settimeout(None)
threading.Thread(target=reader, args=(agent,), daemon=True).start()

send(agent, "load off")
time.sleep(1)

con = qcon.connect(10)
cmd = ("on -p 50 tracelogger -s %d -w -f /tmp/%s.kev >/dev/null 2>&1; "
       "curl -s -T /tmp/%s.kev http://10.0.2.2:8765/%s.kev" % (TRACE_S, NAME, NAME, NAME))
result = {}
threading.Thread(target=lambda: result.update(out=qcon.run(con, cmd, TRACE_S + 90)), daemon=True).start()
time.sleep(3)                       # let tracelogger start

for c in ("prio arm 12", "prio ai 18", "load on"):
    send(agent, c)
time.sleep(1)
send(agent, "reset")                # window A: AI above the arm
time.sleep(10.5)
send(agent, "prio arm 24")          # window B: arm above the AI
time.sleep(10.5)
send(agent, "load off")

deadline = time.time() + TRACE_S + 90
kev = os.path.join(OUT, NAME + ".kev")
while time.time() < deadline and "out" not in result:
    time.sleep(1)
agent.close()

with open(os.path.join(OUT, NAME + "-agent.jsonl"), "w", encoding="utf-8") as f:
    for obj in lines:
        f.write(json.dumps(obj) + "\n")
print("console:", result.get("out", "(no answer)"))
print("trace:", kev, os.path.getsize(kev) if os.path.exists(kev) else "MISSING")
print("agent lines:", len(lines))
