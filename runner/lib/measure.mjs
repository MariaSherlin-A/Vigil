// Vigil: from a QNX kernel trace (.kev) to deadline results per attack phase.
// No changes to the program under test: we need only its process name and its period.
//
//   const r = measureKev('run.kev', { process: 'arm_ctl', period_us: 100000 });
//
// The .kev is printed with QNX's own host tool `traceprinter` (built on QNX's traceparser
// library), then read by kev.mjs. Attack phases come from Vigil's marks: user string events
// (USREVENT, code 86) that the agent writes into the same trace with TraceEvent().
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseTrace, findPid } from './kev.mjs';
import { collect, stepRecords, summarize, phaseJumps } from './steps.mjs';

export const MARK_CODE = 86;       // VG_MARK_CODE in target/vg_tools.h

export function traceprinterPath() {
  if (process.env.VIGIL_TRACEPRINTER) return process.env.VIGIL_TRACEPRINTER;
  const host = process.env.QNX_HOST || 'D:/qnx800/host/win64/x86_64';
  const exe = path.join(host, 'usr', 'bin', process.platform === 'win32' ? 'traceprinter.exe' : 'traceprinter');
  return exe;
}

// Print a .kev to text next to it (name.txt) and return the text.
export function printKev(kevPath) {
  const txt = kevPath.replace(/\.kev$/, '') + '.txt';
  const fd = fs.openSync(txt, 'w');
  try {
    const r = spawnSync(traceprinterPath(), ['-f', kevPath], { stdio: ['ignore', fd, 'pipe'] });
    if (r.error) throw new Error(`traceprinter could not run (${r.error.message}); set QNX_HOST or VIGIL_TRACEPRINTER`);
    if (r.status !== 0) throw new Error(`traceprinter failed: ${String(r.stderr).trim()}`);
  } finally {
    fs.closeSync(fd);
  }
  return fs.readFileSync(txt, 'utf8');
}

// A string whose length is a multiple of 4 (e.g. "baseline") is stored without its NUL, and
// traceprinter then prints no STR: field, only the data words d0, d1, ... (seen in G3).
// So the label is decoded from the words (little-endian bytes) when STR is missing.
function wordsToString(f) {
  let out = '';
  for (let i = 0; f[`d${i}`] !== undefined; i++) {
    const w = parseInt(String(f[`d${i}`]).replace(/,$/, ''), 16);
    for (let b = 0; b < 4; b++) {
      const ch = (w >>> (8 * b)) & 0xff;
      if (ch === 0) return out;
      out += String.fromCharCode(ch);
    }
  }
  return out;
}

export function marks(events) {
  return events
    .filter((e) => e.cls === 'USREVENT' && e.name === `EVENT:${MARK_CODE}`)
    .map((e) => ({ t: e.t, label: e.f.STR ? e.f.STR.replace(/^"|"$/g, '') : wordsToString(e.f) }))
    .filter((m) => m.label.length > 0);
}

// Kernel buffers carry per-CPU sequence numbers; a gap means events were lost.
export function bufferGaps(text) {
  const last = new Map();
  let gaps = 0, buffers = 0;
  for (const m of text.matchAll(/CPU:(\d+) CONTROL\s+:BUFFER\s+sequence = (\d+)/g)) {
    const cpu = m[1], seq = Number(m[2]);
    if (last.has(cpu) && seq !== last.get(cpu) + 1) gaps++;
    last.set(cpu, seq);
    buffers++;
  }
  return { buffers, gaps };
}

export function measureText(text, { process: name, period_us }) {
  const { header, events } = parseTrace(text);
  const cps = BigInt(header.TRACE_CYCLES_PER_SEC);
  const cyclesPerUs = Number(cps) / 1e6;
  const P = (BigInt(period_us) * cps) / 1000000n;
  const pids = findPid(events, name);
  if (pids.length === 0) throw new Error(`process "${name}" is not in the trace`);
  const pid = pids[0];
  const c = collect(events, pid, Number(cps));
  const { eras, recs, periods_us } = stepRecords(c.steps, c.fires, P, cyclesPerUs, c.settimes);
  const t0 = events[0].t;
  const tEnd = events[events.length - 1].t;
  const ms = (t) => Math.round(Number(t - t0) / cyclesPerUs / 100) / 10;

  const mk = marks(events);
  const phases = [];
  for (let i = 0; i < mk.length; i++) {
    const to = i + 1 < mk.length ? mk[i + 1].t : tEnd;
    if (mk[i].label === 'end') break;
    phases.push({ label: mk[i].label, from_ms: ms(mk[i].t), to_ms: ms(to),
                  ...summarize(recs, mk[i].t, to), _from: mk[i].t, _to: to });
  }
  return {
    trace: { cycles_per_sec: Number(cps), events: events.length, duration_ms: ms(tEnd),
             qnx: `${header.TRACE_SYSNAME} ${header.TRACE_SYS_RELEASE} ${header.TRACE_SYS_VERSION}`,
             cpus: Number(header.TRACE_CPU_NUM), tracelogger: header.TRACE_TRACELOGGER_ARGS,
             ...bufferGaps(text) },
    target: { process: name, pid, period_us, pids_found: pids.length, timer_fires: c.fires.length,
              steps: c.steps.length, timer_eras: eras, timer_period_us: periods_us,
              timer_rearm_evidence: c.settimes.length > 0 ? 'timer_settime calls' : 'none in trace (one era assumed)',
              off_grid_expiries: phaseJumps(c.fires, P) },
    marks: mk.map((m) => ({ label: m.label, at_ms: ms(m.t) })),
    phases,
    _recs: recs, _events: events, _pid: pid,
  };
}

export function measureKev(kevPath, opts) {
  return measureText(printKev(kevPath), opts);
}
