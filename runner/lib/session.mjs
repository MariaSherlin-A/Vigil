// Vigil: one traced run on the target, phase by phase, with no polling of the target.
//
//   const r = await tracedRun({ agent, rx, name, phases, process: 'arm_ctl', period_us: 100000 });
//
// phases: [{ label, attack?: 'hang joint_sensor 3000', ms }]. For each phase the agent writes a
// mark into the kernel trace, then starts the attack; after the last phase an "end" mark.
// The trace is uploaded by the agent, printed with traceprinter and measured per phase.
// A missing phase mark makes the run a harness error (thrown), never a result.
import { sleep } from './agent.mjs';
import fs from 'node:fs';
import { measureText, printKev } from './measure.mjs';
import { buildTimeline, timelinePath } from './timeline.mjs';

export class HarnessError extends Error {}

// The agent takes trace names of at most 31 characters (VG_NAME_MAX in target/vg_tools.h).
// A longer name keeps its start and its tail (the run and the squeeze period, "-r1-100ms"),
// joined by a dot, so names stay unique and `vigil timeline` still reads the period.
// Found by B7: squeeze with --runs 5 asked for "squeeze-50-20-10-5-2-1ms-r1-100ms" (33).
export const TRACE_NAME_MAX = 31;
export function traceName(name) {
  if (name.length <= TRACE_NAME_MAX) return name;
  const tail = 12;
  return `${name.slice(0, TRACE_NAME_MAX - tail - 1)}.${name.slice(-tail)}`;
}

export async function tracedRun({ agent, rx, name, phases, process: proc, period_us, full = false,
                                  setup = [], warmupMs = 3000, onLine = () => {} }) {
  name = traceName(name);
  const traceS = Math.ceil((warmupMs + 500 + phases.reduce((a, p) => a + p.ms, 0)) / 1000) + 3;
  const must = async (cmd) => {
    const r = await agent.send(cmd);
    onLine(cmd, r);
    if (!r.ok) throw new HarnessError(`"${cmd}" failed on the target: ${r.err || 'refused'}`);
    return r;
  };
  await must('quiet on');                        // polling changes what is measured (G1)
  for (const c of setup) await must(c);
  await must(`trace ${traceS} ${name}${full ? ' full' : ''}`);
  await sleep(warmupMs);                         // user events in the first ~1.5 s are lost (G3)
  await must('mark start');
  const started = [];
  for (const ph of phases) {
    await must(`mark ${ph.label}`);
    if (ph.attack) started.push(await must(ph.attack));
    await sleep(ph.ms);
  }
  await must('mark end');
  const statsTick = agent.waitFor((o) => o.type === 'tick', 5000, 'stats');
  await must('stats');
  const finalStats = await statsTick;
  const kev = await rx.waitFor(`${name}.kev`, (traceS + 90) * 1000);
  const text = printKev(kev);
  const m = measureText(text, { process: proc, period_us });
  const missing = ['start', ...phases.map((p) => p.label), 'end'].filter((l) => !m.marks.some((x) => x.label === l));
  if (missing.length) throw new HarnessError(`marks missing from the trace: ${missing.join(', ')}`);
  // The report viewer's timeline (steps, marks, thread lanes), next to the trace it came from.
  fs.writeFileSync(timelinePath(kev), JSON.stringify(buildTimeline(m, { source: kev.split(/[\\/]/).pop() })));
  return { kev, measure: m, finalStats, started };
}
