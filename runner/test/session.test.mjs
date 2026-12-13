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

test('long names that differ only in the middle stay apart (B7 follow-up)', () => {
  const a = traceName('crash-sensor_aaaaaaaa_one_xyz_lef');
  const b = traceName('crash-sensor_aaaaaaaa_two_xyz_lef');
  assert.ok(a.length <= TRACE_NAME_MAX && b.length <= TRACE_NAME_MAX);
  assert.notEqual(a, b);
  assert.equal(traceName('crash-sensor_aaaaaaaa_one_xyz_lef'), a);   // stable: same name, same result
});

test('every run name an attack can produce fits the agent (crash core file, verdict line)', () => {
  const process = 'front_left_wheel_speed_sensor_x';               // 31: the longest name a contract allows
  for (const n of [`crash-${process}`, `crash-${process}-r12`, `escape-${process}`, `storm-p10-15-20-25-30-35-40-r3`]) {
    const t = traceName(n);
    assert.ok(t.length <= TRACE_NAME_MAX, `${t} is ${t.length}`);
    assert.match(t, /^[A-Za-z0-9_.-]+$/);
  }
});
