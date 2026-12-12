'use client';
// Inside Vigil: the real moving parts, host and QNX target, as a map you can click. "Follow one
// attack" walks the hang attack through every part in order. Files and APIs are the repo's own.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

type Node = { id: string; col: 'host' | 'wire' | 'vigil' | 'sys'; name: string; sub: string; file: string; api: string; does: string };
const NODES: Node[] = [
  { id: 'contract', col: 'host', name: 'vigil.yaml', sub: 'the contract', file: 'runner/lib/contract.mjs', api: 'YAML, schema-checked',
    does: 'What the system must never do: the loop and its deadline, the program not to trust, the attacks. Every mistake is reported with its line and the fix.' },
  { id: 'runner', col: 'host', name: 'vigil run', sub: 'host runner, Node.js', file: 'runner/vigil.mjs, runner/lib/attacks.mjs, session.mjs', api: 'one traced session per attack',
    does: 'Runs each attack in phases (baseline, attack, after), marks each phase in the kernel trace, and always cleans up: priorities, periods and frozen processes are restored.' },
  { id: 'measure', col: 'host', name: 'deadline rule', sub: 'from the kernel trace', file: 'runner/lib/kev.mjs, steps.mjs, measure.mjs', api: 'traceprinter (QNX host tool)',
    does: 'Pairs each timer expiry of the loop with the step it started. A step must end within one period of its own expiry, or it is a miss. No change to the program under test.' },
  { id: 'report', col: 'host', name: 'report.json · junit.xml', sub: 'and an exit code', file: 'runner/lib/report.mjs, timeline.mjs', api: 'vigil-report/1, JUnit XML',
    does: 'A versioned report with every number, JUnit so any CI shows findings as failed tests, a timeline per trace for the viewer, and exit 0 / 1 / 2.' },
  { id: 'tcp', col: 'wire', name: 'TCP 5050', sub: 'QEMU port forward', file: 'runner/lib/agent.mjs', api: 'one command per line, JSON replies',
    does: 'The only way in from the host: whitelisted commands with a length limit. Traces come back over HTTP (curl -T from the guest).' },
  { id: 'agent', col: 'vigil', name: 'agent · /dev/vigil', sub: 'Vigil on the target', file: 'target/agent.c, agent_rm.c, agent_atk.c, agent_sys.c', api: 'resmgr_attach, iofunc, MsgSend',
    does: 'A QNX resource manager: echo "hang joint_sensor 3000" > /dev/vigil works from the shell. Commands the loop and its supervisor over native message passing; puts back what it changed on release, disconnect or SIGTERM.' },
  { id: 'tools', col: 'vigil', name: 'vg_hold · vg_storm', sub: 'attack tools', file: 'target/vg_hold.c, target/vg_storm.c', api: 'SIGSTOP / SIGCONT, SCHED_FIFO threads',
    does: 'vg_hold freezes a process for N ms, then sends SIGCONT (on SIGTERM too; if vg_hold is killed, the agent sends it). vg_storm burns CPU at chosen priorities, started as the untrusted program\'s own type.' },
  { id: 'probe', col: 'vigil', name: 'vg_probe', sub: 'started AS the untrusted type', file: 'target/vg_probe.c, target/agent_atk.c', api: 'posix_spawn + secpol_posix_spawnattr_settypeid',
    does: 'Runs with exactly the AI\'s security type and user id, then tries every right its policy does not grant: channels, devices, disk, console, network, signals, priority, spawn.' },
  { id: 'trace', col: 'vigil', name: 'tracelogger', sub: 'kernel trace + Vigil marks', file: 'target/agent_atk.c', api: 'tracelogger, TraceEvent()',
    does: 'QNX records every thread state change; Vigil writes its phase marks into the same stream with TraceEvent. The .kev file is the evidence, readable by QNX\'s own tools.' },
  { id: 'dumper', col: 'vigil', name: 'dumper', sub: 'QNX core files', file: 'image/policy/vigil-additions.secpol', api: 'dumper',
    does: 'Writes the crashed driver\'s core file, kept as evidence. Under the recorded policy it could not, a finding Vigil made and fixed in the policy.' },
  { id: 'loop', col: 'sys', name: 'arm_ctl', sub: '100 ms safety loop', file: 'target/arm_ctl.c', api: 'timer pulse, MsgReceive, TimerTimeout, SCHED_FIFO',
    does: 'The loop that must never be late. Vigil does not change it: every deadline is judged from the kernel trace.' },
  { id: 'driver', col: 'sys', name: 'joint_sensor', sub: '/dev/joints driver', file: 'target/joint_sensor.c', api: 'resmgr_attach, ChannelCreate',
    does: 'The sensor driver the loop reads every step. What Vigil crashes and freezes.' },
  { id: 'guardian', col: 'sys', name: 'guardian', sub: 'supervisor + watchdog', file: 'target/guardian.c', api: 'posix_spawn, heartbeat every 20 ms',
    does: 'Restarts the driver when it dies; its heartbeat watchdog kills and restarts a driver that stops answering for 50 ms.' },
  { id: 'ai', col: 'sys', name: 'vision_ai', sub: 'real CNN, untrusted', file: 'target/vision_ai.c, target/cnn.c', api: 'uid 501, type vision_ai_t',
    does: 'An 11,825-parameter neural network on synthetic camera frames. It proposes arm targets; arm_ctl decides.' },
  { id: 'policy', col: 'sys', name: 'security policy', sub: 'recorded, then enforced', file: 'image/policy/*.secpol, tools/record-target.sh', api: 'secpolgenerate, mkqnximage --policy',
    does: 'Each program\'s rights, recorded by QNX from its real behaviour and enforced by the kernel.' },
];
const EDGES: [string, string][] = [
  ['contract', 'runner'], ['runner', 'tcp'], ['tcp', 'agent'], ['agent', 'tools'], ['agent', 'probe'], ['agent', 'trace'],
  ['tools', 'driver'], ['probe', 'policy'], ['driver', 'loop'], ['guardian', 'driver'], ['ai', 'loop'], ['dumper', 'driver'],
  ['trace', 'measure'], ['runner', 'measure'], ['measure', 'report'], ['agent', 'loop'],
];

