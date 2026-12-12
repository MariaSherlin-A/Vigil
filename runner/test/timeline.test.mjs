// Vigil: the report viewer's timeline compaction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compact, timelinePath } from '../lib/timeline.mjs';

test('a slot takes the busiest state seen in it, so a short run is still drawn', () => {
  assert.deepEqual(compact([[0, 0.03, 'blocked'], [0.03, 0.05, 'run'], [0.05, 0.1, 'blocked']], 0.1),
    [[0, 0.1, 'run']]);
});

test('equal neighbours merge and a long span is one entry', () => {
  assert.deepEqual(compact([[0, 0.2, 'run'], [0.2, 5, 'stopped'], [5, 5.05, 'gone']], 0.1),
    [[0, 0.2, 'run'], [0.2, 5, 'stopped'], [5, 5.1, 'gone']]);
});

test('timeline file sits beside its trace', () => {
  assert.equal(timelinePath('out/hang-x.kev'), 'out/hang-x.timeline.json');
  assert.equal(timelinePath('out/hang-x.kev.gz'), 'out/hang-x.timeline.json');
});
