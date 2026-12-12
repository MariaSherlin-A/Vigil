// Vigil B7: what does Vigil's kernel trace cost the system under test?
//
//   node runner/b7-overhead.mjs <out.json> [pairs=6] [window_s=20]
//
// Measured by arm_ctl itself, not by the trace: arm_ctl counts its own steps, misses, worst
// lateness and a lateness histogram (ClockCycles against its own schedule). For each pair, one
// window with tracelogger running (as Vigil runs it for an attack, -F1 -F2 into /dev/shmem) and
// one without; the order alternates so a slow drift of the emulator does not favour one side.
// The agent's polling is off (quiet on) in both: only the trace differs.
// Each traced window's .kev upload is waited for before the next window starts.
// SIMULATION: QEMU numbers, the arm's own deadlines, not a benchmark of QNX.
import fs from 'node:fs';
import path from 'node:path';
import { Agent, sleep } from './lib/agent.mjs';
import { startReceiver } from './lib/receiver.mjs';

const [out, pairsArg = '6', winArg = '20'] = process.argv.slice(2);
if (!out) { console.error('usage: node runner/b7-overhead.mjs <out.json> [pairs] [window_s]'); process.exit(2); }
const pairs = Number(pairsArg), winS = Number(winArg);

const agent = await new Agent().connect();
const rx = startReceiver(path.join('captures', 'b7'));
await rx.ready;
const must = async (cmd) => { const r = await agent.send(cmd); if (!r.ok) throw new Error(`${cmd}: ${r.err}`); return r; };
const stats = async () => {
  const tick = agent.waitFor((o) => o.type === 'tick' && o.arm, 5000, 'stats');
  await must('stats');
  return (await tick).arm;
};

await must('quiet on');
const env = (await agent.send('env'));
const windows = [];
for (let i = 0; i < pairs; i++) {
  const order = i % 2 ? ['on', 'off'] : ['off', 'on'];
  for (const mode of order) {
    let name = null;
    if (mode === 'on') {
      name = `b7-trace-${i}`;
      await must(`trace ${winS + 4} ${name}`);
      await sleep(2000);                          // tracelogger running before the window opens
    }
    await must('reset');
    const t0 = Date.now();
    await sleep(winS * 1000);
    const a = await stats();
    const w = { pair: i, trace: mode, host_ms: Date.now() - t0, cycles: a.cycles, misses: a.misses,
                max_late_us: a.max_late_us, hist: a.hist, period_us: a.period_us, prio: a.prio };
    windows.push(w);
    console.log(`pair ${i} trace ${mode.padEnd(3)} cycles ${w.cycles} misses ${w.misses} max_late ${w.max_late_us} us hist ${w.hist.join(',')}`);
    if (name) await rx.waitFor(`${name}.kev`, 120000);   // upload done before the next window
  }
}
await must('quiet off');
agent.close();
rx.close?.();

const edges = [100, 250, 500, 1000, 2000, 5000, 10000];
const sum = (mode) => {
  const ws = windows.filter((w) => w.trace === mode);
  const hist = edges.concat([Infinity]).map((_, k) => ws.reduce((s, w) => s + w.hist[k], 0));
  const cycles = ws.reduce((s, w) => s + w.cycles, 0);
  const maxes = ws.map((w) => w.max_late_us).sort((x, y) => x - y);
  return { windows: ws.length, cycles, misses: ws.reduce((s, w) => s + w.misses, 0),
           max_late_us: { min: maxes[0], median: maxes[Math.floor((maxes.length - 1) / 2)], max: maxes[maxes.length - 1] },
           hist, late_over_1ms: hist.slice(4).reduce((s, x) => s + x, 0) };
};
const result = {
  test: 'b7-trace-overhead',
  label: 'SIMULATION robot arm, QEMU x86_64. arm_ctl\'s own counters (lateness of each step\'s start against its schedule), trace on vs off. Not a QNX benchmark.',
  method: { pairs, window_s: winS, polling: 'off (quiet on) in every window', trace: 'tracelogger -w -F1 -F2 into /dev/shmem, as for an attack', order: 'alternating per pair' },
  hist_upper_edges_us: edges,
  environment: env,
  summary: { off: sum('off'), on: sum('on') },
  windows,
};
fs.writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result.summary, null, 1));
process.exit(0);