export type JourneyNumbers = { before: string; after: string; traceS: string };

function journey(n: JourneyNumbers): { nodes: string[]; edges: [string, string][]; title: string; text: string; cmd?: string }[] {
  return [
    { nodes: ['contract', 'runner'], edges: [['contract', 'runner']], title: 'Read the contract',
      text: 'Attack: freeze joint_sensor for 3000 ms. Rule: arm_ctl must finish every 100 ms step on time.', cmd: 'vigil run contracts/arm.yaml --only hang' },
    { nodes: ['runner', 'tcp', 'agent', 'trace'], edges: [['runner', 'tcp'], ['tcp', 'agent'], ['agent', 'trace']], title: 'Start the kernel trace',
      text: 'The agent starts tracelogger. From now on QNX records every time any thread runs, waits or is preempted.', cmd: `trace ${n.traceS} hang-joint_sensor` },
    { nodes: ['agent', 'trace', 'loop'], edges: [['agent', 'trace']], title: 'Mark the baseline',
      text: 'TraceEvent writes Vigil\'s "baseline" mark into the same trace. Two seconds of normal running to compare with.', cmd: 'mark baseline' },
    { nodes: ['agent', 'tools', 'driver'], edges: [['agent', 'tools'], ['tools', 'driver']], title: 'Freeze the driver',
      text: 'vg_hold sends SIGSTOP. joint_sensor is alive but silent, so nothing notices it died.', cmd: 'hang joint_sensor 3000' },
    { nodes: ['driver', 'loop', 'guardian'], edges: [['driver', 'loop'], ['guardian', 'driver']], title: 'What the loop does',
      text: `Before the fixes arm_ctl waited on the frozen driver: ${n.before}. After: a 20 ms limit on every sensor call, and guardian\'s watchdog restarts the driver: ${n.after}.` },
    { nodes: ['tools', 'trace', 'measure'], edges: [['trace', 'measure']], title: 'Collect the evidence',
      text: 'After 3 s vg_hold sends SIGCONT. The "after" and "end" marks go in, the trace stops, and the .kev file is uploaded to the host.', cmd: 'mark after' },
    { nodes: ['measure', 'runner'], edges: [['runner', 'measure']], title: 'Judge it from the trace',
      text: 'traceprinter, QNX\'s host tool, prints the trace. Vigil pairs every timer expiry with the step it started and applies the deadline rule.' },
    { nodes: ['measure', 'report'], edges: [['measure', 'report']], title: 'Report it',
      text: 'Verdict, report.json, junit.xml, a timeline for the viewer, the exit code, and a "VIGIL FINDING" or "VIGIL PASS" line in slog2 on the target.' },
  ];
}

const COLS = [{ id: 'host', label: 'Host · your laptop' }, { id: 'wire', label: '' }, { id: 'vigil', label: 'QNX 8.0 · Vigil' }, { id: 'sys', label: 'QNX 8.0 · system under test' }] as const;

