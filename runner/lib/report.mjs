// Vigil: report.json (schema vigil-report/1, see docs/REPORT-SCHEMA.md) and JUnit XML,
// so CI systems (Jenkins, GitLab CI, GitHub Actions) show Vigil findings as test results.
export const SCHEMA = 'vigil-report/1';
export const VIGIL_VERSION = '0.3.0';

export function exitCode(results) {
  if (results.some((r) => r.verdict === 'ERROR')) return 2;
  if (results.some((r) => r.verdict === 'FAIL')) return 1;
  return 0;
}

// min / median / p99 / max of a list of numbers (B7). null entries are skipped.
export function spread(values) {
  const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (q) => v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)];
  return { n: v.length, min: v[0], median: v[Math.floor((v.length - 1) / 2)], p99: at(0.99), max: v[v.length - 1] };
}

// One contract attack, possibly run several times -> one result.
export function combineRuns(id, attack, runs) {
  const verdict = runs.some((r) => r.verdict === 'ERROR') ? 'ERROR'
    : runs.some((r) => r.verdict === 'FAIL') ? 'FAIL' : 'PASS';
  const first = runs.find((r) => r.verdict === verdict) ?? runs[0];
  const keys = new Set(runs.flatMap((r) => Object.keys(r.numbers ?? {})));
  const stats = {};
  for (const k of keys) {
    const s = spread(runs.map((r) => r.numbers?.[k]));
    if (s && runs.length > 1) stats[k] = s;
  }
  const { line, kind, ...params } = attack;
  return {
    id, attack: kind, params, contract_line: line, verdict,
    key: runs.length > 1 ? `${first.key} (worst of ${runs.length} runs)` : first.key,
    rule: first.rule, runs, ...(Object.keys(stats).length ? { stats } : {}),
  };
}

export function buildReport({ contract, contractFile, contractSha, env, host, startedAt, results, outDir }) {
  const finished = new Date();
  const count = (v) => results.filter((r) => r.verdict === v).length;
  return {
    schema: SCHEMA,
    vigil_version: VIGIL_VERSION,
    target: contract.target,
    label: contract.label || 'SIMULATION',
    contract: { file: contractFile, sha256: contractSha, deadline: contract.deadline, untrusted: contract.untrusted ?? null,
                policy: contract.policy ?? null, runs: contract.runs },
    started: startedAt.toISOString(),
    finished: finished.toISOString(),
    duration_s: Math.round((finished - startedAt) / 100) / 10,
    environment: { target: env, host, note: 'Numbers are this system\'s own deadlines on this machine. QEMU numbers are emulator numbers, not a benchmark of QNX.' },
    summary: { tests: results.length, passed: count('PASS'), failed: count('FAIL'), errors: count('ERROR'), exit_code: exitCode(results) },
    results,
    evidence_dir: outDir,
  };
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function junitXml(report) {
  const secs = (r) => (r.runs ?? []).reduce((s, x) => s + (x.seconds ?? 0), 0).toFixed(1);
  const cases = report.results.map((r) => {
    const body = r.verdict === 'FAIL'
      ? `\n      <failure message="${esc(r.key)}" type="vigil.finding">${esc(r.rule)}\n${esc(r.key)}</failure>`
      : r.verdict === 'ERROR'
        ? `\n      <error message="${esc(r.key)}" type="vigil.harness_error">${esc(r.key)}</error>`
        : '';
    return `    <testcase classname="vigil.${esc(report.target)}" name="${esc(r.id)}" time="${secs(r)}">` +
           `${body}\n      <system-out>${esc(r.rule)}: ${esc(r.key)}</system-out>\n    </testcase>`;
  }).join('\n');
  const s = report.summary;
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<testsuites name="vigil" tests="${s.tests}" failures="${s.failed}" errors="${s.errors}" time="${report.duration_s}">\n` +
    `  <testsuite name="${esc(report.target)}" tests="${s.tests}" failures="${s.failed}" errors="${s.errors}" ` +
    `time="${report.duration_s}" timestamp="${esc(report.started)}">\n` +
    `    <properties>\n      <property name="schema" value="${SCHEMA}"/>\n` +
    `      <property name="label" value="${esc(report.label)}"/>\n` +
    `      <property name="qnx" value="${esc(`${report.environment.target?.sysname ?? ''} ${report.environment.target?.release ?? ''}`)}"/>\n` +
    `    </properties>\n${cases}\n  </testsuite>\n</testsuites>\n`;
}
