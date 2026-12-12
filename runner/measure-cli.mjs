// Vigil: measure a periodic thread's deadlines in a QNX kernel trace, per marked phase.
//
//   node runner/measure-cli.mjs run.kev --process arm_ctl --period-us 100000
//
// Needs QNX's host `traceprinter` (set QNX_HOST, or VIGIL_TRACEPRINTER to its path).
// Prints JSON: trace facts (QNX version, CPUs, lost buffers), the target, the marks, and for each
// phase: periods due (cycles), misses, lateness min/p50/p99/max, step run time, histogram.
import { measureKev } from './lib/measure.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const kev = args.find((a) => a.endsWith('.kev'));
const proc = opt('process');
const period = Number(opt('period-us'));
if (!kev || !proc || !(period > 0)) {
  console.error('usage: node runner/measure-cli.mjs FILE.kev --process NAME --period-us N');
  process.exit(2);
}
try {
  const r = measureKev(kev, { process: proc, period_us: period });
  const clean = { ...r, phases: r.phases.map(({ _from, _to, ...p }) => p) };
  delete clean._recs; delete clean._events; delete clean._pid;
  console.log(JSON.stringify(clean, null, 2));
} catch (e) {
  console.error('vigil measure:', e.message);
  process.exit(2);
}
