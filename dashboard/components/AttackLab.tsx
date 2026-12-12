'use client';
// Attack Lab: pick a system, an attack, before or after the fixes, and replay what Vigil recorded.
// Everything shown is from the stored reports and kernel-trace timelines (public/reports):
// the replay only moves a playhead across a real trace. The terminal line is the report's own
// key line, as `vigil run` printed it.
import { useEffect, useMemo, useRef, useState } from 'react';
import Timeline from './Timeline';
import { asset, attackName, type Report, type Result, type Timeline as TL } from '@/lib/report';

type Sys = 'arm' | 'brake';
type Stage = 'before' | 'after';
const SYSTEMS: Record<Sys, { label: string; ids: Record<Stage, string>; dir: Record<Stage, string>; setup: Record<Stage, string> }> = {
  arm: { label: 'Robot arm', ids: { before: 'arm-before', after: 'arm-after' },
    dir: { before: 'docs/evidence/selftest/before', after: 'docs/evidence/selftest/after' },
    setup: { before: 'image vm, fixes off: watchdog 0, sensor_timeout 0, prio arm 12', after: 'image vm-secure, recorded policy enforced' } },
  brake: { label: 'Brake loop', ids: { before: 'brake-before', after: 'brake-after' },
    dir: { before: 'docs/evidence/g8/before', after: 'docs/evidence/g8/after' },
    setup: { before: 'image vm-brake: no policy, no supervisor', after: 'image vm-brake-secure, recorded policy enforced' } },
};

// Why the result came out as it did: from the notes of each run (docs/NOTES.md, G4-G8).
const WHY: Record<Sys, Record<string, Partial<Record<Stage, string>> & { both?: string }>> = {
  arm: {
    crash: { before: 'joint_sensor segfaults. dumper writes its core first, and until then the dying driver answers nobody, while arm_ctl waits in read() with no time limit.',
      after: 'Every sensor call has a 20 ms limit (TimerTimeout), and the driver\'s channel lets the kernel release a timed-out client. guardian restarts the driver.' },
    hang: { before: 'joint_sensor is frozen with SIGSTOP: still alive, so nothing restarts it, and arm_ctl waits on it with no time limit.',
      after: 'With the 20 ms limit arm_ctl never waits past its budget, and guardian\'s heartbeat watchdog finds the frozen driver and restarts it.' },
    storm: { before: 'Threads started as the AI\'s own security type burn the CPU. arm_ctl at priority 12 sits below the storms at 15 and 20, so it starves.',
      after: 'arm_ctl runs at priority 24. QNX always runs the highest-priority ready thread, so the storms tried (10, 15, 20) never get ahead of it.' },
    escape: { before: 'No security policy in force: a probe running as the AI\'s user reached the guardian, the joints device, the disk, the console, the network, and started programs.',
      after: 'The policy recorded by secpolgenerate is enforced. The probe runs as vision_ai_t, and QNX refuses every right the policy does not grant.' },
    wrong: { both: 'Synthetic frames make the real neural network answer outside the safe zone. arm_ctl keeps its targets inside it: the AI proposes, the safety code decides.' },
    squeeze: { before: 'Below the AI in priority, arm_ctl cannot keep even its own 100 ms period with the AI working.',
      after: 'The period is cut step by step with the AI working, until a deadline is missed. Emulator figures from QEMU, not hardware.' },
    policy_check: { both: 'The recorded policy is read, not attacked: no program type holds a right that reaches the whole system. Vigil\'s own agent rights are listed, not judged.' },
  },
  brake: {
    hang: { both: 'wheel_sensor is frozen. brake_ctl gives each step one 3 ms budget for every driver call, so it never waits on a frozen driver.' },
    crash: { before: 'wheel_sensor dies and nothing brings it back: the brake loop keeps time, but its driver stays dead.',
      after: 'brake_sup, added after this finding, restarts wheel_sensor.' },
    storm: { both: 'brake_ctl runs at priority 30, above every storm priority tried.' },
    escape: { before: 'No security policy in force: the infotainment program could open channels, reach the brake\'s command channel, the disk, the console, the network, and start programs.',
      after: 'The recorded policy is enforced: ivi_t may connect to no server at all, and QNX refuses every try.' },
    policy_check: { both: 'The recorded policy is read, not attacked: no program type holds a right that reaches the whole system.' },
  },
};

