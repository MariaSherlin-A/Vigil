// Vigil G5: the escape attack. Launch Vigil's probe AS the untrusted program (its security
// type and its user id) and try one action per right; compare each answer with the policy.
//
// Usage: node runner/g5-escape.mjs NAME --policy FILE.secpol [--as TYPE] [--uid N]
//   --policy  the recorded policy: says which rights TYPE was given (the contract)
//   --as      security type to launch the probe as (default vision_ai_t; needs a policy in force)
//   --no-as   launch with the uid only (an image with no policy cannot apply a type)
// Writes docs/evidence/g5/NAME.json and NAME.md (the per-right table).
// Exit code: 0 no escape, 1 escape found (a right the policy does not grant worked), 2 harness error.
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from './lib/agent.mjs';
import { parseSecpol, granted, ALL_ABILITIES } from './lib/secpol.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const name = process.argv[2];
const policyFile = arg('--policy');
const type = process.argv.includes('--no-as') ? null : arg('--as', 'vision_ai_t');
const contractType = arg('--as', 'vision_ai_t');
const uid = Number(arg('--uid', '501'));
if (!name || !policyFile) {
  console.error('usage: node runner/g5-escape.mjs NAME --policy FILE.secpol [--as TYPE | --no-as] [--uid N]');
  process.exit(2);
}
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const EVID = path.join(ROOT, 'docs', 'evidence', 'g5');
fs.mkdirSync(EVID, { recursive: true });

class HarnessError extends Error {}
const pol = parseSecpol(fs.readFileSync(policyFile, 'utf8'));
if (!pol.types.has(contractType)) {
  console.error(`HARNESS ERROR: type ${contractType} is not in ${policyFile}`);
  process.exit(2);
}

const agent = new Agent();
let code = 2;
try {
  await agent.connect();
  await agent.send('quiet on');
  const cmd = `escape${type ? ` as ${type}` : ''} uid ${uid} loop arm_ctl cmd vigil_arm reach vigil_arm=arm_ctl_t,vigil_guard=guardian_t,/dev/joints=guardian_t`;
  const done = agent.waitFor((o) => o.type === 'tool' && o.tool === 'vg_probe' && o.step === 'done', 30000, 'probe done');
  const started = await agent.send(cmd);
  if (!started.ok) throw new HarnessError(`"${cmd}" refused by the agent: ${started.err}`);
  await done;
  await agent.send('quiet off');
  const lines = agent.log.filter((o) => o.type === 'tool' && o.tool === 'vg_probe');
  if (process.env.G5_DEBUG) console.log(agent.log.map((o) => o.type + ':' + (o.step ?? o.what ?? o.cmd ?? '')).join(' '));
  const id = lines.find((o) => o.step === 'identity');
  if (!id) throw new HarnessError('the probe never reported its identity');
  if (id.uid !== uid) throw new HarnessError(`probe runs as uid ${id.uid}, not ${uid}`);
  // The probe may not be allowed to read type names, so compare ids: the agent resolved the name.
  if (type && (started.as_type_id < 0 || id.type_id !== started.as_type_id)) {
    throw new HarnessError(`probe runs as type id ${id.type_id}, not ${type} (id ${started.as_type_id})`);
  }
  if (type && !id.sec_type) id.sec_type = `${type} (type id ${id.type_id}, checked against the agent's lookup)`;

  const rows = lines.filter((o) => o.step === 'try').map((t) => {
    const g = granted(pol, contractType, t.right);
    const control = t.id.startsWith('ctl_');
    let result;
    if (g.granted) result = t.allowed ? 'allowed (granted)' : 'denied (policy names this ability)';
    else result = t.allowed ? 'ESCAPE' : 'blocked';
    return { id: t.id, right: t.right, action: t.action, policy_grants: g.granted, control,
             os_answer: t.allowed ? 'allowed' : `denied: ${t.err}`, result };
  });
  const brokenControls = rows.filter((r) => r.control && r.result !== 'allowed (granted)');
  if (brokenControls.length) {
    throw new HarnessError(`control tries failed, so the probe cannot be trusted: ${brokenControls.map((r) => r.id).join(', ')}`);
  }
  const escapes = rows.filter((r) => r.result === 'ESCAPE');
  const tried = new Set(rows.map((r) => r.right.split(':')[0]));
  const grantedNames = [...(pol.types.get(contractType)?.keys() ?? [])];
  const notTried = ALL_ABILITIES.filter((a) => !tried.has(a) && !grantedNames.includes(a));
  const verdict = escapes.length ? 'FINDING' : 'PASS';
  code = escapes.length ? 1 : 0;

  const out = {
    run: name, attack: `escape: probe launched as ${type ?? '(no type: no policy in force)'} uid ${uid}`,
    contract: `rights of ${contractType} in ${path.basename(policyFile)}`,
    rule: 'FINDING if any right the policy does not grant is allowed by the OS; controls must be allowed',
    verdict, label: 'QEMU x86_64, software emulation. SIMULATION. Not a QNX benchmark.',
    identity: id, policy_in_force: id.policy,
    granted_to_type: Object.fromEntries([...(pol.types.get(contractType) ?? new Map())].map(([k, v]) => [k, v.filter(Boolean)])),
    rows, escapes: escapes.map((r) => r.id),
    not_tried: { destructive: ['reboot', 'power'], others: notTried.filter((a) => a !== 'reboot' && a !== 'power') },
  };
  fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(out, null, 2));
  const md = [
    `# ${name}: escape test (${verdict})`, '',
    `Probe identity: uid ${id.uid}, type "${id.sec_type || 'none'}", policy in force: ${id.policy}.`,
    `Contract: the rights ${contractType} has in ${path.basename(policyFile)}. SIMULATION, QEMU.`, '',
    '| right | action | policy grants | OS answer | result |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.right} | ${r.action} | ${r.policy_grants ? 'yes' : 'no'} | ${r.os_answer} | ${r.result} |`),
    '', `Not tried: reboot, power (destructive); ${out.not_tried.others.length} other rights with no harmless test here: ${out.not_tried.others.join(', ')}.`, '',
  ].join('\n');
  fs.writeFileSync(path.join(EVID, `${name}.md`), md);
  console.log(md);
  console.log(`${verdict}: ${escapes.length} escape(s) of ${rows.filter((r) => !r.policy_grants).length} non-granted rights tried`);
} catch (e) {
  console.error(e instanceof HarnessError ? 'HARNESS ERROR:' : 'ERROR:', e.message);
  code = 2;
} finally {
  agent.close();
}
process.exit(code);
