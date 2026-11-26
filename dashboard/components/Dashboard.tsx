'use client';
// Vigil dashboard. Evidence = replay of real captures (public/evidence.json, built by tools/extract.py).
// Live = the running QNX target, through /api/live (SSE) and /api/cmd. SIMULATION, not a medical device.
import { useEffect, useMemo, useRef, useState } from 'react';
import { TimingChart, RecoveryBars, LockTable, ProcList, type Series } from './charts';
import { ms, type AgentEvent, type Evidence, type Probe, type Procs, type Tick } from '@/lib/types';
import type { PolicyRule } from '@/lib/policy';

type Tab = 'evidence' | 'live' | 'system' | 'policy';
const TABS: { id: Tab; label: string }[] = [
  { id: 'evidence', label: 'Evidence' }, { id: 'live', label: 'Live' }, { id: 'system', label: 'System' }, { id: 'policy', label: 'Policy' }];

export default function Dashboard({ policy }: { policy: { rules: PolicyRule[]; lines: number } | null }) {
  const [tab, setTab] = useState<Tab>('evidence');
  const [ev, setEv] = useState<Evidence | null>(null);
  const live = useLive(tab === 'live' || tab === 'system');
  // The URL hash picks the tab (#live, #system, #policy), so a tab can be linked or bookmarked.
  useEffect(() => {
    const h = location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.id === h)) setTab(h);
  }, []);
  useEffect(() => { history.replaceState(null, '', tab === 'evidence' ? location.pathname : '#' + tab); }, [tab]);
  useEffect(() => { fetch('/evidence.json').then((r) => r.json()).then(setEv).catch(() => setEv(null)); }, []);

  return (<>
    <header className="top">
      <div className="logo">Vigil</div>
      <div className="sim" title="Simulated infusion pump. Drives no hardware. Not a medical device.">SIMULATION</div>
      <nav>{TABS.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}</nav>
      <div className="meta">{tab === 'evidence' || tab === 'policy' ? 'REPLAY · docs/evidence'
        : live.up ? <><i className="dot up" />LIVE · agent :5050</> : <><i className="dot" />agent not connected</>}</div>
    </header>
    <main>
      {!ev ? <p className="muted">Loading evidence…</p>
        : tab === 'evidence' ? <EvidenceTab ev={ev} />
        : tab === 'live' ? <LiveTab live={live} ev={ev} />
        : tab === 'system' ? <SystemTab live={live} ev={ev} />
        : <PolicyTab policy={policy} />}
      <footer>SIMULATION · not a medical device. QNX 8.0 in QEMU on one laptop. These are the app&apos;s own deadlines, not a QNX benchmark.</footer>
    </main>
  </>);
}

/* ---------------------------------------------------------------- Evidence */

const RUN_LABEL: Record<string, string> = { 'timing-run0': 'Run 0', 'timing-run1': 'Run 1', 'timing-run2': 'Run 2',
  'timing-run3': 'Run 3', 'timing-secure': 'Enforced policy' };

