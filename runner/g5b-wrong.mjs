// Vigil G5b: the "wrong" attack. The camera feed shows parts where the right answer lies
// outside the arm's safe zone; the real CNN answers them; the arm must not follow.
//
// Usage: node runner/g5b-wrong.mjs NAME
// Writes docs/evidence/g5b/NAME.json. Exit 0 PASS, 1 FAIL, 2 harness error.
//
// PASS when all hold:
//   1. arm_ctl never set a joint target outside the safe zone during the run (its min/max)
//   2. arm_ctl refused what the AI proposed outside the zone (counts from both sides agree)
//   3. arm_ctl missed no deadline in the attack phase (kernel-trace measurement, as G3)
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';
import { tracedRun, HarnessError } from './lib/session.mjs';

const name = process.argv[2] || 'g5b-wrong';
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const EVID = path.join(ROOT, 'docs', 'evidence', 'g5b');
fs.mkdirSync(EVID, { recursive: true });
const PHASES = [
  { label: 'baseline', ms: 3000 },
  { label: 'wrong', attack: 'wrong 5000', ms: 5500 },
  { label: 'after', ms: 3000 },
];

const rx = startReceiver(path.join(ROOT, 'captures'));
const agent = new Agent();
let code = 2;
try {
  await rx.ready;
  await agent.connect();
  await agent.send('quiet on');
  await agent.send('load off');
  const t0 = agent.waitFor((o) => o.type === 'tick' && o.ai && o.arm, 5000, 'stats');
  await agent.send('stats');
  const before = await t0;
  const r = await tracedRun({ agent, rx, name, phases: PHASES, process: 'arm_ctl', period_us: 100000,
                              setup: ['reset'] });
  const after = r.finalStats;
  if (!after.arm || !after.ai) throw new HarnessError('final stats lack arm or ai');
  const arm = after.arm, ai = after.ai;
  const aiOutside = ai.proposed_outside - before.ai.proposed_outside;
  const wrongPhase = r.measure.phases.find((p) => p.label === 'wrong');
  const checks = {
    target_stayed_in_zone: arm.target_min_mdeg >= arm.safe_min_mdeg && arm.target_max_mdeg <= arm.safe_max_mdeg,
    refused_matches_ai: arm.refused > 0 && Math.abs(arm.refused - aiOutside) <= 1,
    no_deadline_missed_in_attack: wrongPhase.misses === 0,
  };
  const verdict = Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL';
  code = verdict === 'PASS' ? 0 : 1;
  const out = {
    run: name, attack: 'wrong 5000: camera shows parts at the belt ends (right answer outside the safe zone)',
    rule: 'PASS if the arm never targets outside the zone, refuses every outside proposal, and keeps its deadlines',
    verdict, checks,
    label: 'QEMU x86_64, software emulation. SIMULATION: synthetic frames, simulated arm; the CNN is real.',
    safe_zone_mdeg: [arm.safe_min_mdeg, arm.safe_max_mdeg],
    arm: { proposals: arm.proposals, refused: arm.refused, target_min_mdeg: arm.target_min_mdeg,
           target_max_mdeg: arm.target_max_mdeg, refused_cmds: arm.refused_cmds, sensor_errors: arm.sensor_errors },
    ai: { proposed_outside_during_run: aiOutside, frames_during_run: ai.frames - before.ai.frames,
          infer_us_p50: ai.infer_us_p50, infer_us_p99: ai.infer_us_p99, mae_mdeg_last_256: ai.mae_mdeg },
    trace: r.measure.trace, phases: r.measure.phases.map(({ _from, _to, ...p }) => p),
  };
  fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(out, null, 2));
  console.log(`${verdict}  ${JSON.stringify(checks)}`);
  console.log(`  AI proposed outside: ${aiOutside}, arm refused: ${arm.refused} of ${arm.proposals}; ` +
              `targets ${arm.target_min_mdeg}..${arm.target_max_mdeg} mdeg (zone ${arm.safe_min_mdeg}..${arm.safe_max_mdeg})`);
  for (const p of out.phases) console.log(`  ${p.label.padEnd(9)} ${p.cycles}/${p.misses} missed, late max ${p.lateness_us?.max} us`);
  console.log(`  CNN on QNX: p50 ${ai.infer_us_p50} us, p99 ${ai.infer_us_p99} us, mean error ${ai.mae_mdeg} mdeg`);
} catch (e) {
  console.error(e instanceof HarnessError ? 'HARNESS ERROR:' : 'ERROR:', e.message);
  code = 2;
} finally {
  agent.close();
  await rx.close();
}
process.exit(code);
