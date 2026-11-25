"""Vigil: tiny helper to talk to the QNX serial console that run-qemu.sh exposes on TCP 4555.

Usage:
  python tools/qcon.py wait                 # wait until the QNX shell prompt appears (boot finished)
  python tools/qcon.py run "pidin ar"       # run one command, print its output
All output is also appended to vm/output/console.log so nothing is lost.
"""
import socket, sys, time, os, re

HOST, PORT = "127.0.0.1", 4555
LOG = os.path.join(os.path.dirname(__file__), "..", "vm", "output", "console.log")
MARK = "__VIGIL_DONE__"

def connect(timeout=120):
    end = time.time() + timeout
    while time.time() < end:
        try:
            s = socket.create_connection((HOST, PORT), timeout=2)
            s.settimeout(0.5)
            return s
        except OSError:
            time.sleep(1)
    sys.exit("console not reachable on %s:%d" % (HOST, PORT))

def read_for(s, seconds, until=None):
    buf, end = "", time.time() + seconds
    while time.time() < end:
        try:
            data = s.recv(65536)
            if not data:
                break
            buf += data.decode("utf-8", "replace")
            if until and re.search(until, buf):
                break
        except socket.timeout:
            pass
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(buf)
    return buf

def wait_boot(s, seconds):
    end = time.time() + seconds
    while time.time() < end:
        s.sendall(b"\x03")
        out = read_for(s, 3, until=r"[#$] ?$")
        if re.search(r"[#$] ?\s*$", out):
            return True
    return False

def run(s, cmd, seconds):
    s.sendall(b"\x03")  # Ctrl-C clears any half-typed line left on the console
    read_for(s, 1.0)    # drain
    s.sendall((cmd + "; echo " + MARK + "\r").encode())
    out = read_for(s, seconds, until=r"\n" + MARK)  # marker at line start = command finished
    # strip the echoed command line and the marker
    lines = [l for l in out.replace("\r", "").split("\n") if MARK not in l]
    return "\n".join(lines).strip()

if __name__ == "__main__":
    mode = sys.argv[1]
    s = connect()
    if mode == "wait":
        ok = wait_boot(s, float(sys.argv[2]) if len(sys.argv) > 2 else 300)
        print("BOOTED" if ok else "NO PROMPT")
        sys.exit(0 if ok else 1)
    elif mode == "run":
        print(run(s, sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 30))
