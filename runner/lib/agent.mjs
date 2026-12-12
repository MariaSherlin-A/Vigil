// Vigil: talk to the agent on the QNX target (line-delimited JSON over TCP).
//
// send(cmd) resolves with the agent's reply to that command. The agent answers each command
// with exactly one line of type event / attack / mark / status / env, in order, so replies are
// matched first-in, first-out. Everything else (tick, procs, tool, attack_end, auto, hello)
// arrives on its own and goes to the log and to waitFor().
import net from 'node:net';

const REPLY_TYPES = new Set(['event', 'attack', 'mark', 'status', 'env']);

export class Agent {
  constructor({ host = '127.0.0.1', port = 5050 } = {}) {
    this.host = host;
    this.port = port;
    this.log = [];                 // every line received or sent, with host time
    this.pending = [];             // replies we are waiting for, in order
    this.waiters = [];
    this.sock = null;
  }

  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const sock = net.connect(this.port, this.host);
      const timer = setTimeout(() => { sock.destroy(); reject(new Error(`agent not reachable on ${this.host}:${this.port}`)); }, timeoutMs);
      let buf = '';
      sock.setEncoding('utf8');
      sock.on('connect', () => { clearTimeout(timer); this.sock = sock; resolve(this); });
      sock.on('error', (e) => { clearTimeout(timer); this._fail(e); reject(e); });
      sock.on('close', () => this._fail(new Error('agent connection closed')));
      sock.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          this._line(line);
        }
      });
    });
  }

  _line(line) {
    let obj;
    try { obj = JSON.parse(line); } catch { return; }
    obj.host_ms = Date.now();
    this.log.push(obj);
    if (REPLY_TYPES.has(obj.type) && this.pending.length > 0) {
      const p = this.pending.shift();
      clearTimeout(p.timer);
      p.resolve(obj);
    }
    for (const w of [...this.waiters]) {
      if (w.pred(obj)) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        clearTimeout(w.timer);
        w.resolve(obj);
      }
    }
  }

  _fail(err) {
    for (const p of this.pending.splice(0)) { clearTimeout(p.timer); p.reject(err); }
    for (const w of this.waiters.splice(0)) { clearTimeout(w.timer); w.reject(err); }
  }

  send(cmd, timeoutMs = 5000) {
    if (!this.sock) return Promise.reject(new Error('not connected'));
    return new Promise((resolve, reject) => {
      const p = { resolve, reject, timer: setTimeout(() => {
        this.pending.splice(this.pending.indexOf(p), 1);
        reject(new Error(`no reply to "${cmd}" within ${timeoutMs} ms`));
      }, timeoutMs) };
      this.pending.push(p);
      this.log.push({ type: 'sent', cmd, host_ms: Date.now() });
      this.sock.write(cmd + '\n');
    });
  }

  // Resolve with the first later line for which pred(obj) is true.
  waitFor(pred, timeoutMs = 10000, what = 'line') {
    return new Promise((resolve, reject) => {
      const w = { pred, resolve, timer: setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        reject(new Error(`timed out waiting for ${what}`));
      }, timeoutMs), reject };
      this.waiters.push(w);
    });
  }

  close() {
    if (this.sock) this.sock.end();
    this.sock = null;
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
