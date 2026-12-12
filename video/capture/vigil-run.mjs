// Records a real `vigil run` for the film: every byte the CLI prints, with the time it arrived.
// Nothing is written by hand: the film replays this log at its true pace (long idle waits may be
// cut, and the cut is shown). FORCE_COLOR makes the CLI print exactly what a terminal shows.
//
//   node video/capture/vigil-run.mjs <out.json> <vigil args...>
//   node video/capture/vigil-run.mjs video/public/rec/run-before.json run contracts/arm.yaml --out ...
//
// Writes { command, started, chunks: [[seconds, text], ...], exit }.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [out, ...args] = process.argv.slice(2);
if (!out || !args.length) { console.error('usage: node video/capture/vigil-run.mjs <out.json> <vigil args...>'); process.exit(2); }
const command = `vigil ${args.filter((a, i) => !(args[i - 1] === '--out' || a === '--out' || args[i - 1] === '--image' || a === '--image')).join(' ')}`;
const started = new Date().toISOString();
const t0 = process.hrtime.bigint();
const chunks = [];
const child = spawn(process.execPath, ['runner/vigil.mjs', ...args], { env: { ...process.env, FORCE_COLOR: '1' } });
const take = (d) => { const s = d.toString('utf8'); chunks.push([Number(process.hrtime.bigint() - t0) / 1e9, s]); process.stdout.write(s); };
child.stdout.on('data', take);
child.stderr.on('data', take);
child.on('close', (code) => {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ command, started, chunks, exit: code }, null, 1));
  console.log(`\nrecorded ${chunks.length} chunks, exit ${code} -> ${out}`);
  process.exit(0);
});
