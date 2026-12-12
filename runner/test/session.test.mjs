import test from 'node:test';
import assert from 'node:assert/strict';
import { traceName, TRACE_NAME_MAX } from '../lib/session.mjs';

test('trace names within the agent limit are kept as they are', () => {
  assert.equal(traceName('hang-joint_sensor-r5'), 'hang-joint_sensor-r5');
  assert.equal(traceName('squeeze-50-20-10-5-2-1ms-100ms'), 'squeeze-50-20-10-5-2-1ms-100ms');
});

test('a long trace name is shortened, keeping its run and period (B7)', () => {
  const a = traceName('squeeze-50-20-10-5-2-1ms-r1-100ms');
  const b = traceName('squeeze-50-20-10-5-2-1ms-r2-100ms');
  assert.ok(a.length <= TRACE_NAME_MAX);
  assert.match(a, /-r1-100ms$/);
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_.-]+$/);                 // the agent's ok_name() alphabet
  assert.equal(/-(\d+)ms$/.exec(a)[1], '100');          // vigil timeline reads the period from here
});
