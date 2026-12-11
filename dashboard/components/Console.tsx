'use client';
// Live console: the running QNX target through /api/live (SSE) and /api/cmd (whitelisted commands).
// Nothing here is simulated by the website: with no target connected, there is nothing to show.
import { useEffect, useMemo, useRef, useState } from 'react';
import Arm3D from './Arm3D';
import { TimingChart, LockTable, ProcList } from './charts';
import { ms, type AgentEvent, type Probe, type Procs, type Tick } from '@/lib/types';
import type { Series } from '@/lib/series';

type Live = { up: boolean; ticks: Tick[]; procs: Procs | null; events: AgentEvent[]; probes: Probe[] | null };

function useLive(): Live {
  const [s, set] = useState<Live>({ up: false, ticks: [], procs: null, events: [], probes: null });
  const probes = useRef<Probe[]>([]);
  useEffect(() => {
    const es = new EventSource('/api/live');
    es.addEventListener('status', (e) => set((p) => ({ ...p, up: (e as MessageEvent).data === 'up' })));
    es.addEventListener('line', (e) => {
      let m: { type: string } & Record<string, unknown>;
      try { m = JSON.parse((e as MessageEvent).data); } catch { return; }
      if (m.type === 'tick' && m.arm) set((p) => ({ ...p, up: true, ticks: [...p.ticks.slice(-479), m as unknown as Tick] }));
      else if (m.type === 'procs') set((p) => ({ ...p, procs: m as unknown as Procs }));
      else if (m.type === 'probe') {
        if ((m as unknown as Probe).phase === 'before' && probes.current.length >= 3) probes.current = [];
        probes.current.push(m as unknown as Probe);
      } else if (m.type === 'event') {
        const ev = m as unknown as AgentEvent;
        set((p) => ({ ...p, events: [ev, ...p.events].slice(0, 14), probes: ev.what === 'lock test' ? [...probes.current] : p.probes }));
      }
    });
    return () => es.close();
  }, []);
  return s;
}

const phaseOf = (t: Tick): Series['phase'] => !t.ai.load_on ? 'baseline' : t.arm.prio > t.ai.prio ? 'fixed' : 'inverted';

const ATTACKS = [
  { id: 'overload', title: 'Overload the AI', note: 'vision_ai burns the processor, above the arm', cmds: ['prio ai 18', 'prio arm 12', 'load on', 'reset'], kind: '' },
  { id: 'fix', title: 'Apply the QNX fix', note: 'raise the arm above the AI: priority 24 vs 18', cmds: ['prio arm 24', 'reset'], kind: 'fix' },
  { id: 'crash', title: 'Crash the joint sensor', note: 'SIGKILL it; guardian restarts it', cmds: ['crash sensor'], kind: '' },
  { id: 'rogue', title: 'Let the AI go rogue', note: 'it tries to stop, slow and outrank the arm. Locks vision_ai until reboot', cmds: ['lock test'], kind: '' },
  { id: 'calm', title: 'Calm everything down', note: 'AI load off, normal priorities, counters reset', cmds: ['load off', 'prio arm 12', 'reset'], kind: 'ghost' },
];

