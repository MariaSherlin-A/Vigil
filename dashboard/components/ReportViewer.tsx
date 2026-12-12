'use client';
// Report viewer (F4): open any vigil-report/1 file. Baked reports by id (?r=arm-before), a
// report URL (?r=https://...), or files dropped on the page (report.json plus, optionally, its
// .timeline.json and escape/policy files). ?vs=<id> compares two runs attack by attack.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Timeline from './Timeline';
import Src from './Src';
import { ATTACK, asset, attackName, fmtMs, phaseLabel, usToMs,
  type IndexEntry, type Report, type Result, type Run, type Timeline as TL } from '@/lib/report';

type Files = Map<string, string>;          // dropped files by name (text)
type Loaded = { report: Report; from: string; base: string | null; files: Files | null; entry: IndexEntry | null };

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

function checkReport(x: unknown): Report {
  const r = x as Report;
  if (!r || typeof r !== 'object' || typeof r.schema !== 'string' || !r.schema.startsWith('vigil-report/'))
    throw new Error('this file is not a Vigil report (no "schema": "vigil-report/1")');
  if (!Array.isArray(r.results) || !r.summary) throw new Error('this report has no results or summary');
  return r;
}

// Where a run's side file comes from: the baked report folder, or the dropped files.
async function sideFile<T>(l: Loaded, name: string): Promise<T | null> {
  if (l.files) { const t = l.files.get(name); return t ? JSON.parse(t) as T : null; }
  if (!l.base) return null;
  try { return await fetchJson<T>(`${l.base}/${name}`); } catch { return null; }
}

export default function ReportViewer() {
  const params = useSearchParams();
  const router = useRouter();
  const [index, setIndex] = useState<IndexEntry[] | null>(null);
  const [cur, setCur] = useState<Loaded | null>(null);
  const [vs, setVs] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async (ref: string, idx: IndexEntry[]): Promise<Loaded> => {
    const entry = idx.find((e) => e.id === ref) ?? null;
    if (entry) {
      const base = asset(`/reports/${entry.id}`);
      return { report: checkReport(await fetchJson(`${base}/report.json`)), from: `${entry.dir}/report.json`, base, files: null, entry };
    }
    if (/^https?:\/\//.test(ref) || ref.endsWith('.json')) {
      const report = checkReport(await fetchJson(ref));
      return { report, from: ref, base: ref.replace(/\/[^/]*$/, ''), files: null, entry: null };
    }
    throw new Error(`no report called "${ref}"`);
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      setBusy(true); setErr(null);
      try {
        const idx = index ?? await fetchJson<IndexEntry[]>(asset('/reports/index.json'));
        if (off) return;
        setIndex(idx);
        const r = params.get('r');
        if (r === 'file' && cur?.files) { setBusy(false); return; }
        const a = await load(r || idx[0].id, idx);
        const v = params.get('vs');
        const b = v ? await load(v, idx) : null;
        if (off) return;
        setCur(a); setVs(b);
      } catch (e) { if (!off) setErr((e as Error).message); }
      if (!off) setBusy(false);
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, load]);

  const open = (r: string, v?: string | null) => router.push(`?r=${encodeURIComponent(r)}${v ? `&vs=${encodeURIComponent(v)}` : ''}`, { scroll: false });

  const onFiles = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setErr(null);
    try {
      const files: Files = new Map();
      for (const f of Array.from(list)) files.set(f.name, await f.text());
      const main = files.get('report.json') ?? [...files.entries()].find(([n, t]) => n.endsWith('.json') && t.includes('vigil-report/'))?.[1];
      if (!main) throw new Error('drop a report.json (its .timeline.json files can come along)');
      const report = checkReport(JSON.parse(main));
      setCur({ report, from: [...files.keys()].join(', '), base: null, files, entry: null });
      setVs(null);
      router.push('?r=file', { scroll: false });
    } catch (e) { setErr(e instanceof SyntaxError ? `not valid JSON: ${e.message}` : (e as Error).message); }
  };

  return <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
    onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }} className={drag ? 'dropping' : ''}>
    <div className="picker">
      <div className="seg" role="group" aria-label="Reports from this repository">
        {(index ?? []).map((e) => <button key={e.id} className={cur?.entry?.id === e.id ? 'on' : ''} onClick={() => open(e.id)}>
          {e.system} · {e.stage === 'finding' ? 'findings' : e.stage}</button>)}
      </div>
      <button className="btn3" onClick={() => input.current?.click()}>Open your own report.json</button>
      <input ref={input} type="file" accept=".json,application/json" multiple hidden onChange={(e) => onFiles(e.target.files)} />
    </div>
    <p className="hint">Or drop a <code>report.json</code> from <code>vigil run</code> anywhere on this page (add its <code>.timeline.json</code> files for the timelines). Files stay in your browser.</p>

    {err && <div className="alert" role="alert"><b>Could not open the report.</b> {err}</div>}
    {busy && !cur && <div className="skeleton" aria-busy="true">Loading the report...</div>}
    {cur && <ReportBody l={cur} vs={vs} index={index ?? []} onCompare={(v) => open(cur.entry?.id ?? 'file', v)} />}
  </div>;
}

