// Vigil: unit tests for the static policy check (G7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkPolicy, parseBlocks } from '../lib/policycheck.mjs';

const OPTS = { types: ['arm_ctl_t', 'vision_ai_t'], harness: ['agent_t'], untrusted: 'vision_ai_t' };
const files = (text, file = 'p.secpol') => [{ file, text }];

test('a narrow policy has no findings in the app types', () => {
  const r = checkPolicy(files(`
allow arm_ctl_t self:ability { prot_exec public_channel channel_connect:guardian_t };
allow vision_ai_t self:ability { nonroot prot_exec public_channel channel_connect:arm_ctl_t };
allow agent_t self:ability { trace };`), OPTS);
  assert.equal(r.findings.filter((f) => f.role === 'app').length, 0);
  assert.deepEqual(r.reach.vision_ai_t, ['arm_ctl_t']);
  assert.equal(r.findings[0].role, 'harness');
});

test('channel_connect with no target list is high: it reaches every server', () => {
  const r = checkPolicy(files('allow vision_ai_t self:ability { channel_connect };'), OPTS);
  assert.equal(r.findings[0].severity, 'high');
  assert.deepEqual(r.reach.vision_ai_t, ['(any)']);
});

test('a range lowers severity one step; nonroot and line are reported', () => {
  const r = checkPolicy(files('\n\nallow arm_ctl_t self:ability {\n nonroot\n setuid:501\n mem_phys\n};'), OPTS);
  const su = r.findings.find((f) => f.right === 'setuid:501');
  const mp = r.findings.find((f) => f.right === 'mem_phys');
  assert.equal(su.severity, 'medium');
  assert.equal(mp.severity, 'high');
  assert.equal(mp.nonroot, true);
  assert.equal(mp.line, 3);
});

test('spawn is flagged only on the untrusted type', () => {
  const r = checkPolicy(files('allow arm_ctl_t self:ability { spawn };\nallow vision_ai_t self:ability { spawn };'), OPTS);
  assert.deepEqual(r.findings.map((f) => f.type), ['vision_ai_t']);
});

test('rights inside comments are ignored, and missing types are reported', () => {
  const r = checkPolicy(files('# allow arm_ctl_t self:ability { io };\nallow arm_ctl_t self:ability { prot_exec };'), OPTS);
  assert.equal(r.findings.length, 0);
  assert.deepEqual(r.missing, ['vision_ai_t', 'agent_t']);
});

test('test-only files are marked', () => {
  const r = checkPolicy([{ file: 't.secpol', text: 'allow agent_t self:ability { settypeid:vision_ai_t };' }],
                        { ...OPTS, types: [], testOnly: ['t.secpol'] });
  assert.equal(r.findings[0].test_only, true);
});

test('the recorded robot-arm policy: app types clean, untrusted type reaches only arm_ctl_t', () => {
  const p = new URL('../../image/policy/vigil-recorded.secpol', import.meta.url);
  const r = checkPolicy(files(fs.readFileSync(p, 'utf8')), { ...OPTS, types: ['arm_ctl_t', 'guardian_t', 'vision_ai_t'] });
  assert.equal(r.findings.filter((f) => f.role === 'app' && f.severity === 'high').length, 0);
  assert.deepEqual(r.reach.vision_ai_t, ['arm_ctl_t']);
  assert.ok(parseBlocks('x', fs.readFileSync(p, 'utf8')).length > 20);
});
