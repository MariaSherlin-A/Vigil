// Vigil: verdict logic, exit codes, report schema and JUnit output (B3, B4, B6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitCode, spread, combineRuns, buildReport, junitXml, SCHEMA } from '../lib/report.mjs';
import { attackId } from '../lib/attacks.mjs';

const R = (verdict, numbers = {}) => ({ verdict, key: `k-${verdict}`, rule: 'r', numbers, seconds: 1 });

test('exit code: 0 all pass, 1 any finding, 2 any harness error (error wins)', () => {
  assert.equal(exitCode([R('PASS'), R('PASS')]), 0);
  assert.equal(exitCode([R('PASS'), R('FAIL')]), 1);
  assert.equal(exitCode([R('FAIL'), R('ERROR')]), 2);
  assert.equal(exitCode([]), 0);
});

test('several runs: the worst verdict counts, numbers get min/median/p99/max', () => {
  const c = combineRuns('hang-x', { kind: 'hang', process: 'x', ms: 10, line: 4 },
    [R('PASS', { misses: 0 }), R('FAIL', { misses: 3 }), R('PASS', { misses: 1 })]);
  assert.equal(c.verdict, 'FAIL');
  assert.equal(c.key, 'k-FAIL (worst of 3 runs)');
  assert.deepEqual(c.stats.misses, { n: 3, min: 0, median: 1, p99: 3, max: 3 });
  assert.equal(c.contract_line, 4);
  assert.deepEqual(c.params, { process: 'x', ms: 10 });
});

test('spread skips missing values', () => {
  assert.deepEqual(spread([5, null, 1]), { n: 2, min: 1, median: 1, p99: 5, max: 5 });
  assert.equal(spread([null]), null);
});

test('report.json carries the schema, summary and environment', () => {
  const results = [combineRuns('a', { kind: 'hang', process: 'p', ms: 1, line: 1 }, [R('PASS')]),
                   combineRuns('b', { kind: 'escape', line: 2 }, [R('FAIL')])];
  const rep = buildReport({ contract: { target: 't', label: 'SIMULATION', deadline: { process: 'p', period_ms: 10 }, runs: 1 },
    contractFile: 'c.yaml', contractSha: 'x', env: { sysname: 'QNX', release: '8.0.0' }, host: { node: 'v20' },
    startedAt: new Date(Date.now() - 1000), results, outDir: 'out' });
  assert.equal(rep.schema, SCHEMA);
  assert.deepEqual(rep.summary, { tests: 2, passed: 1, failed: 1, errors: 0, exit_code: 1 });
  for (const k of ['vigil_version', 'target', 'label', 'contract', 'started', 'finished', 'environment', 'results', 'evidence_dir']) {
    assert.ok(k in rep, k);
  }
  const xml = junitXml(rep);
  assert.match(xml, /<testsuite name="t" tests="2" failures="1" errors="0"/);
  assert.match(xml, /<testcase classname="vigil.t" name="b"[^>]*>\s*<failure message="k-FAIL"/);
  assert.doesNotMatch(xml, /name="a"[^>]*>\s*<failure/);
});

test('JUnit text is escaped', () => {
  const rep = buildReport({ contract: { target: 't', deadline: {}, runs: 1 }, contractFile: 'c', contractSha: 'x', env: {},
    host: {}, startedAt: new Date(), outDir: 'o',
    results: [combineRuns('a<b', { kind: 'hang', line: 1 }, [{ ...R('FAIL'), key: 'x < y & "z"' }])] });
  const xml = junitXml(rep);
  assert.match(xml, /name="a&lt;b"/);
  assert.match(xml, /message="x &lt; y &amp; &quot;z&quot;"/);
});

test('attack ids are stable names the agent accepts', () => {
  const c = { untrusted: { type: 'vision_ai_t' } };
  assert.equal(attackId({ kind: 'hang', process: 'joint_sensor' }, c), 'hang-joint_sensor');
  assert.equal(attackId({ kind: 'storm', priorities: [10, 15] }, c), 'storm-p10-15');
  assert.equal(attackId({ kind: 'escape' }, c), 'escape-vision_ai_t');
  for (const id of ['hang-joint_sensor', 'storm-p10-15', 'escape-vision_ai_t']) assert.match(id, /^[A-Za-z0-9_-]{1,31}$/);
});
