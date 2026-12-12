// Vigil: contract checking (B5). Every error must name the line and, where possible, the fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadContract, STARTER, suggest } from '../lib/contract.mjs';

const errs = (text) => loadContract(text, 'c.yaml').errors;

test('the starter contract and the repo contracts are valid', () => {
  assert.deepEqual(errs(STARTER), []);
  for (const f of fs.readdirSync(new URL('../../contracts/', import.meta.url))) {
    if (!f.endsWith('.yaml')) continue;
    const text = fs.readFileSync(new URL(`../../contracts/${f}`, import.meta.url), 'utf8');
    assert.deepEqual(loadContract(text, `contracts/${f}`).errors, [], f);
  }
});

test('a misspelt key names its line and suggests the right word', () => {
  const e = errs(STARTER.replace('runs: 1', 'runz: 1'));
  assert.equal(e.length, 1);
  assert.equal(e[0].line, STARTER.split('\n').findIndex((l) => l.startsWith('runs:')) + 1);
  assert.match(e[0].fix, /did you mean "runs"/);
});

test('a misspelt attack is caught with a suggestion', () => {
  const e = errs(STARTER.replace('- hang:', '- hnag:'));
  assert.equal(e.length, 1);
  assert.match(e[0].message, /unknown attack "hnag"/);
  assert.match(e[0].fix, /did you mean "hang"/);
});

test('out-of-range numbers and bad names are refused', () => {
  const e = errs(STARTER.replace('period_ms: 100', 'period_ms: 0').replace('target: robot-arm', 'target: robot arm;'));
  assert.equal(e.length, 2);
  assert.match(e[0].message, /target must be a name/);
  assert.match(e[1].message, /period_ms must be a whole number from 1 to 10000/);
});

test('missing required parts are reported', () => {
  const e = errs('vigil: 1\ntarget: t\nattacks:\n  - hang: { process: x }\n');
  const msgs = e.map((x) => x.message).join('\n');
  assert.match(msgs, /contract is missing "deadline"/);
  assert.match(msgs, /hang is missing "ms"/);
});

test('escape needs an untrusted type and a policy', () => {
  const e = errs('vigil: 1\ntarget: t\ndeadline: { process: a, period_ms: 10 }\nattacks:\n  - escape: {}\n');
  const msgs = e.map((x) => x.message).join('\n');
  assert.match(msgs, /escape needs an "untrusted" section/);
  assert.match(msgs, /escape needs "policy"/);
});

test('YAML syntax errors give a line, not a stack trace', () => {
  const e = errs('vigil: 1\ntarget: t\nattacks: [1,\n');
  assert.ok(e.length >= 1);
  assert.match(e[0].message, /^YAML: /);
  assert.ok(e[0].line >= 1);
});

test('suggestions only for near misses', () => {
  assert.equal(suggest('deadlin', ['deadline', 'target']), 'deadline');
  assert.equal(suggest('banana', ['deadline', 'target']), null);
});

test('squeeze and policy_check parse; policy_check extra paths resolve next to the contract', async () => {
  const { loadContract } = await import('../lib/contract.mjs');
  const { contract, errors } = loadContract(`vigil: 1
target: t
deadline: { process: arm_ctl, period_ms: 100 }
policy: p.secpol
attacks:
  - squeeze: { periods_ms: [50, 10], load: true }
  - policy_check: { types: [arm_ctl_t], harness: [agent_t], extra: [x.secpol] }
`, 'contracts/c.yaml');
  assert.deepEqual(errors, []);
  assert.equal(contract.attacks[1].extra[0].replace(/\\/g, '/').endsWith('contracts/x.secpol'), true);
});

test('policy_check without a policy is an error that names the fix', async () => {
  const { loadContract } = await import('../lib/contract.mjs');
  const { errors } = loadContract(`vigil: 1
target: t
deadline: { process: arm_ctl, period_ms: 100 }
attacks:
  - policy_check: { types: [arm-ctl t] }
`, 'c.yaml');
  assert.ok(errors.some((e) => /policy_check needs "policy"/.test(e.message)));
  assert.ok(errors.some((e) => /types must be a list of names/.test(e.message)));
});

test('escape reach maps server names and /dev paths to types; bad entries name the fix', async () => {
  const { loadContract } = await import('../lib/contract.mjs');
  const head = 'vigil: 1\ntarget: t\ndeadline: { process: brake_ctl, period_ms: 10 }\nuntrusted: { process: ivi, type: ivi_t }\npolicy: p.secpol\nattacks:\n';
  const ok = loadContract(head + '  - escape: { command: brake, reach: { brake: brake_ctl_t, /dev/wheels: wheel_t } }\n', 'c.yaml');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.contract.attacks[0].reach, { brake: 'brake_ctl_t', '/dev/wheels': 'wheel_t' });
  const bad = loadContract(head + '  - escape: { reach: { "/dev/../x": wheel_t } }\n', 'c.yaml');
  assert.ok(bad.errors.some((e) => /reach must map/.test(e.message) && e.fix));
});
