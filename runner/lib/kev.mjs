// Vigil: read a QNX kernel trace (.kev) as printed by QNX's own `traceprinter`,
// and turn it into a timeline of events with full 64-bit ClockCycles timestamps.
//
// traceprinter prints each event as
//   t:0x620d0659 CPU:01 COMM            :REC_PULSE          scoid:0x00010001 pid:294933
// followed by indented detail lines for wide events. The t: value is the low 32 bits of
// ClockCycles(); the high 32 bits come from CONTROL :TIME events, which the kernel writes
// at the start of each buffer. We keep the high part per CPU and add one when the low part
// wraps, so every event gets the same clock the traced program reads with ClockCycles().

const EVENT_RE = /^t:0x([0-9a-f]+) CPU:(\d+) (\S+)\s+:(\S+)\s*(.*)$/;
const FIELD_RE = /([A-Za-z_>\-[\]0-9.]+):("(?:[^"]*)"|\S+)/g;

export function parseHeader(text) {
  const header = {};
  for (const line of text.split(/\r?\n/, 40)) {
    const m = /^\s*(TRACE_[A-Z_]+):: (.*)$/.exec(line);
    if (m) header[m[1]] = m[2].trim();
  }
  return header;
}

function fields(s, into) {
  for (const m of s.matchAll(FIELD_RE)) into[m[1]] = m[2];
  return into;
}

// Returns { header, events } with events sorted by time (stable for equal times).
export function parseTrace(text) {
  const header = parseHeader(text);
  const msb = new Map();      // cpu -> high 32 bits currently in force
  const lastLsb = new Map();  // cpu -> previous low 32 bits, to spot a wrap
  const events = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = EVENT_RE.exec(line);
    if (!m) {
      if (cur && /^\s+\S/.test(line)) {                     // detail line of a wide event
        fields(line, cur.f);
        const w = /^\s+([rs]?msg)\[0\]:".*" \(0x([0-9a-f]+)/.exec(line);
        if (w) cur.f[w[1] + '0'] = parseInt(w[2], 16);     // first word of the message
      }
      continue;
    }
    const lsb = parseInt(m[1], 16);
    const cpu = Number(m[2]);
    const cls = m[3];
    const name = m[4];
    if (cls === 'CONTROL' && name === 'TIME') {
      const hi = /msb:0x([0-9a-f]+)/.exec(m[5]);
      if (hi) msb.set(cpu, parseInt(hi[1], 16));
      lastLsb.set(cpu, lsb);
      cur = null;
      continue;
    }
    if (!msb.has(cpu)) { cur = null; continue; }          // no time base yet for this CPU
    if (lastLsb.has(cpu) && lsb < lastLsb.get(cpu) && lastLsb.get(cpu) - lsb > 0x80000000) {
      msb.set(cpu, msb.get(cpu) + 1);                       // low part wrapped
    }
    lastLsb.set(cpu, lsb);
    const t = BigInt(msb.get(cpu)) * 0x100000000n + BigInt(lsb);
    cur = { t, cpu, cls, name, f: fields(m[5], {}), i: events.length };
    events.push(cur);
  }
  events.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i));
  return { header, events };
}

// Process names from PROCCREATE_NAME events (the trace starts with one per running process).
export function processNames(events) {
  const names = new Map();
  for (const e of events) {
    if (e.cls === 'PROCESS' && e.name === 'PROCCREATE_NAME' && e.f.pid) {
      names.set(Number(e.f.pid), String(e.f.name || '').replace(/^"|"$/g, ''));
    }
  }
  return names;
}

export function findPid(events, nameSuffix) {
  const hits = [];
  for (const [pid, name] of processNames(events)) {
    if (name === nameSuffix || name.endsWith('/' + nameSuffix)) hits.push(pid);
  }
  return hits;
}
