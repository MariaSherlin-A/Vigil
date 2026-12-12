// Vigil: unit tests for the security-policy reader used by the escape test (G5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSecpol, granted } from '../lib/secpol.mjs';

const POL = `
# comment: allow fake_t self:ability { spawn };
allow vision_ai_t self:ability {
    nonroot
    prot_exec
    public_channel
};
allow agent_t self:ability {
    xprocess_query:20-22,501
    channel_connect:io_sock_t,arm_ctl_t
};
allow agent_t self:ability {
    settypeid:vision_ai_t
};
`;

test('rights come only from allow ... self:ability blocks, never from comments', () => {
  const p = parseSecpol(POL);
  assert.equal(granted(p, 'vision_ai_t', 'public_channel').granted, true);
  assert.equal(granted(p, 'vision_ai_t', 'spawn').granted, false);
  assert.equal(p.types.has('fake_t'), false);
});

test('channel_connect is granted per target type', () => {
  const p = parseSecpol(POL);
  assert.equal(granted(p, 'agent_t', 'channel_connect:arm_ctl_t').granted, true);
  assert.equal(granted(p, 'agent_t', 'channel_connect:guardian_t').granted, false);
  assert.equal(granted(p, 'vision_ai_t', 'channel_connect:arm_ctl_t').granted, false);
});

test('blocks for the same type add up; ranges are kept', () => {
  const p = parseSecpol(POL);
  assert.deepEqual(granted(p, 'agent_t', 'xprocess_query'), { granted: true, range: '20-22,501' });
  assert.equal(granted(p, 'agent_t', 'settypeid').granted, true);
});