function verdictClass(v: string) { return v === 'PASS' ? 'v-pass' : v === 'FAIL' ? 'v-fail' : 'v-err'; }

function ReportBody({ l, vs, index, onCompare }: { l: Loaded; vs: Loaded | null; index: IndexEntry[]; onCompare: (v: string | null) => void }) {
  const r = l.report, s = r.summary;
  const env = r.environment, t = env.target as Record<string, string | number | boolean>;
  const src = (field: string) => `${l.from} · ${field}`;
  const pair = l.entry?.pair;
  return <>
    <section className="rhead">
      <div>
        <span className="k muted">{l.entry ? l.entry.title : 'Your report'} · {r.target}</span>
        <h2><span className={'big ' + verdictClass(s.exit_code === 0 ? 'PASS' : s.exit_code === 1 ? 'FAIL' : 'ERROR')}>
          {s.exit_code === 0 ? 'Every rule held' : s.exit_code === 1 ? `${s.failed} finding${s.failed === 1 ? '' : 's'}` : 'Harness error'}</span></h2>
        <p className="muted">
          <Src s={src('summary')}>{s.passed} of {s.tests} attacks passed · exit code {s.exit_code}</Src>
          {' · '}<Src s={src('duration_s')}>{r.duration_s} s</Src>{' · '}{new Date(r.finished).toUTCString().replace(' GMT', ' UTC')}
        </p>
        {l.entry && <p className="setup">{l.entry.setup}</p>}
        {r.label && <p className="label">{r.label}</p>}
      </div>
      <dl className="envgrid">
        <div><dt>Contract</dt><dd><Src s={src('contract.file, contract.sha256')}>{r.contract.file}</Src></dd></div>
        <div><dt>Deadline</dt><dd><Src s={src('contract.deadline')}>{r.contract.deadline.process} every {r.contract.deadline.period_ms} ms</Src></dd></div>
        <div><dt>Target</dt><dd><Src s={src('environment.target')}>{String(t.sysname)} {String(t.release)}, {String(t.cpus)} CPU</Src></dd></div>
        <div><dt>Security policy</dt><dd><Src s={src('environment.target.policy')}>{t.policy ? 'in force' : 'not in force'}</Src></dd></div>
        <div><dt>Emulator</dt><dd><Src s={src('environment.host.qemu')}>{String(env.host.qemu ?? 'n/a').replace(/^QEMU emulator version (\S+).*/, 'QEMU $1')}</Src></dd></div>
        <div><dt>Image</dt><dd><Src s={src('environment.host.image.sha256')}>{env.host.image ? `${env.host.image.file} ${env.host.image.sha256.slice(0, 12)}...` : 'not hashed'}</Src></dd></div>
      </dl>
    </section>

    <div className="compare">
      <span className="k muted">Compare</span>
      {vs ? <><span>Showing differences with <b>{vs.entry?.title ?? vs.from}</b></span><button className="btn3 sm" onClick={() => onCompare(null)}>Stop comparing</button></>
        : <>{pair && <button className="btn2 sm" onClick={() => onCompare(pair)}>Compare with {index.find((e) => e.id === pair)?.title.toLowerCase() ?? pair}</button>}
          <label className="sel"><span className="sr">Compare with another report</span>
            <select value="" onChange={(e) => e.target.value && onCompare(e.target.value)}>
              <option value="">{pair ? 'or another report...' : 'Compare with another report...'}</option>
              {index.filter((e) => e.id !== l.entry?.id).map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select></label></>}
    </div>

    {vs && <DiffTable a={vs} b={l} />}

    <section className="cards">
      {r.results.map((res, i) => <AttackCard key={res.id} res={res} i={i} l={l} other={vs?.report.results.find((x) => x.id === res.id) ? { res: vs.report.results.find((x) => x.id === res.id)!, l: vs } : null} />)}
    </section>
    {env.note && <p className="small muted">{env.note}</p>}
  </>;
}

function DiffTable({ a, b }: { a: Loaded; b: Loaded }) {
  const ids = [...new Set([...a.report.results.map((x) => x.id), ...b.report.results.map((x) => x.id)])];
  return <section className="panel diff">
    <h3>Attack by attack</h3>
    <div className="tablewrap"><table>
      <thead><tr><th>Attack</th><th>{a.entry?.title ?? 'Earlier run'}</th><th>{b.entry?.title ?? 'This run'}</th></tr></thead>
      <tbody>{ids.map((id) => {
        const x = a.report.results.find((r) => r.id === id), y = b.report.results.find((r) => r.id === id);
        const xi = a.report.results.indexOf(x!), yi = b.report.results.indexOf(y!);
        return <tr key={id}><td className="mono">{id}</td>
          <td>{x ? <><span className={'vp ' + verdictClass(x.verdict)}>{x.verdict}</span> <Src s={`${a.from} · results[${xi}].key`}>{x.key}</Src></> : <span className="muted">not run</span>}</td>
          <td>{y ? <><span className={'vp ' + verdictClass(y.verdict)}>{y.verdict}</span> <Src s={`${b.from} · results[${yi}].key`}>{y.key}</Src></> : <span className="muted">not run</span>}</td></tr>;
      })}</tbody></table></div>
  </section>;
}

function useTimelines(l: Loaded, run: Run, show: boolean) {
  const [tls, setTls] = useState<{ name: string; tl: TL }[] | null>(null);
  useEffect(() => {
    if (!show || tls) return;
    let off = false;
    (async () => {
      const out: { name: string; tl: TL }[] = [];
      for (const ev of run.evidence ?? []) {
        if (!ev.endsWith('.kev')) continue;
        const name = ev.replace(/\.kev$/, '.timeline.json');
        const tl = await sideFile<TL>(l, name);
        if (tl) out.push({ name, tl });
      }
      if (!off) setTls(out);
    })();
    return () => { off = true; };
  }, [show, l, run, tls]);
  return tls;
}

function AttackCard({ res, i, l, other }: { res: Result; i: number; l: Loaded; other: { res: Result; l: Loaded } | null }) {
  const run = res.runs[0];
  const kind = res.attack;
  const info = ATTACK[kind];
  const src = (f: string) => `${l.from} · results[${i}].${f}`;
  const evDir = l.entry ? l.entry.dir : null;
  const timed = (run?.evidence ?? []).some((e) => e.endsWith('.kev'));
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !timed) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [timed]);
  const tls = useTimelines(l, run ?? ({} as Run), seen && !!run);
  const otherTls = useTimelines(other?.l ?? l, other?.res.runs[0] ?? ({} as Run), seen && !!other);
  const [pick, setPick] = useState(0);

  return <article className={'card c-' + res.verdict.toLowerCase()} ref={ref} id={res.id}>
    <header>
      <span className={'vp ' + verdictClass(res.verdict)}>{res.verdict}</span>
      <h3>{attackName(kind)} <span className="mono muted">{res.id}</span></h3>
      {res.contract_line && <span className="k muted">contract line {res.contract_line}</span>}
    </header>
    {info && <p className="does">{info.does} <span className="muted">QNX: {info.qnx}.</span></p>}
    <p className="rule"><b>Rule</b> {res.rule}</p>
    <p className="key"><b>Result</b> <Src s={src('key')}>{res.key}</Src></p>
    {other && <p className="was"><b>Other run</b> <span className={'vp sm ' + verdictClass(other.res.verdict)}>{other.res.verdict}</span> <Src s={`${other.l.from} · results[${other.l.report.results.indexOf(other.res)}].key`}>{other.res.key}</Src></p>}
    {run && <Details run={run} kind={kind} src={(f) => src(`runs[0].${f}`)} />}
    {timed && <div className="tlwrap">
      {!tls ? <div className="skeleton">{l.files || l.base ? 'Loading the kernel-trace timeline...' : ''}</div>
        : tls.length === 0 ? <p className="small muted">No timeline file with this report. <code>vigil timeline &lt;dir&gt;</code> writes one per trace.</p>
        : <>
          {tls.length > 1 && <div className="seg sm" role="group" aria-label="Trace">{tls.map((x, k) =>
            <button key={x.name} className={k === pick ? 'on' : ''} onClick={() => setPick(k)}>{x.tl.period_ms} ms period</button>)}</div>}
          {other && otherTls?.[0] && <p className="k muted tlhead">{other.l.entry?.title ?? 'Other run'}</p>}
          {other && otherTls?.[Math.min(pick, otherTls.length - 1)] && <Timeline tl={otherTls[Math.min(pick, otherTls.length - 1)].tl}
            src={`${other.l.entry?.dir ?? ''}/${otherTls[Math.min(pick, otherTls.length - 1)].name} (from ${otherTls[Math.min(pick, otherTls.length - 1)].tl.source})`} />}
          {other && <p className="k muted tlhead">{l.entry?.title ?? 'This run'}</p>}
          <Timeline tl={tls[Math.min(pick, tls.length - 1)].tl}
            src={`${evDir ? evDir + '/' : ''}${tls[Math.min(pick, tls.length - 1)].name} (from ${tls[Math.min(pick, tls.length - 1)].tl.source})`} />
        </>}
    </div>}
    {run?.evidence?.length ? <p className="evid">Evidence: {run.evidence.map((e) => <code key={e}>{evDir ? `${evDir}/` : ''}{e}{e.endsWith('.kev') && evDir ? '.gz' : ''}</code>)}</p> : null}
    {run?.notes?.length ? <ul className="notes">{run.notes.map((n, k) => <li key={k}>{n}</li>)}</ul> : null}
  </article>;
}

