// Vigil: bake the real reports into the website (dashboard/public/reports). It copies files and
// never edits a number: report.json, the timelines, escape and policy-check tables, junit.xml,
// and the contracts the reports were run from. The raw .kev traces stay in docs/evidence (too
// large for the site); the viewer names them as the source of each number.
//
//   node tools/site-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dashboard', 'public', 'reports');

// Which reports the site carries. `pair` links a before run to its after run for the diff.
const REPORTS = [
  { id: 'arm-before', dir: 'docs/evidence/selftest/before', title: 'Robot arm, before the fixes', system: 'Robot arm', stage: 'before', pair: 'arm-after',
    setup: 'Image vm: no security policy, heartbeat watchdog off, no time limit on sensor calls, arm_ctl at priority 12 (below the AI).' },
  { id: 'arm-after', dir: 'docs/evidence/selftest/after', title: 'Robot arm, after the fixes', system: 'Robot arm', stage: 'after', pair: 'arm-before',
    setup: 'Image vm-secure: recorded security policy enforced, heartbeat watchdog on, 20 ms limit on every sensor call, arm_ctl at priority 24.' },
  { id: 'brake-before', dir: 'docs/evidence/g8/before', title: 'Brake loop, before the fixes', system: 'Brake loop', stage: 'before', pair: 'brake-after',
    setup: 'Image vm-brake: no security policy, no supervisor for the wheel driver.' },
  { id: 'brake-after', dir: 'docs/evidence/g8/after', title: 'Brake loop, after the fixes', system: 'Brake loop', stage: 'after', pair: 'brake-before',
    setup: 'Image vm-brake-secure: recorded security policy enforced, brake_sup restarts the wheel driver.' },
  { id: 'qnx-services', dir: 'docs/evidence/g9', title: 'QNX services in the arm image', system: 'QNX services', stage: 'finding', pair: null,
    setup: 'Image vm: Vigil freezes and crashes two services the image starts for itself (slogger2, random) while the arm loop runs. FAILs are image setup findings, not QNX defects.' },
];

const KEEP = /^(report\.json|junit\.xml|.*\.timeline\.json|escape-.*\.json|policy-check\.json)$/;

fs.rmSync(OUT, { recursive: true, force: true });
const index = [];
for (const r of REPORTS) {
  const src = path.join(ROOT, r.dir);
  const dst = path.join(OUT, r.id);
  fs.mkdirSync(dst, { recursive: true });
  const files = fs.readdirSync(src).filter((f) => KEEP.test(f));
  for (const f of files) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  const rep = JSON.parse(fs.readFileSync(path.join(src, 'report.json'), 'utf8'));
  const contract = rep.contract.file;
  const cdst = path.join(OUT, 'contracts', path.basename(contract));
  fs.mkdirSync(path.dirname(cdst), { recursive: true });
  fs.copyFileSync(path.join(ROOT, contract), cdst);
  index.push({ ...r, target: rep.target, contract, summary: rep.summary, finished: rep.finished,
               policy_in_force: rep.environment?.target?.policy ?? null, files: files.sort() });
  console.log(`  ${r.id.padEnd(14)} ${files.length} files from ${r.dir}`);
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
console.log(`${index.length} reports -> dashboard/public/reports`);