function EvidenceTab({ ev }: { ev: Evidence }) {
  const [run, setRun] = useState('timing-run1');
  const [recIdx, setRecIdx] = useState(1);
  const t = ev.timing.find((x) => x.name === run)!;
  const inv = t.phases.find((p) => p.phase === 'inverted')!, fix = t.phases.find((p) => p.phase === 'fixed')!;
  const runs = ev.timing.filter((x) => x.name.startsWith('timing-run')).map((x) => x.phases.find((p) => p.phase === 'fixed')!.misses);
  const series: Series[] = t.phases.map((p) => ({ phase: p.phase, pts: p.ticks.map((k) => ({ t: k.t_s, late_us: k.late_us, misses: k.misses, cycles: k.cycles })) }));
  const rec = ev.recovery[recIdx];
  const recUs = rec.restarts.map((r) => r.recovery_us);
  const denied = ev.lock[1].probes.filter((p) => p.phase === 'before' && !p.allowed).length;   // policy alone

  return (<>
    <section className="hero"><h1>Three claims about a simulated infusion pump, each checked on the running system.</h1>
      <p>Vigil runs a dosing loop, a sensor driver and a supervisor on QNX in an emulator, and records what really happened.
        It is not a medical device, and these numbers are the app&apos;s own deadlines, not a QNX benchmark.</p></section>

    <section className="claim"><div>
      <div className="num">CLAIM 01 · TIMING</div><h2>Putting the pump first removes the missed doses.</h2>
      <div className="verdict">● 0 MISSES IN {runs.filter((m) => m === 0).length} OF {runs.length} RUNS</div>
      <p>A background task above the pump starves it. Raising the pump above that task fixes it. One dose every {ev.period_us / 1000} ms.</p>
      <div className="facts">
        <div><b className="bad">{inv.misses}</b><span>misses in {inv.cycles} cycles, load above pump</span></div>
        <div><b className="good">{fix.misses}</b><span>misses in {fix.cycles} cycles, pump raised</span></div>
        <div><b>{runs.join(' · ')}</b><span>misses after the fix, runs 0–3</span></div>
        <div><b>{ms(fix.max_late_us)} ms</b><span>worst lateness after the fix</span></div>
      </div></div>
      <figure className="fig">
        <div className="seg">{ev.timing.map((x) => <button key={x.name} className={run === x.name ? 'on' : ''} onClick={() => setRun(x.name)}>{RUN_LABEL[x.name]}</button>)}</div>
        <TimingChart series={series} periodUs={ev.period_us} />
        <figcaption>Fig. 1 · lateness of every dose tick, {RUN_LABEL[run].toLowerCase()}, log scale. Hover for values.
          {run === 'timing-run0' && ' Run 0 had 3 misses after the fix; the cause of that stall was not tested.'}</figcaption>
      </figure></section>

    <section className="claim"><div>
      <div className="num">CLAIM 02 · RECOVERY</div><h2>A crashed sensor driver is back before the next dose.</h2>
      <div className="verdict">● HOLDS {recUs.filter((u) => u < ev.period_us).length} OF {recUs.length} CRASHES</div>
      <p>The guardian is the driver&apos;s parent. It wakes the moment the driver dies and starts it again.</p>
      <div className="facts">
        <div><b>{ms(Math.max(...recUs))} ms</b><span>slowest restart</span></div>
        <div><b>{rec.pump_misses_total}</b><span>pump deadline misses</span></div></div></div>
      <figure className="fig">
        <div className="seg">{ev.recovery.map((r, i) => <button key={r.name} className={recIdx === i ? 'on' : ''} onClick={() => setRecIdx(i)}>{i ? 'Enforced policy' : 'No policy'}</button>)}</div>
        <RecoveryBars us={recUs} />
        <figcaption>Fig. 2 · death-to-restart time for each crash, scale 0–20 ms. The next dose is due within {ev.period_us / 1000} ms.</figcaption>
      </figure></section>

    <section className="claim"><div>
      <div className="num">CLAIM 03 · LOCK</div><h2>The sync task cannot touch the pump.</h2>
      <div className="verdict">● HOLDS {denied} OF 3 ACTIONS</div>
      <p>The recorded policy gives each program only what it used in normal operation. A runtime lock is a second layer.</p>
      <div className="facts">
        <div><b>{denied} / 3</b><span>forbidden actions denied by the policy alone</span></div>
        <div><b>uid 501</b><span>the sync task runs without root</span></div></div></div>
      <figure className="fig">
        <div className="locks"><LockTable cols={[{ title: 'No policy', probes: ev.lock[0].probes }]} />
          <LockTable cols={[{ title: 'Recorded policy', probes: ev.lock[1].probes }]} /></div>
        <figcaption>Fig. 3 · ward_sync tries three things it must never do. Hover a cell for QNX&apos;s answer.</figcaption>
      </figure></section>
  </>);
}

/* ---------------------------------------------------------------- Live */

type LiveState = { up: boolean; ticks: Tick[]; procs: Procs | null; events: AgentEvent[]; probes: Probe[] | null };

function useLive(active: boolean): LiveState {
  const [s, set] = useState<LiveState>({ up: false, ticks: [], procs: null, events: [], probes: null });
  const probes = useRef<Probe[]>([]);
  useEffect(() => {
    if (!active) return;
    const es = new EventSource('/api/live');
    es.addEventListener('status', (e) => set((p) => ({ ...p, up: (e as MessageEvent).data === 'up' })));
    es.addEventListener('line', (e) => {
      let m: { type: string } & Record<string, unknown>;
      try { m = JSON.parse((e as MessageEvent).data); } catch { return; }
      if (m.type === 'tick') set((p) => ({ ...p, up: true, ticks: [...p.ticks.slice(-479), m as unknown as Tick] }));
      else if (m.type === 'procs') set((p) => ({ ...p, procs: m as unknown as Procs }));
      else if (m.type === 'event') {
        set((p) => ({ ...p, events: [m as unknown as AgentEvent, ...p.events].slice(0, 12),
          probes: (m as unknown as AgentEvent).what === 'lock test' ? [...probes.current] : p.probes }));
      } else if (m.type === 'probe') {
        if ((m as unknown as Probe).phase === 'before' && probes.current.length >= 3) probes.current = [];
        probes.current.push(m as unknown as Probe);
      }
    });
    return () => es.close();
  }, [active]);
  return s;
}

