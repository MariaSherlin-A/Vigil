#!/usr/bin/env node
// Vigil: write down what your QNX system must never do; Vigil attacks it until it finds where
// that breaks, and hands you the evidence in QNX's own formats.
//
//   node runner/vigil.mjs run contracts/arm.yaml      attack the running target, write the report
//   node runner/vigil.mjs check contracts/arm.yaml    check a contract without running it
//   node runner/vigil.mjs init [vigil.yaml]           write a commented starter contract
//   node runner/vigil.mjs agent "status"              send one command to the target's agent
//
// Exit codes: 0 every rule held, 1 at least one finding, 2 harness error (Vigil could not judge).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Agent, sleep } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';
import { HarnessError, traceName } from './lib/session.mjs';
import { loadContract, formatErrors, STARTER } from './lib/contract.mjs';
import { ATTACK_FUNCS, attackId, settle } from './lib/attacks.mjs';
import { buildReport, combineRuns, junitXml, exitCode, VIGIL_VERSION } from './lib/report.mjs';
import { measureKev } from './lib/measure.mjs';
import { buildTimeline, timelinePath } from './lib/timeline.mjs';
import zlib from 'node:zlib';

const HELP = `Vigil ${VIGIL_VERSION}: find where your QNX system breaks, before it does.

Usage:
  vigil run <contract.yaml> [options]   attack the running target and report
  vigil check <contract.yaml>           check a contract; errors name the line
  vigil init [file]                     write a commented starter contract (default vigil.yaml)
  vigil agent "<command>"               send one command to the target's agent, print the reply
  vigil timeline <evidence dir>         (re)write the viewer's timeline for each trace in a report

Options for run:
  --out <dir>       where the report and evidence go (default vigil-out/<target>-<time>)
  --only <ids>      run only these attacks (comma list of ids or kinds, e.g. hang,escape)
  --runs <n>        repeat each attack n times (overrides the contract)
  --image <file>    hash this QEMU disk image into the report's environment block
  --json            print report.json on stdout instead of the live lines
  --keep-text       keep traceprinter's text of each trace (large; re-creatable from the .kev)
  --host <h> --port <p>   agent address (default 127.0.0.1:5050)

Exit codes: 0 every rule held, 1 at least one finding, 2 harness error.
Outputs: report.json (vigil-report/1), junit.xml, one .kev kernel trace per attack, dumper cores.
SIMULATION targets in this repo drive no hardware. QEMU numbers are not a QNX benchmark.`;

function opts(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--json', '--help', '-h', '--version', '--keep-text'].includes(a)) o[a.replace(/^-+/, '')] = true;
    else if (a.startsWith('--')) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

const tty = (process.stdout.isTTY || !!process.env.FORCE_COLOR) && !process.env.NO_COLOR;   // FORCE_COLOR: a recorder or CI log that renders ANSI
const paint = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const VERDICT = { PASS: (s) => paint('32;1', s), FAIL: (s) => paint('31;1', s), ERROR: (s) => paint('33;1', s) };

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex');
}

