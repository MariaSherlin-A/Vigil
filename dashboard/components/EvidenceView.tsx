'use client';
// Evidence: every recorded run, replayed from public/evidence.json. Nothing here is generated.
import { useState } from 'react';
import { TimingChart, RecoveryBars, LockTable, ProcList } from './charts';
import { ms, type Evidence, type Summary } from '@/lib/types';
import { seriesOf } from '@/lib/series';
import type { PolicyRule } from '@/lib/policy';

const RUNS: Record<string, string> = { 'timing-run0': 'Run 0', 'timing-run1': 'Run 1', 'timing-run2': 'Run 2',
  'timing-run3': 'Run 3', 'timing-secure': 'Policy enforced' };

const ABILITY_NOTE: Record<string, string> = {
  nonroot: 'may run as a non-root user', prot_exec: 'may map executable code', map_fixed: 'may map memory at a fixed address',
  public_channel: 'may create a channel others can find', pathspace: 'may register a path such as /dev/joints',
  spawn: 'may start other programs', 'network/jailroot': 'networking ability' };

export default function EvidenceView({ ev, s, policy }: { ev: Evidence; s: Summary; policy: { rules: PolicyRule[]; lines: number } | null }) {
  const [run, setRun] = useState('timing-run1');
  const [rec, setRec] = useState(ev.recovery.length - 1);
  const t = ev.timing.find((x) => x.name === run)!;
  const inv = t.phases.find((p) => p.phase === 'inverted'), fix = t.phases.find((p) => p.phase === 'fixed');
  const r = ev.recovery[rec];
  const recUs = r.restarts.map((x) => x.recovery_us);
  const tick = ev.system.tick;

  return <>
    <section className="panel" id="timing"><div className="split">
      <div><span className="k muted">Check 01 · AI overload</span><h2 style={{ marginTop: 10 }}>The AI hogs the processor. The arm keeps time.</h2>
        <p className="sub">The arm takes one step every {s.periodMs} ms. With the simulated AI at a higher priority it starves the arm; raising the arm above the AI is one QNX call.</p>
        <span className="verd">● 0 MISSED IN {s.zeroRuns} OF {s.fixedRuns.length} RUNS</span>
        <div className="stats2" style={{ marginTop: 6 }}>
          <div className="stat"><b className="bad">{inv ? inv.misses : '–'}</b><span>missed of {inv?.cycles ?? '–'} steps, AI above the arm</span></div>
          <div className="stat"><b className="good">{fix?.misses ?? '–'}</b><span>missed of {fix?.cycles ?? '–'} steps, arm raised</span></div>
          <div className="stat"><b>{s.fixedRuns.join('·')}</b><span>missed after the fix, runs 0 to 3</span></div>
          <div className="stat"><b>{fix ? ms(fix.max_late_us) : '–'}<small style={{ fontSize: 20 }}> ms</small></b><span>worst lateness after the fix (this run)</span></div>
        </div></div>
      <div><div className="seg" role="tablist" aria-label="Recorded run">{ev.timing.map((x) =>
          <button key={x.name} role="tab" aria-selected={run === x.name} className={run === x.name ? 'on' : ''} onClick={() => setRun(x.name)}>{RUNS[x.name] ?? x.name}</button>)}</div>
        <div style={{ marginTop: 18 }}><TimingChart series={seriesOf(t.phases)} periodUs={ev.period_us} height={340} /></div>
        <p className="figcap">Lateness of every arm step, log scale. Hover for values. Raw capture: docs/evidence/{run}.jsonl</p></div>
    </div></section>

    <section className="panel" id="recovery"><div className="split">
      <div><span className="k muted">Check 02 · Sensor crash</span><h2 style={{ marginTop: 10 }}>The joint sensor dies. It&apos;s back before the next step.</h2>
        <p className="sub">joint_sensor is an ordinary QNX process, not kernel code. guardian is its parent: QNX wakes it the moment the sensor dies, and it starts a new one.</p>
        <span className="verd">● {r.restarts.length} OF {r.restarts.length} CRASHES · ARM MISSED {r.arm_misses_total}</span>
        <div className="stat"><b>{ms(Math.max(...recUs))}<small style={{ fontSize: 20 }}> ms</small></b><span>slowest restart, against a {s.periodMs} ms step</span></div></div>
      <div><div className="seg" role="tablist" aria-label="Recovery run">{ev.recovery.map((x, i) =>
          <button key={x.name} role="tab" aria-selected={rec === i} className={rec === i ? 'on' : ''} onClick={() => setRec(i)}>{x.name.endsWith('secure') ? 'Policy enforced' : 'No policy'}</button>)}</div>
        <div style={{ marginTop: 22 }}><RecoveryBars us={recUs} scaleUs={ev.period_us} /></div>
        <p className="figcap">Death-to-restart time for each crash, drawn against one {s.periodMs} ms arm step. Raw capture: docs/evidence/{r.name}.jsonl</p></div>
    </div></section>

    <section className="panel" id="lock"><div className="split">
      <div><span className="k muted">Check 03 · Rogue AI</span><h2 style={{ marginTop: 10 }}>The AI tries to take over. QNX says no.</h2>
        <p className="sub">vision_ai tries three things it must never do to the arm. A recorded least-privilege policy refuses them; a runtime ability lock (procmgr_ability) is a second layer.</p>
        <span className="verd">● {s.denied} OF 3 BLOCKED</span></div>
      <div><LockTable cols={ev.lock.map((l) => ({ title: l.name.endsWith('secure') ? 'Recorded policy' : 'No policy', probes: l.probes }))} />
        <p className="figcap">Hover a cell for QNX&apos;s answer. Raw captures: docs/evidence/lock.jsonl, lock-secure.jsonl</p></div>
    </div></section>

    <section className="panel" id="system"><span className="k muted">The system under test</span>
      <h2 style={{ marginTop: 10 }}>Five small programs on QNX 8.0.</h2>
      <p className="sub" style={{ marginBottom: 22 }}>From the last capture (docs/evidence/normal.jsonl). The live console shows the same view from a running target.</p>
      <ProcList procs={ev.system.procs} prio={{ arm_ctl: tick.arm.prio, vision_ai: tick.ai.prio }} /></section>

    {policy && <section className="panel" id="policy"><span className="k muted">Recorded security policy</span>
      <h2 style={{ marginTop: 10 }}>What each program may do.</h2>
      <p className="sub" style={{ marginBottom: 22 }}>QNX&apos;s secpolgenerate watched the system during normal running, recovery and timing tests, and wrote down every permission it used ({policy.lines} lines for the whole system). The secure image enforces exactly that. The attack probes were never part of the recording.</p>
      <div className="rules">{policy.rules.map((r) => <div className="rule" key={r.type}>
        <div className="t"><code>{r.type}</code><span className="muted" style={{ fontSize: 14 }}>{r.program}</span></div>
        {r.attach.length > 0 && <><span className="k muted">may register</span><ul className="chips">{r.attach.map((a) => <li key={a}>{a}</li>)}</ul></>}
        <span className="k muted">abilities</span>
        <ul className="abil">{r.abilities.map((a) => <li key={a}><code>{a}</code><span>{ABILITY_NOTE[a] ?? (a.startsWith('channel_connect') ? 'may connect to these types' : a.startsWith('xprocess_query') ? 'may read these processes’ details' : '')}</span></li>)}</ul>
      </div>)}</div></section>}
  </>;
}
