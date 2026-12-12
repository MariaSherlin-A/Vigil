"""Vigil: receive files the QNX guest uploads with `curl -T file http://10.0.2.2:8765/name`.

QEMU user-mode networking maps the guest address 10.0.2.2 to this laptop's loopback,
so the server listens on 127.0.0.1 only. Files land in the given folder (default: captures/).
Names are restricted to [A-Za-z0-9._-] and a size cap applies, so a bad request cannot
write outside the folder or fill the disk.

Usage: python tools/kev_receiver.py [folder] [port]
"""
import http.server, os, re, sys

DEST = sys.argv[1] if len(sys.argv) > 1 else "captures"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8765
MAX_BYTES = 256 * 1024 * 1024
NAME_OK = re.compile(r"^[A-Za-z0-9._-]{1,80}$")


class Upload(http.server.BaseHTTPRequestHandler):
    def do_PUT(self):
        name = self.path.lstrip("/")
        size = int(self.headers.get("Content-Length", "-1"))
        if not NAME_OK.match(name) or name.startswith(".") or not 0 <= size <= MAX_BYTES:
            self.send_error(400, "bad name or size")
            return
        os.makedirs(DEST, exist_ok=True)
        path = os.path.join(DEST, name)
        left = size
        with open(path, "wb") as f:
            while left > 0:
                chunk = self.rfile.read(min(left, 1 << 16))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        ok = left == 0
        self.send_response(201 if ok else 400)
        self.end_headers()
        self.wfile.write(b"stored\n" if ok else b"short body\n")
        print(("stored" if ok else "SHORT"), path, size, flush=True)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print("receiving into", os.path.abspath(DEST), "on 127.0.0.1:%d" % PORT, flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Upload).serve_forever()