export default function InsideVigil({ numbers }: { numbers: JourneyNumbers }) {
  const steps = journey(numbers);
  const [sel, setSel] = useState('agent');
  const [step, setStep] = useState<number | null>(null);
  const [auto, setAuto] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [paths, setPaths] = useState<{ k: string; d: string }[]>([]);
  const [motion, setMotion] = useState(true);

  const layout = useCallback(() => {
    const b = box.current?.getBoundingClientRect();
    if (!b) return;
    const out: { k: string; d: string }[] = [];
    for (const [a, c] of EDGES) {
      const ra = refs.current[a]?.getBoundingClientRect(), rc = refs.current[c]?.getBoundingClientRect();
      if (!ra || !rc) continue;
      const ax = ra.left + ra.width / 2 - b.left, ay = ra.top + ra.height / 2 - b.top;
      const cx = rc.left + rc.width / 2 - b.left, cy = rc.top + rc.height / 2 - b.top;
      let d: string;
      if (Math.abs(cx - ax) < 40) {                // same column: leave from the bottom/top edge
        const s = cy > ay ? 1 : -1;
        const y1 = ay + s * ra.height / 2, y2 = cy - s * rc.height / 2;
        d = `M${ax},${y1} C${ax},${(y1 + y2) / 2} ${cx},${(y1 + y2) / 2} ${cx},${y2}`;
      } else {
        const s = cx > ax ? 1 : -1;
        const x1 = ax + s * ra.width / 2, x2 = cx - s * rc.width / 2;
        d = `M${x1},${ay} C${(x1 + x2) / 2},${ay} ${(x1 + x2) / 2},${cy} ${x2},${cy}`;
      }
      out.push({ k: `${a}>${c}`, d });
    }
    setPaths(out);
  }, []);
  useLayoutEffect(() => {
    layout();
    const ro = new ResizeObserver(layout);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [layout]);
  useEffect(() => { setMotion(!window.matchMedia('(prefers-reduced-motion: reduce)').matches); }, []);
  useEffect(() => {
    if (!auto || step === null) return;
    const t = setTimeout(() => { if (step < steps.length - 1) setStep(step + 1); else setAuto(false); }, 3400);
    return () => clearTimeout(t);
  }, [auto, step, steps.length]);

  const cur = step !== null ? steps[step] : null;
  const lit = new Set(cur ? cur.nodes : [sel]);
  const litEdges = new Set((cur ? cur.edges : EDGES.filter(([a, c]) => a === sel || c === sel)).map(([a, c]) => `${a}>${c}`));
  const node = NODES.find((x) => x.id === sel)!;

  return <div className="inside">
    <div className="insctl">
      <button className="btn2 sm" onClick={() => { setStep(0); setAuto(true); }}>{step === null ? 'Follow one attack through Vigil' : 'Start again'}</button>
      {step !== null && <>
        <button className="btn3 sm" onClick={() => { setAuto(false); setStep(Math.max(0, step - 1)); }} disabled={step === 0}>Back</button>
        <button className="btn3 sm" onClick={() => { setAuto(false); setStep(Math.min(steps.length - 1, step + 1)); }} disabled={step === steps.length - 1}>Next</button>
        <button className="btn3 sm" onClick={() => setAuto(!auto)}>{auto ? 'Pause' : 'Play'}</button>
        <button className="btn3 sm" onClick={() => { setAuto(false); setStep(null); }}>Explore freely</button>
        <span className="dots" aria-hidden="true">{steps.map((_, i) => <i key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />)}</span>
      </>}
      {step === null && <span className="hint2">or click any part</span>}
    </div>
    <div className="insgrid">
      <div className="map" ref={box}>
        <svg className="wires" aria-hidden="true">
          {paths.map((p) => <path key={p.k} d={p.d} className={litEdges.has(p.k) ? 'on' : ''} id={`w-${p.k}`} />)}
          {motion && paths.filter((p) => litEdges.has(p.k)).map((p) => <circle key={'c' + p.k + (step ?? sel)} r="4" className="pkt">
            <animateMotion dur="1.6s" repeatCount="indefinite" path={p.d} /></circle>)}
        </svg>
        {COLS.map((c) => <div key={c.id} className={'col col-' + c.id}>
          {c.label && <span className="zone">{c.label}</span>}
          {NODES.filter((n) => n.col === c.id).map((n) => <button key={n.id} ref={(el) => { refs.current[n.id] = el; }}
            className={'nd' + (lit.has(n.id) ? ' lit' : '') + (sel === n.id && step === null ? ' sel' : '')}
            onClick={() => { setAuto(false); setStep(null); setSel(n.id); }} aria-pressed={sel === n.id && step === null}>
            <b>{n.name}</b><span>{n.sub}</span></button>)}
        </div>)}
      </div>
      <aside className="insdetail" aria-live="polite">
        {cur ? <>
          <span className="k">Step {step! + 1} of {steps.length}</span>
          <h3>{cur.title}</h3>
          {cur.cmd && <pre className="code sm"><code>{cur.cmd}</code></pre>}
          <p>{cur.text}</p>
          <p className="small dimtext">The hang attack on the simulated robot arm, as recorded in docs/evidence/selftest.</p>
        </> : <>
          <span className="k">{node.sub}</span>
          <h3>{node.name}</h3>
          <p>{node.does}</p>
          <dl><div><dt>QNX</dt><dd>{node.api}</dd></div><div><dt>Code</dt><dd className="mono">{node.file}</dd></div></dl>
        </>}
      </aside>
    </div>
  </div>;
}
