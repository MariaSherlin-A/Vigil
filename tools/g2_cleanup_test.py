"""Vigil G2 / B4: is the system restored when the runner dies in the middle of an attack?

Needs the `vm` image booted. Writes docs/evidence/g2/cleanup.txt and cleanup-agent.jsonl.

  1. From the host: a 20 s hang on joint_sensor and a 20 s storm (1 thread, priority 30,
     so one CPU stays free for the console). The console confirms joint_sensor is STOPPED.
  2. The host connection is cut without a word (as if the runner crashed). The console
     confirms joint_sensor runs again and no attack helper is left.
  3. Layer 3: a hang started from the QNX shell, then its helper vg_hold is SIGKILLed.
     The agent must resume joint_sensor itself.
  4. The findings in the system log: slog2info -b vigil.
"""
import json, os, socket, sys, time

sys.path.insert(0, os.path.dirname(__file__))
import qcon  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "docs", "evidence", "g2")
os.makedirs(OUT, exist_ok=True)
log = []
lines = []
CHECK = "pidin -p joint_sensor -F '%N %J'; pidin -F '%N' | grep -c -E 'vg_hold|vg_storm'"


def note(title, text):
    log.append("== %s ==\n%s\n" % (title, text.strip()))
    print("==", title, "==\n" + text.strip())


def drain(sock, seconds):
    end = time.time() + seconds
    buf = b""
    sock.settimeout(0.2)
    while time.time() < end:
        try:
            buf += sock.recv(65536)
        except socket.timeout:
            pass
    for raw in buf.split(b"\n"):
        try:
            obj = json.loads(raw)
        except ValueError:
            continue
        if obj.get("type") not in ("tick", "procs"):
            lines.append(obj)


con = qcon.connect(10)
note("before", qcon.run(con, CHECK, 15))

agent = socket.create_connection(("127.0.0.1", 5050), timeout=5)
for c in ("hang joint_sensor 20000", "storm 30 1 20000"):
    agent.sendall((c + "\n").encode())
drain(agent, 1.5)
note("1. attacks running (expect STOPPED and 2 helpers)", qcon.run(con, CHECK, 15))

t_cut = time.time()
agent.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
agent.close()                       # RST: the runner is simply gone
time.sleep(1.0)
note("2. %.1f s after the runner vanished (expect not STOPPED, 0 helpers)" % (time.time() - t_cut),
     qcon.run(con, CHECK, 15))

note("3. layer 3: hang from the QNX shell, then SIGKILL its helper",
     qcon.run(con, "vgctl hang joint_sensor 20000; sleep 1; " + CHECK.split(";")[0] +
              "; slay -9 vg_hold; sleep 1; " + CHECK, 30))

note("4. system log (slog2info -b vigil)", qcon.run(con, "slog2info -b vigil", 15))

with open(os.path.join(OUT, "cleanup.txt"), "w", encoding="utf-8") as f:
    f.write("Vigil G2/B4 cleanup test, %s (QEMU, SIMULATION)\n\n" % time.strftime("%Y-%m-%d %H:%M:%S"))
    f.write("\n".join(log))
with open(os.path.join(OUT, "cleanup-agent.jsonl"), "w", encoding="utf-8") as f:
    for obj in lines:
        f.write(json.dumps(obj) + "\n")
