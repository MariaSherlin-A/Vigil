// Vigil bridge: connects to the agent running on QNX and prints its live JSON.
// SIMULATION - not a medical device.
//   node bridge/bridge.js                               live view (one line per message)
//   node bridge/bridge.js --capture NAME --script FILE  run a scenario, save raw output
// A scenario is a JSON list of {"cmd": "..."} and {"wait": seconds} steps.
// Captures go to docs/evidence/NAME.jsonl exactly as received: nothing is edited.
'use strict';
const net = require('net');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined; };
const host = opt('host') || '127.0.0.1';
const port = Number(opt('port') || 5050);
const capture = opt('capture');
const script = opt('script');

let out = null;
if (capture) {
  if (!/^[\w-]+$/.test(capture)) { console.error('capture name: letters, digits, - and _ only'); process.exit(2); }
  out = fs.createWriteStream(path.join(__dirname, '..', 'docs', 'evidence', capture + '.jsonl'));
}

const sock = net.connect(port, host);
let buf = '';
let lines = 0;
const record = (line) => { if (out) out.write(line + '\n'); };

sock.setEncoding('utf8');
sock.on('connect', () => { if (script) run(JSON.parse(fs.readFileSync(script, 'utf8'))); });
sock.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    lines++;
    record(line);
    if (!script) console.log(line);
  }
});
sock.on('error', (e) => { console.error('bridge: not connected:', e.message); process.exit(1); });
sock.on('close', () => { console.error('bridge: agent closed the connection'); process.exit(script ? 1 : 0); });

async function run(steps) {
  for (const s of steps) {
    if (s.cmd) {
      record(JSON.stringify({ type: 'host_cmd', host_time: new Date().toISOString(), cmd: s.cmd }));
      sock.write(s.cmd + '\n');
    }
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait * 1000));
  }
  sock.removeAllListeners('close');
  sock.end();
  const done = () => { console.log(`captured ${lines} lines`); process.exit(0); };
  if (out) out.end(done); else done();
}
