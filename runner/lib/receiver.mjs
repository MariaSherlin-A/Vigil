// Vigil: receive trace files the QNX guest uploads (`curl -T file http://10.0.2.2:8765/name.kev`).
// QEMU user networking maps the guest's 10.0.2.2 to this machine's loopback, so we listen on
// 127.0.0.1 only. Names are limited to [A-Za-z0-9._-] and size is capped.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const NAME_OK = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,79}$/;
const MAX_BYTES = 256 * 1024 * 1024;

export function startReceiver(dir, port = 8765) {
  fs.mkdirSync(dir, { recursive: true });
  const stored = new Map();          // name -> path
  const waiters = [];
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent((req.url || '').replace(/^\//, ''));
    const size = Number(req.headers['content-length'] ?? -1);
    if (req.method !== 'PUT' || !NAME_OK.test(name) || !(size >= 0 && size <= MAX_BYTES)) {
      res.writeHead(400).end('bad request\n');
      req.resume();
      return;
    }
    const file = path.join(dir, name);
    const out = fs.createWriteStream(file);
    let got = 0;
    req.on('data', (c) => { got += c.length; });
    req.pipe(out);
    out.on('finish', () => {
      const ok = got === size;
      res.writeHead(ok ? 201 : 400).end(ok ? 'stored\n' : 'short body\n');
      if (!ok) return;
      stored.set(name, file);
      for (const w of waiters.filter((x) => x.name === name)) {
        waiters.splice(waiters.indexOf(w), 1);
        clearTimeout(w.timer);
        w.resolve(file);
      }
    });
  });
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    ready,
    waitFor(name, timeoutMs = 120000) {
      if (stored.has(name)) return Promise.resolve(stored.get(name));
      return new Promise((resolve, reject) => {
        const w = { name, resolve, timer: setTimeout(() => {
          waiters.splice(waiters.indexOf(w), 1);
          reject(new Error(`upload ${name} did not arrive within ${timeoutMs} ms`));
        }, timeoutMs) };
        waiters.push(w);
      });
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