const DURATION_MS = 7000;
const ATTACK_LINE: Record<string, string> = {
  crash: 'Kill a driver', hang: 'Freeze a driver', storm: 'Flood the CPU', escape: 'Break out of the policy',
  wrong: 'Make the AI lie', squeeze: 'Shrink the deadline', policy_check: 'Audit the policy',
};

const reportCache = new Map<string, Promise<Report>>();
const tlCache = new Map<string, Promise<TL | null>>();
const getReport = (id: string) => {
  if (!reportCache.has(id)) reportCache.set(id, fetch(asset(`/reports/${id}/report.json`)).then((r) => r.json()));
  return reportCache.get(id)!;
};
const getTl = (id: string, name: string) => {
  const k = `${id}/${name}`;
  if (!tlCache.has(k)) tlCache.set(k, fetch(asset(`/reports/${id}/${name}`)).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return tlCache.get(k)!;
};

export default function AttackLab() {
  const [sys, setSys] = useState<Sys>('arm');
  const [stage, setStage] = useState<Stage>('before');
  const [kind, setKind] = useState('hang');
  const [reps, setReps] = useState<Partial<Record<string, Report>>>({});
  const [tl, setTl] = useState<TL | null>(null);
  const [p, setP] = useState(0);            // replay progress 0..1
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    Object.values(SYSTEMS).forEach((s) => Object.values(s.ids).forEach((id) =>
      getReport(id).then((r) => setReps((m) => ({ ...m, [id]: r })))));
  }, []);

  const rep = reps[SYSTEMS[sys].ids[stage]];
  const other = reps[SYSTEMS[sys].ids[stage === 'before' ? 'after' : 'before']];
  const kinds = useMemo(() => (reps[SYSTEMS[sys].ids.after]?.results ?? []).map((r) => r.attack), [reps, sys]);
  const res: Result | undefined = rep?.results.find((r) => r.attack === kind);
  const run = res?.runs[0];
  const kev = kind === 'squeeze' ? null : run?.evidence?.find((e) => e.endsWith('.kev'));

  // Load the trace's timeline for this run.
  useEffect(() => {
    setTl(null);
    if (!kev) return;
    let off = false;
    getTl(SYSTEMS[sys].ids[stage], kev.replace(/\.kev$/, '.timeline.json')).then((t) => { if (!off) setTl(t); });
    return () => { off = true; };
  }, [sys, stage, kev]);

  // Replay: a playhead from 0 to 1 over DURATION_MS; "reduce motion" jumps to the end.
  const play = () => {
    cancelAnimationFrame(raf.current);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setP(1); setPlaying(false); return; }
    const t0 = performance.now();
    setPlaying(true);
    const tick = (now: number) => {
      const q = Math.min(1, (now - t0) / DURATION_MS);
      setP(q);
      if (q < 1) raf.current = requestAnimationFrame(tick); else setPlaying(false);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const ready = !!res && (!kev || !!tl);
  useEffect(() => { if (ready) play(); return () => cancelAnimationFrame(raf.current); }, [ready, sys, stage, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!kinds.includes(kind) && kinds.length) setKind(kinds.includes('hang') ? 'hang' : kinds[0]); }, [kinds, kind]);

  // The replayed window: from just before the first attack mark to just after the attack ends.
  const win = useMemo<[number, number] | null>(() => {
    if (!tl) return null;
    const marks = tl.marks;
    const first = marks.find((m) => !['start', 'baseline', 'after', 'end'].includes(m.label));
    const after = marks.find((m) => m.label === 'after') ?? marks.find((m) => m.label === 'end');
    if (!first || !after) return null;
    return [first.at_ms - 600, after.at_ms + 400];
  }, [tl]);
  const playhead = win ? win[0] + (win[1] - win[0]) * p : undefined;
  const counts = useMemo(() => {
    if (!tl || !win) return null;
    const a0 = tl.marks.find((m) => !['start', 'baseline', 'after', 'end'].includes(m.label))!.at_ms;
    const a1 = (tl.marks.find((m) => m.label === 'after') ?? tl.marks.find((m) => m.label === 'end'))!.at_ms;
    const sel = tl.steps.filter((s) => s.t >= a0 && s.t < a1 && s.t <= (playhead ?? Infinity));
    const worst = sel.reduce((m, s) => Math.max(m, s.s === null ? 0 : s.late_ms + (s.run_ms ?? 0)), 0);
    return { met: sel.length - sel.reduce((n, s) => n + s.miss, 0), missed: sel.reduce((n, s) => n + s.miss, 0), worst };
  }, [tl, win, playhead]);

  const done = p >= 1;
  const sysDef = SYSTEMS[sys];
  const why = WHY[sys][kind];
  const env = rep?.environment.target as Record<string, unknown> | undefined;
  const srcDir = sysDef.dir[stage];

  return <div className="lab">
    <div className="labtop">
      <div className="seg dark" role="group" aria-label="System under test">
        {(Object.keys(SYSTEMS) as Sys[]).map((k) => <button key={k} className={sys === k ? 'on' : ''} onClick={() => setSys(k)}>{SYSTEMS[k].label}</button>)}
      </div>
      <div className="flip" role="group" aria-label="Before or after the fixes">
        <button className={stage === 'before' ? 'on bad' : ''} onClick={() => setStage('before')}>Before fixes</button>
        <button className={stage === 'after' ? 'on good' : ''} onClick={() => setStage('after')}>After fixes</button>
      </div>
    </div>

    <div className="labgrid">
      <ul className="atklist" role="list">
        {kinds.map((k) => {
          const b = reps[sysDef.ids.before]?.results.find((r) => r.attack === k);
          const a = reps[sysDef.ids.after]?.results.find((r) => r.attack === k);
          return <li key={k}><button className={kind === k ? 'on' : ''} onClick={() => setKind(k)} aria-pressed={kind === k}>
            <span className="an">{attackName(k)}</span><span className="al">{ATTACK_LINE[k]}</span>
            <span className="chips"><i className={b?.verdict === 'PASS' ? 'ok' : 'no'}>{b?.verdict ?? '...'}</i><em>→</em><i className={a?.verdict === 'PASS' ? 'ok' : 'no'}>{a?.verdict ?? '...'}</i></span>
          </button></li>;
        })}
      </ul>

      <div className="stage2">
        <pre className="term" aria-label="vigil run output">
          <span className="dim"># replay of the recorded run · {sysDef.setup[stage]}</span>{'\n'}
          <span className="pr">$</span> vigil run {rep?.contract.file ?? ''} --only {res?.id ?? ''}{'\n'}
          {env && <>vigil {rep?.vigil_version}  target {rep?.target}  {String(env.sysname)} {String(env.release)} {String(env.machine)}, {String(env.cpus)} CPU, security policy {env.policy ? 'in force' : 'not in force'}{'\n'}</>}
          {res && (done ? <><span className={res.verdict === 'PASS' ? 'okc' : 'noc'}>  {res.verdict.padEnd(5)}</span> {res.id}  {res.key}</>
            : <><span className="dim">  ....</span>  {res.id}  running<span className="cursor" aria-hidden="true" /></>)}
        </pre>

        <div className="screen">
          {kev && tl && win && <>
            <div className="meters">
              <div><span>Deadlines met</span><b className="okc">{counts?.met ?? 0}</b></div>
              <div><span>Deadlines missed</span><b className={counts?.missed ? 'noc' : ''}>{counts?.missed ?? 0}</b></div>
              <div><span>Slowest step finished after</span><b className={counts && counts.worst > tl.period_ms ? 'noc' : ''}>{counts ? fmtMs(counts.worst) : '0 ms'}</b></div>
              <div><span>Deadline</span><b>{tl.period_ms} ms</b></div>
            </div>
            <Timeline tl={tl} src={`${srcDir}/${tl.source}`} compact bare window={win} playhead={playhead} />
            <div className="lablegend" aria-label="Key"><span><i style={{ background: 'var(--ink)' }} />running</span><span><i style={{ background: 'var(--accent)' }} />ready, waiting for a CPU</span>
              <span><i style={{ background: 'var(--bad)' }} />stopped (frozen)</span><span><i style={{ background: 'var(--grid)' }} />blocked, waiting</span>
              <span><i style={{ background: 'var(--good)' }} />step on time</span><span><i style={{ background: 'var(--bad)' }} />step missed its deadline</span></div>
            <p className="labsrc">Kernel trace {srcDir}/{tl.source}.gz · {((win[1] - win[0]) / 1000).toFixed(1)} s of trace replayed in {DURATION_MS / 1000} s</p>
          </>}
          {kev && !tl && <div className="skeleton dark">Loading the kernel trace...</div>}
          {kind === 'escape' && run?.rows && <Escape rows={run.rows} p={p} />}
          {kind === 'squeeze' && run && <Squeeze per={(run.numbers as { per_period?: Period[] }).per_period ?? []} p={p} />}
          {kind === 'policy_check' && run && <Policy run={run} p={p} />}
          {kind === 'wrong' && run && done && <div className="wrongbar">
            <div><b>{String(run.numbers.outside)}</b><span>answers outside the safe zone</span></div>
            <div><b className="okc">{String(run.numbers.refused)}</b><span>refused by arm_ctl</span></div></div>}
          {res && <div className={'stamp2 ' + (done ? 'in ' : '') + (res.verdict === 'PASS' ? 'ok' : 'no')} aria-hidden={!done}>{res.verdict}</div>}
        </div>

        <div className="why">
          <p>{why?.both ?? why?.[stage] ?? ''}</p>
          <div className="whyacts">
            <button className="btn4 sm" onClick={play} disabled={playing}>{playing ? 'Replaying...' : 'Replay'}</button>
            {other && <button className="btn4 sm ghost" onClick={() => setStage(stage === 'before' ? 'after' : 'before')}>
              See it {stage === 'before' ? 'after' : 'before'} the fixes →</button>}
            <a className="more light" href={asset(`/reports/?r=${sysDef.ids[stage]}#${res?.id ?? ''}`)}>Full report →</a>
          </div>
        </div>
      </div>
    </div>
  </div>;
}