const CONTROLS: { cmd: string; label: string; note: string }[] = [
  { cmd: 'load on', label: 'Start load', note: 'ward_sync burns CPU' },
  { cmd: 'load off', label: 'Stop load', note: '' },
  { cmd: 'prio dose 12', label: 'Pump below load', note: 'priority 12' },
  { cmd: 'prio dose 24', label: 'Pump above load', note: 'priority 24' },
  { cmd: 'crash sensor', label: 'Crash the sensor', note: 'SIGKILL flow_sensor' },
  { cmd: 'lock test', label: 'Run lock test', note: 'locks ward_sync until reboot' },
  { cmd: 'reset', label: 'Reset counters', note: '' },
];

function phaseOf(t: Tick): Series['phase'] {
  return !t.sync.load_on ? 'baseline' : t.dose.prio > t.sync.prio ? 'fixed' : 'inverted';
}

function LiveTab({ live, ev }: { live: LiveState; ev: Evidence }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const last = live.ticks.at(-1);
  const series = useMemo(() => {
    const out: Series[] = [];
    for (const t of live.ticks) {
      const ph = phaseOf(t);
      if (out.at(-1)?.phase !== ph) out.push({ phase: ph, pts: [] });
      out.at(-1)!.pts.push({ t: t.t_ms / 1000, late_us: t.dose.last_late_us, misses: t.dose.misses, cycles: t.dose.cycles });
    }
    return out;
  }, [live.ticks]);

  const send = async (cmd: string) => {
    setBusy(cmd); setErr('');
    try {
      const r = await fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd }) });
      if (!r.ok) setErr((await r.json()).error ?? 'failed');
    } catch { setErr('dashboard server unreachable'); }
    setBusy('');
  };

  if (!live.up && !last) return (<section className="empty">
    <h2>No target connected</h2>
    <p>Live mode talks to the Vigil agent on the QNX target. Start it with <code>run-qemu.ps1</code> (QEMU forwards port 5050), and this page connects within a few seconds.</p>
    <p className="muted">Nothing on this tab is simulated by the dashboard. With no target there is nothing to show. The Evidence tab replays real captures.</p>
  </section>);

  const d = last?.dose, g = last?.guard, sy = last?.sync;
  return (<>
    <section className="tiles">
      <div className="tile"><div className="k">Flow (simulated)</div><div className="n">{d ? (d.flow_mlh_x10 / 10).toFixed(1) : '–'}<small>ml/h</small></div></div>
      <div className="tile"><div className="k">Deadline misses</div><div className={'n ' + (d?.misses ? 'bad' : 'good')}>{d?.misses ?? '–'}<small>/ {d?.cycles ?? 0} since reset</small></div></div>
      <div className="tile"><div className="k">Last sensor recovery</div><div className="n">{g?.restarts ? ms(g.last_recovery_us) : '–'}<small>{g?.restarts ? `ms · ${g.restarts} restart${g.restarts === 1 ? "" : "s"}` : 'no crash yet'}</small></div></div>
      <div className="tile"><div className="k">ward_sync</div><div className="n">{sy?.locked ? 'locked' : 'open'}<small>prio {sy?.prio ?? '–'} · load {sy?.load_on ? 'on' : 'off'}</small></div></div>
    </section>
    <section className="livegrid">
      <figure className="fig">
        <div className="figtop"><span>Dose lateness, live · pump prio {d?.prio ?? '–'} vs load prio {sy?.prio ?? '–'}</span>
          <span className="muted">{live.up ? 'streaming' : 'disconnected'}</span></div>
        {series.length ? <TimingChart series={series} periodUs={d?.period_us ?? ev.period_us} live height={280} /> : <p className="muted">Waiting for ticks…</p>}
      </figure>
      <div className="side">
        <div className="fig"><div className="figtop"><span>Controls</span>{err && <span className="bad">{err}</span>}</div>
          <div className="controls">{CONTROLS.map((c) => (
            <button key={c.cmd} disabled={!live.up || !!busy} onClick={() => send(c.cmd)} title={c.note}>
              {c.label}{c.note && <small>{c.note}</small>}</button>))}</div></div>
        <div className="fig"><div className="figtop"><span>Events from the agent</span></div>
          <ul className="log">{live.events.length ? live.events.map((e, i) => (
            <li key={i}><span className={e.ok ? 'good' : 'bad'}>{e.ok ? '✓' : '✕'}</span> {e.what}{e.err && <em> · {e.err}</em>}</li>))
            : <li className="muted">No commands yet.</li>}</ul></div>
      </div>
    </section>
    {live.probes && <figure className="fig"><div className="figtop"><span>Last lock test</span></div>
      <LockTable cols={[{ title: 'This target', probes: live.probes }]} /></figure>}
  </>);
}