function qemuVersion() {
  for (const exe of ['qemu-system-x86_64', 'C:/Program Files/qemu/qemu-system-x86_64.exe']) {
    try { return execFileSync(exe, ['--version'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0].trim(); } catch { /* next */ }
  }
  return null;
}

async function cmdRun(o) {
  const file = o._[1];
  if (!file) { console.error('usage: vigil run <contract.yaml>'); return 2; }
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); return 2; }
  const { contract, errors } = loadContract(text, file);
  if (!contract) { console.error(formatErrors(errors)); return 2; }
  if (o.runs) contract.runs = Number(o.runs);
  let attacks = contract.attacks;
  if (o.only) {
    const want = o.only.split(',');
    attacks = attacks.filter((a) => want.includes(a.kind) || want.includes(attackId(a, contract)));
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const outDir = path.resolve(o.out ?? path.join('vigil-out', `${contract.target}-${stamp}`));
  fs.mkdirSync(outDir, { recursive: true });
  const say = o.json ? () => {} : (s) => process.stdout.write(s);

  const agent = new Agent({ host: o.host ?? '127.0.0.1', port: Number(o.port ?? 5050) });
  let rx = null;
  const results = [];
  const startedAt = new Date();
  let env = null;
  try {
    rx = startReceiver(outDir);
    await rx.ready;
    await agent.connect();
    await agent.send('quiet on');
    env = await agent.send('env');
    if (!env.ok) throw new HarnessError(`the agent does not answer "env" (${env.err || env.what}): rebuild the image with this Vigil`);
    const { type, ok, host_ms, ...envFields } = env;
    env = envFields;
    say(`vigil ${VIGIL_VERSION}  target ${contract.target}  ${env.sysname} ${env.release} ${env.machine}, ` +
        `${env.cpus} CPU, security policy ${env.policy ? 'in force' : 'not in force'}\n`);
    say(`${contract.label ? contract.label + '\n' : ''}deadline: ${contract.deadline.process} every ${contract.deadline.period_ms} ms\n\n`);
    for (const a of attacks) {
      const id = attackId(a, contract);
      const runs = [];
      for (let n = 1; n <= contract.runs; n++) {
        const name = contract.runs > 1 ? `${id}-r${n}` : id;
        const fn = ATTACK_FUNCS[a.kind];
        const t0 = Date.now();
        if (tty && !o.json) say(`  ....  ${name}  running`);
        let r;
        if (!fn) {
          r = { verdict: 'ERROR', key: `attack "${a.kind}" is not available in this Vigil version`, rule: '', numbers: {} };
        } else {
          try {
            await settle(agent);
            r = await fn({ agent, rx, contract, env, outDir, contractFile: path.resolve(file) }, a, name);
          } catch (e) {
            r = { verdict: 'ERROR', key: e instanceof HarnessError ? e.message : `harness error: ${e.message}`, rule: '', numbers: {} };
            try { await agent.send('release'); } catch { /* agent gone */ }
          }
        }
        if (!o['keep-text']) {
          for (const f of fs.readdirSync(outDir)) {
            if (f.endsWith('.txt')) fs.rmSync(path.join(outDir, f));   // traceprinter text: large, re-creatable
          }
        }
        r.run = n;
        r.seconds = Math.round((Date.now() - t0) / 100) / 10;
        r.evidence = (r.evidence ?? []).map((p) => path.relative(outDir, p).replace(/\\/g, '/'));
        runs.push(r);
        try { await agent.send(`verdict ${traceName(name)} ${r.verdict.toLowerCase()}`); } catch { /* slog2 line best effort */ }
        say(`${tty && !o.json ? '\r\x1b[K' : ''}  ${VERDICT[r.verdict](r.verdict.padEnd(5))} ${name}  ${r.key}\n`);
      }
      results.push(combineRuns(id, a, runs));
    }
    await agent.send('quiet off');
  } catch (e) {
    results.push({ id: 'harness', attack: 'harness', verdict: 'ERROR', key: e.message, rule: 'Vigil reaches the target', runs: [] });
    say(`  ${VERDICT.ERROR('ERROR')} ${e.message}\n`);
  } finally {
    agent.close();
    if (rx) await rx.close();
  }
  const host = { os: `${os.type()} ${os.release()}`, node: process.version, qemu: qemuVersion(), cpus: os.cpus().length,
                 ...(o.image ? { image: { file: path.basename(o.image), sha256: sha256(o.image) } } : {}) };
  const report = buildReport({ contract, contractFile: path.relative(process.cwd(), path.resolve(file)).replace(/\\/g, '/'),
    contractSha: crypto.createHash('sha256').update(text).digest('hex'), env, host, startedAt, results,
    outDir: path.relative(process.cwd(), outDir).replace(/\\/g, '/') });
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'junit.xml'), junitXml(report));
  if (o.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    const s = report.summary;
    say(`\n  ${'result'.padEnd(6)} ${'attack'.padEnd(28)} key number\n`);
    for (const r of results) say(`  ${VERDICT[r.verdict](r.verdict.padEnd(6))} ${r.id.padEnd(28)} ${r.key}\n`);
    say(`\n  ${s.passed} passed, ${s.failed} finding${s.failed === 1 ? '' : 's'}, ${s.errors} harness error${s.errors === 1 ? '' : 's'}` +
        `  ->  exit ${s.exit_code}\n  evidence: ${report.evidence_dir}  (report.json, junit.xml, .kev traces)\n`);
  }
  return exitCode(results);
}

