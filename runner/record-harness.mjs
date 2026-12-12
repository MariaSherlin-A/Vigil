// Vigil: exercise the harness's normal work while QNX's secpolgenerate is recording a policy
// (vm-open image), so the recorded policy covers Vigil's agent and helpers.
//
// Never run here: `escape` and `probe as <type>`. Anything a probe does under the untrusted
// type while recording would be written into that type's rights, and the escape test would
// then be testing a policy that was taught the attack.
//
// Usage: node runner/record-harness.mjs     (used by tools/record-policy.sh)
import path from 'node:path';
import { Agent, sleep } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const rx = startReceiver(path.join(ROOT, 'captures'));
const agent = new Agent();
const STEPS = [
  'quiet on', 'stats', 'trace 8 record-harness', 'mark start',
  'env', 'crash joint_sensor', 2500,       // SIGSEGV: dumper writes a core file
  'core joint_sensor record-core', 'WAIT_UPLOAD record-core.core',
  'crash joint_sensor kill', 1500,
  'sensor_timeout 0', 'sensor_timeout 20', 'verdict record-harness pass',
  'hang joint_sensor 400', 1500,          // guardian's watchdog kills the frozen driver
  'watchdog 0', 'hang joint_sensor 300', 800, 'watchdog 50',
  'storm 30 1 500', 1000,
  'storm 30 1 500 uid 501', 1000,
  'probe', 'probe uid 501', 500,
  'mark end', 'status', 'release',
  'WAIT_UPLOAD record-harness.kev',       // one trace at a time: the agent refuses a second
  'trace 3 record-harness-full full', 'WAIT_UPLOAD record-harness-full.kev', 'quiet off',
];
let code = 0;
try {
  await rx.ready;
  await agent.connect();
  for (const s of STEPS) {
    if (typeof s === 'number') { await sleep(s); continue; }
    if (s.startsWith('WAIT_UPLOAD ')) { await rx.waitFor(s.slice(12), 120000); console.log('ok  ', s); continue; }
    const r = await agent.send(s);
    console.log(r.ok ? 'ok  ' : 'ERR ', s, r.ok ? '' : r.err);
    if (!r.ok) code = 2;
  }
} catch (e) {
  console.error('ERROR:', e.message);
  code = 2;
} finally {
  agent.close();
  await rx.close();
}
process.exit(code);