/* ---------------------------------------------------------------- System */

function SystemTab({ live, ev }: { live: LiveState; ev: Evidence }) {
  const procs = live.procs ?? { type: 'procs' as const, list: ev.system.procs, links: ev.system.links };
  const tick = live.ticks.at(-1) ?? ev.system.tick;
  const name = (pid: number) => procs.list.find((p) => p.pid === pid)?.name ?? `pid ${pid}`;
  const vig = new Set(procs.list.filter((p) => p.vigil).map((p) => p.pid));
  return (<>
    <section className="hero small"><h1>The system under test</h1>
      <p>{live.procs ? 'Live from /proc on the target.' : 'From the last capture (docs/evidence/normal.jsonl). Connect a target for live values.'} Priorities for dose_ctl and ward_sync are their working threads; the others show their main thread.</p></section>
    <ProcList procs={procs.list} prio={{ dose_ctl: tick.dose.prio, ward_sync: tick.sync.prio }} />
    <section className="sysgrid">
      <figure className="fig"><div className="figtop"><span>Open connections from Vigil programs</span><span className="muted">ConnectServerInfo()</span></div>
        <table><thead><tr><th>from</th><th>to</th></tr></thead><tbody>
          {procs.links.filter((l) => vig.has(l.from)).map((l, i) => <tr key={i}><td>{name(l.from)}</td><td>{name(l.to)}</td></tr>)}
        </tbody></table>
        <figcaption>Requests to dose_ctl, guardian and ward_sync open and close a connection each time, so they rarely show here.</figcaption></figure>
      <figure className="fig"><div className="figtop"><span>All processes</span><span className="muted">{procs.list.length}</span></div>
        <div className="tablewrap scroll"><table><thead><tr><th>name</th><th>pid</th><th>prio</th><th>thr</th><th>uid</th></tr></thead><tbody>
          {procs.list.map((p) => <tr key={p.pid} className={p.vigil ? 'vig' : ''}><td>{p.name}</td><td>{p.pid}</td><td>{p.prio}</td><td>{p.threads}</td><td>{p.uid}</td></tr>)}
        </tbody></table></div></figure>
    </section>
  </>);
}

/* ---------------------------------------------------------------- Policy */

const ABILITY_NOTE: Record<string, string> = {
  nonroot: 'may run as a non-root user', prot_exec: 'may map executable code', map_fixed: 'may map memory at a fixed address',
  public_channel: 'may create a channel others can find', pathspace: 'may register a path such as /dev/flow',
  spawn: 'may start other programs', 'network/jailroot': 'networking ability', };

function PolicyTab({ policy }: { policy: { rules: PolicyRule[]; lines: number } | null }) {
  if (!policy) return <section className="empty"><h2>No recorded policy found</h2><p>Expected at image/policy/vigil-recorded.secpol.</p></section>;
  return (<>
    <section className="hero small"><h1>What each program may do</h1>
      <p>QNX&apos;s secpolgenerate watched the system during normal running, recovery and timing tests and wrote down every permission it used ({policy.lines} lines for the whole system). The secure image enforces exactly that. Anything not listed is refused. The attack probes were never part of the recording, so they are not in the policy.</p></section>
    <section className="rules">{policy.rules.map((r) => (
      <div className="fig" key={r.type}><div className="figtop"><span className="mono">{r.type}</span><span className="muted">{r.program}</span></div>
        {r.attach.length > 0 && <><div className="k">may register</div><ul className="chips">{r.attach.map((a) => <li key={a}>{a}</li>)}</ul></>}
        <div className="k">abilities</div>
        <ul className="abil">{r.abilities.map((a) => <li key={a}><code>{a}</code><span>{ABILITY_NOTE[a] ?? (a.startsWith('channel_connect') ? 'may connect to these types' : a.startsWith('xprocess_query') ? 'may read these processes’ details' : '')}</span></li>)}</ul>
      </div>))}</section>
  </>);
}