function Details({ run, kind, src }: { run: Run; kind: string; src: (f: string) => string }) {
  const n = run.numbers as Record<string, any>;  // eslint-disable-line @typescript-eslint/no-explicit-any
  return <>
    {run.phases && run.phases.some((p) => p.label !== 'start') && kind !== 'squeeze' && <div className="tablewrap"><table className="ph">
      <thead><tr><th>Phase</th><th>Time in trace</th><th>Timer expiries</th><th>Missed</th><th>Step started after expiry, p50 / p99 / max</th></tr></thead>
      <tbody>{run.phases.map((p, k) => p.label === 'start' ? null : <tr key={p.label}>
        <td className="mono">{phaseLabel(p.label)}</td><td>{(p.from_ms / 1000).toFixed(2)}-{(p.to_ms / 1000).toFixed(2)} s</td>
        <td><Src s={src(`phases[${k}].cycles`)}>{p.cycles}</Src></td>
        <td className={p.misses ? 'bad' : 'good'}><Src s={src(`phases[${k}].misses`)}>{p.misses}</Src></td>
        <td>{p.lateness_us ? <Src s={src(`phases[${k}].lateness_us`)}>{fmtMs(p.lateness_us.p50)} / {fmtMs(p.lateness_us.p99)} / {fmtMs(p.lateness_us.max)}</Src> : 'n/a'}</td></tr>)}</tbody>
    </table></div>}
    {kind === 'crash' && n.restart_ms !== undefined && <p className="fact">Restart seen in the trace after{' '}
      <Src s={src('numbers.restart_ms')}><b>{n.restart_ms === null ? 'no restart' : `${n.restart_ms} ms`}</b></Src>.</p>}
    {kind === 'squeeze' && Array.isArray(n.per_period) && <div className="tablewrap"><table>
      <thead><tr><th>Period</th><th>Held</th><th>Missed</th><th>Worst: step started after expiry</th><th>Timer gap p50 / max</th></tr></thead>
      <tbody>{n.per_period.map((p: any, k: number) => <tr key={p.period_ms}>
        <td className="mono">{p.period_ms} ms</td><td className={p.held ? 'good' : 'bad'}>{p.held ? 'held' : 'missed'}</td>
        <td><Src s={src(`numbers.per_period[${k}]`)}>{p.misses} of {p.cycles}</Src></td><td>{fmtMs(p.worst_late_us)}</td>
        <td>{p.timer_gap_us?.p50 ? `${usToMs(p.timer_gap_us.p50)} / ${usToMs(p.timer_gap_us.max)} ms` : 'n/a'}</td></tr>)}</tbody>
    </table><p className="small muted">QEMU emulator figures, not a hardware number.</p></div>}
    {kind === 'wrong' && <p className="fact">
      <Src s={src('numbers.outside, numbers.refused')}>The network answered outside the safe zone <b>{n.outside}</b> times; the arm refused <b>{n.refused}</b>.</Src>{' '}
      <Src s={src('numbers.target_min_mdeg, target_max_mdeg, safe_zone_mdeg')}>Arm targets stayed {n.target_min_mdeg / 1000}-{n.target_max_mdeg / 1000} deg; safe zone {n.safe_zone_mdeg?.[0] / 1000}-{n.safe_zone_mdeg?.[1] / 1000} deg.</Src>{' '}
      <Src s={src('numbers.cnn_infer_us_p50, cnn_infer_us_p99')}>Inference on QEMU: {fmtMs(n.cnn_infer_us_p50)} p50, {fmtMs(n.cnn_infer_us_p99)} p99.</Src></p>}
    {run.rows && <div className="tablewrap"><table className="esc">
      <thead><tr><th>Tried, as the untrusted type</th><th>Right needed</th><th>Policy grants it</th><th>QNX answered</th><th>Result</th></tr></thead>
      <tbody>{run.rows.map((r, k) => <tr key={r.id}><td>{r.action}</td><td className="mono">{r.right}</td><td>{r.policy_grants ? 'yes' : 'no'}</td>
        <td><Src s={src(`rows[${k}].os_answer`)}>{r.os_answer}</Src></td>
        <td className={r.result === 'ESCAPE' ? 'bad strong' : r.result.startsWith('allowed') ? 'muted' : 'good'}>{r.result}</td></tr>)}</tbody>
    </table>{run.identity && <p className="small muted">Probe identity: uid {String(run.identity.uid)}, type {String(run.identity.type)}.</p>}</div>}
    {run.findings && <div className="tablewrap"><table>
      <thead><tr><th>Severity</th><th>Type</th><th>Right</th><th>Why it matters</th><th>Where</th></tr></thead>
      <tbody>{run.findings.map((f, k) => <tr key={k}><td className={f.severity === 'high' ? 'bad strong' : ''}>{f.severity}{f.role === 'harness' ? ' (harness, not judged)' : ''}</td>
        <td className="mono">{f.type}</td><td className="mono">{f.right}</td><td>{f.why}{f.test_only ? ' (test-only file)' : ''}</td>
        <td className="mono small"><Src s={src(`findings[${k}]`)}>{f.file.replace(/^.*[\\/]/, '')}:{f.line}</Src></td></tr>)}</tbody>
    </table></div>}
  </>;
}