export default function Console() {
  const live = useLive();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const last = live.ticks.at(-1), prev = live.ticks.at(-2);
  const alert = !!(last && prev && last.arm.misses > prev.arm.misses);
  const series = useMemo(() => {
    const out: Series[] = [];
    for (const t of live.ticks) {
      const ph = phaseOf(t);
      if (out.at(-1)?.phase !== ph) out.push({ phase: ph, pts: [] });
      out.at(-1)!.pts.push({ t: t.t_ms / 1000, late_us: t.arm.last_late_us, misses: t.arm.misses, cycles: t.arm.cycles });
    }
    return out;
  }, [live.ticks]);

  useEffect(() => {   // #overload etc. from the home page: scroll the attack into view and highlight it
    const id = location.hash.slice(1);
    if (id) document.getElementById('atk-' + id)?.focus();
  }, [live.up]);

  const run = async (id: string, cmds: string[]) => {
    setBusy(id); setErr('');
    for (const cmd of cmds) {
      try {
        const r = await fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd }) });
        if (!r.ok) { setErr((await r.json()).error ?? 'failed'); break; }
      } catch { setErr('the website server is unreachable'); break; }
    }
    setBusy('');
  };

  const a = last?.arm, g = last?.guard, ai = last?.ai;
  const angle = a ? a.joint_mdeg / 1000 : null;

  return <>
    <section className="livegrid">
      <div className="stage">
        <Arm3D className="gl" angleDeg={live.up ? angle : null} alert={alert} accent={0x7fe0b0} />
        <span className="status" style={{ position: 'absolute', left: 26, top: 24, color: '#ffffffb3' }}>
          <i className={'dot' + (live.up ? ' up' : '')} />{live.up ? 'LIVE FROM QNX · AGENT :5050' : 'NO TARGET CONNECTED · ARM IDLE'}</span>
        <div className="read four">
          <div><span>Last step</span><b className={a && a.last_late_us > a.period_us ? 'bad' : ''}>{a ? ms(a.last_late_us) + ' ms' : '–'}</b></div>
          <div><span>Missed</span><b className={a?.misses ? 'bad' : 'good'}>{a ? `${a.misses}/${a.cycles}` : '–'}</b></div>
          <div><span>Sensor restart</span><b>{g?.restarts ? ms(g.last_recovery_us) + ' ms' : '–'}</b></div>
          <div><span>AI (simulated)</span><b className={ai?.load_on ? 'bad' : ''}>{ai ? (ai.locked ? 'locked' : ai.load_on ? 'busy' : 'idle') : '–'}</b></div>
        </div>
      </div>
      <div className="darkpanel"><span className="k" style={{ color: '#ffffff80' }}>Attacks</span>
        <h2 style={{ margin: '10px 0 18px' }}>Pick an attack. Watch the arm.</h2>
        {ATTACKS.map((x) => <button key={x.id} id={'atk-' + x.id} className={'b ' + x.kind} disabled={!live.up || !!busy} onClick={() => run(x.id, x.cmds)}>
          <div><b>{x.title}</b><span>{x.note}</span></div><em>{busy === x.id ? 'Sending…' : 'Run'}</em></button>)}
        {err && <p className="note" style={{ color: '#ff8a66' }}>{err}</p>}
        <p className="note">Each button sends a few whitelisted commands to the agent on QNX. Arm priority {a?.prio ?? '–'} · AI priority {ai?.prio ?? '–'}.</p>
      </div>
    </section>

    {!live.up && !last ? <section className="empty" style={{ marginTop: 12 }}>
      <h2>Start the arm on QNX to go live.</h2>
      <p>The console talks to the Vigil agent running on QNX 8.0 in QEMU. Nothing here is faked by the website: with no target, there is nothing to show. The <a href="/evidence" style={{ textDecoration: 'underline' }}>Evidence page</a> replays real captures.</p>
      <ol><li>Build the programs: <code>.\build.ps1</code></li><li>Build the image: <code>.\image.ps1</code></li>
        <li>Boot it: <code>.\run-qemu.ps1</code> (forwards port 5050 to this laptop only)</li><li>This page connects within a few seconds.</li></ol>
    </section> : <>
      <section className="panel" style={{ marginTop: 12 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span className="k muted">Every arm step, live · log scale</span><span className="k muted">{live.up ? 'streaming' : 'disconnected'}</span></div>
        <div style={{ marginTop: 14 }}>{series.length ? <TimingChart series={series} periodUs={a?.period_us ?? 100000} live height={300} /> : <p className="muted">Waiting for ticks…</p>}</div></section>
      <section className="livegrid" style={{ marginTop: 0 }}>
        <div className="panel"><span className="k muted">Events from the agent</span>
          <ul className="log" style={{ marginTop: 12 }}>{live.events.length ? live.events.map((e, i) =>
            <li key={i} style={{ borderColor: 'var(--line)' }}><span className={e.ok ? 'good' : 'bad'}>{e.ok ? 'ok ' : 'err'}</span> {e.what}{e.err && <em> · {e.err}</em>}</li>)
            : <li className="muted" style={{ borderColor: 'var(--line)' }}>No commands yet.</li>}</ul></div>
        <div className="panel"><span className="k muted">Last rogue-AI test</span>
          <div style={{ marginTop: 12 }}>{live.probes ? <LockTable cols={[{ title: 'This target', probes: live.probes }]} /> : <p className="muted">Run “Let the AI go rogue” to see QNX&apos;s answers.</p>}</div></div>
      </section>
      {live.procs && <section className="panel"><span className="k muted">Processes, live from the target</span>
        <div style={{ marginTop: 14 }}><ProcList procs={live.procs.list} prio={{ arm_ctl: a?.prio ?? 0, vision_ai: ai?.prio ?? 0 }} /></div></section>}
    </>}
  </>;
}