// Timelines for stored evidence: each .kev (or .kev.gz) a report names is measured again with
// the same code as `vigil run` and written as <name>.timeline.json beside it.
function cmdTimeline(o) {
  const dir = o._[1];
  if (!dir || !fs.existsSync(path.join(dir, 'report.json'))) { console.error('usage: vigil timeline <dir with report.json>'); return 2; }
  const rep = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const proc = rep.contract.deadline.process;
  let n = 0;
  for (const res of rep.results) for (const run of res.runs ?? []) for (const ev of run.evidence ?? []) {
    if (!ev.endsWith('.kev')) continue;
    const raw = path.join(dir, ev), gz = raw + '.gz';
    let kev = raw, tmp = null;
    if (!fs.existsSync(raw)) {
      if (!fs.existsSync(gz)) continue;
      tmp = path.join(os.tmpdir(), `vigil-${process.pid}-${path.basename(ev)}`);
      fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(gz)));
      kev = tmp;
    }
    // squeeze traces are one per period, named ...-<period>ms.kev
    const sq = res.attack === 'squeeze' ? /-(\d+)ms\.kev$/.exec(ev) : null;
    const period_us = (sq ? Number(sq[1]) : rep.contract.deadline.period_ms) * 1000;
    try {
      const m = measureKev(kev, { process: proc, period_us });
      const tl = buildTimeline(m, { source: path.basename(ev) });
      fs.writeFileSync(timelinePath(raw), JSON.stringify(tl));
      console.log(`  ${path.basename(timelinePath(raw)).padEnd(48)} ${tl.steps.length} steps, ${tl.lanes.map((l) => l.process).join(', ')}`);
      n++;
    } finally {
      if (tmp) for (const f of [tmp, tmp.replace(/\.kev$/, '.txt')]) fs.rmSync(f, { force: true });
    }
  }
  console.log(`${n} timeline${n === 1 ? '' : 's'} written in ${dir}`);
  return 0;
}

function cmdCheck(o) {
  const file = o._[1];
  if (!file) { console.error('usage: vigil check <contract.yaml>'); return 2; }
  const { contract, errors } = loadContract(fs.readFileSync(file, 'utf8'), file);
  if (!contract) { console.error(formatErrors(errors)); return 2; }
  console.log(`${file}: ok. target ${contract.target}, deadline ${contract.deadline.process} ${contract.deadline.period_ms} ms, ` +
              `${contract.attacks.length} attacks: ${contract.attacks.map((a) => attackId(a, contract)).join(', ')}`);
  return 0;
}

function cmdInit(o) {
  const file = o._[1] ?? 'vigil.yaml';
  if (fs.existsSync(file)) { console.error(`${file} exists; not overwriting it`); return 2; }
  fs.writeFileSync(file, STARTER);
  console.log(`wrote ${file}. Edit the process names, then: vigil check ${file}`);
  return 0;
}

async function cmdAgent(o) {
  const cmd = o._.slice(1).join(' ');
  if (!cmd) { console.error('usage: vigil agent "<command>"'); return 2; }
  const agent = new Agent({ host: o.host ?? '127.0.0.1', port: Number(o.port ?? 5050) });
  try {
    await agent.connect();
    const r = await agent.send(cmd);
    console.log(JSON.stringify(r));
    await sleep(100);
    return r.ok === false ? 1 : 0;
  } catch (e) {
    console.error(e.message);
    return 2;
  } finally { agent.close(); }
}

const o = opts(process.argv.slice(2));
const sub = o._[0];
let code;
if (o.version) { console.log(VIGIL_VERSION); code = 0; }
else if (o.help || o.h || !sub) { console.log(HELP); code = sub || o.help || o.h ? 0 : 2; }
else if (sub === 'run') code = await cmdRun(o);
else if (sub === 'check') code = cmdCheck(o);
else if (sub === 'init') code = cmdInit(o);
else if (sub === 'agent') code = await cmdAgent(o);
else if (sub === 'timeline') code = cmdTimeline(o);
else { console.error(`unknown command "${sub}". Try: vigil --help`); code = 2; }
process.exit(code);
