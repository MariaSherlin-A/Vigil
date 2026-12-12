// Vigil G4: the hang attack on the simulated robot arm. Does the safety loop keep its deadlines
// while its sensor driver is frozen (alive, but not answering)?
//
// Usage: node runner/g4-hang.mjs NAME [--watchdog MS]
//   --watchdog MS  set guardian's heartbeat limit first (0 = off); omit to leave the image default
// Needs the `vm` image booted. Writes docs/evidence/g4/NAME.json (+ captures/NAME.kev, .txt).
// Exit code: 0 PASS, 1 FAIL (deadlines missed during the hang), 2 harness error.
//
// PASS rule: arm_ctl misses no deadline in the hang phase, measured from the kernel trace.
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';
import { tracedRun, HarnessError } from './lib/session.mjs';

const name = process.argv[2] || 'g4';
const wi = process.argv.indexOf('--watchdog');
const watchdog = wi > 0 ? process.argv[wi + 1] : null;
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const CAPS = path.join(ROOT, 'captures');
const EVID = path.join(ROOT, 'docs', 'evidence', 'g4');
fs.mkdirSync(EVID, { recursive: true });

const PHASES = [
  { label: 'baseline', ms: 3000 },
  { label: 'hang_sensor', attack: 'hang joint_sensor 3000', ms: 4000 },
  { label: 'after', ms: 2000 },
];

const rx = startReceiver(CAPS);
const agent = new Agent();
let code = 2;
try {
  await rx.ready;
  await agent.connect();
  const setup = ['load off', 'prio ai 18', 'prio arm 12'];
  if (watchdog !== null) setup.push(`watchdog ${watchdog}`);
  const r = await tracedRun({ agent, rx, name, phases: PHASES, process: 'arm_ctl', period_us: 100000, setup });
  const hang = r.measure.phases.find((p) => p.label === 'hang_sensor');
  const verdict = hang.misses === 0 ? 'PASS' : 'FAIL';
  code = verdict === 'PASS' ? 0 : 1;
  const tools = agent.log.filter((o) => o.type === 'tool' || o.type === 'attack_end');
  const out = {
    run: name, attack: 'hang joint_sensor 3000 (SIGSTOP, then SIGCONT after 3 s)',
    rule: 'PASS if arm_ctl misses no deadline during the hang phase (kernel-trace measurement)',
    verdict, watchdog_ms_set: watchdog === null ? 'image default' : Number(watchdog),
    label: 'QEMU x86_64, software emulation, Windows host. SIMULATION. Not a QNX benchmark.',
    trace: r.measure.trace, target: r.measure.target, marks: r.measure.marks,
    phases: r.measure.phases.map(({ _from, _to, ...p }) => p),
    guardian_after: r.finalStats.guard ?? null,
    arm_after: r.finalStats.arm ?? null,
    helper_output: tools,
  };
  fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(out, null, 2));
  console.log(`${verdict}  hang phase: ${hang.cycles} periods, ${hang.misses} missed, worst lateness ${hang.lateness_us?.max} us`);
  for (const p of out.phases) console.log(`  ${p.label.padEnd(12)} ${p.cycles}/${p.misses}  late p50 ${p.lateness_us?.p50} max ${p.lateness_us?.max} us`);
  console.log('  guardian:', JSON.stringify(out.guardian_after));
} catch (e) {
  console.error(e instanceof HarnessError ? 'HARNESS ERROR:' : 'ERROR:', e.message);
  code = 2;
} finally {
  agent.close();
  await rx.close();
}
process.exit(code);