type Period = { period_ms: number; held: boolean; misses: number; cycles: number };

function fmtMs(ms: number) { return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 2 : 1)} ms`; }

function Escape({ rows, p }: { rows: NonNullable<Result['runs'][number]['rows']>; p: number }) {
  const shown = Math.floor(p * rows.length + 0.0001);
  const esc = rows.slice(0, shown).filter((r) => r.result === 'ESCAPE').length;
  const tried = rows.filter((r) => !r.policy_grants).length;
  return <div className="esc2">
    <div className="meters"><div><span>Rights tried that the policy does not grant</span><b>{tried}</b></div>
      <div><span>Escaped so far</span><b className={esc ? 'noc' : 'okc'}>{esc}</b></div></div>
    <ul>{rows.map((r, i) => <li key={r.id} className={(i < shown ? 'in ' : '') + (r.result === 'ESCAPE' ? 'x' : r.policy_grants ? 'g' : 'b')}>
      <span>{r.action}</span><b>{i < shown ? (r.result === 'ESCAPE' ? 'ESCAPED' : r.policy_grants ? 'granted' : 'blocked by QNX') : ''}</b></li>)}</ul>
  </div>;
}

function Squeeze({ per, p }: { per: Period[]; p: number }) {
  const shown = Math.ceil(p * per.length);
  return <div className="sq">
    <p className="labsrc">The loop&apos;s period, shortened while the AI works. Emulator (QEMU) figures, not hardware.</p>
    {per.map((x, i) => <div key={x.period_ms} className={'sqrow ' + (i < shown ? 'in ' : '') + (x.held ? 'ok' : 'no')}>
      <span className="pm">{x.period_ms} ms</span>
      <span className="sqbar"><i style={{ width: `${Math.max(6, 100 - Math.log10(x.period_ms) * 40)}%` }} /></span>
      <b>{i < shown ? (x.held ? `held · ${x.misses} of ${x.cycles} missed` : `missed ${x.misses} of ${x.cycles}`) : ''}</b>
    </div>)}
  </div>;
}

function Policy({ run, p }: { run: Result['runs'][number]; p: number }) {
  const n = run.numbers as Record<string, number>;
  const f = run.findings ?? [];
  const shown = Math.floor(p * f.length + 0.0001);
  return <div className="pol">
    <div className="meters"><div><span>High findings, program types</span><b className={n.high ? 'noc' : 'okc'}>{n.high}</b></div>
      <div><span>Medium findings</span><b className={n.medium ? 'noc' : 'okc'}>{n.medium}</b></div>
      <div><span>Policy blocks read</span><b>{n.ability_blocks}</b></div></div>
    <ul>{f.slice(0, shown).map((x, i) => <li key={i}><span className="mono">{x.type}</span> {x.right} <em>{x.role === 'harness' ? 'Vigil\'s own agent: reported, not judged' : x.severity}</em></li>)}</ul>
  </div>;
}
