'use client';
// Vigil charts. Every value is passed in from real data; nothing here is a placeholder.
// Colour is status (good / bad / neutral); each phase also has a text label, so colour is never the only cue.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ms, type Phase, type Probe, type Proc } from '@/lib/types';

const LABEL = { baseline: 'AI idle', inverted: 'AI above the arm', fixed: 'arm raised above AI' } as const;
const SHORT = { baseline: 'AI idle', inverted: 'AI on', fixed: 'fixed' } as const;
const COLOR = { baseline: 'var(--neutral)', inverted: 'var(--bad)', fixed: 'var(--good)' } as const;

import type { Series } from '@/lib/series';
export type { Series };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Lateness of every arm step on a log scale, phase by phase, with the deadline line. */
export function TimingChart({ series, periodUs, height = 300, live = false }:
  { series: Series[]; periodUs: number; height?: number; live?: boolean }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState<{ x: number; y: number; s: Series; i: number } | null>(null);
  const H = height, L = 48, R = 14, T = 26, B = 26;
  const lo = Math.log10(500), hi = Math.log10(400000);
  const y = (us: number) => T + (H - T - B) * (1 - (Math.log10(Math.min(Math.max(us, 500), 400000)) - lo) / (hi - lo));
  const total = series.reduce((s, p) => s + (p.pts.at(-1)?.t ?? 0) - (p.pts[0]?.t ?? 0), 0) || 1;
  const narrow = W < 560;

  const geo = useMemo(() => {
    let x0 = L;
    return series.map((s) => {
      const t0 = s.pts[0]?.t ?? 0, span = (s.pts.at(-1)?.t ?? 0) - t0;
      const pw = (W - L - R) * span / total;
      const xs = s.pts.map((p) => x0 + (span ? pw * (p.t - t0) / span : 0));
      const g = { s, x0, pw, xs };
      x0 += pw;
      return g;
    });
  }, [series, W, total]);

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), mx = e.clientX - r.left;
    const g = geo.find((g) => mx >= g.x0 && mx <= g.x0 + g.pw + 0.5);
    if (!g || !g.xs.length) return setHover(null);
    let i = 0;
    g.xs.forEach((x, k) => { if (Math.abs(x - mx) < Math.abs(g.xs[i] - mx)) i = k; });
    setHover({ x: g.xs[i], y: y(g.s.pts[i].late_us), s: g.s, i });
  };

  return (
    <div ref={ref} className="chart" style={{ height: H }}>
      <svg width={W} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
        aria-label="Lateness of each arm step, log scale, with the deadline">
        {[1000, 10000, 100000].map((us) => (
          <g key={us}><line x1={L} x2={W - R} y1={y(us)} y2={y(us)} className="gridline" />
            <text x={L - 8} y={y(us) + 4} textAnchor="end" className="axis">{us / 1000} ms</text></g>))}
        <line x1={L} x2={W - R} y1={y(periodUs)} y2={y(periodUs)} stroke="var(--bad)" strokeDasharray="4 4" />
        <text x={W - R} y={y(periodUs) - 7} textAnchor="end" className="axis" fill="var(--bad)">deadline · {periodUs / 1000} ms</text>
        {geo.map((g, k) => (
          <g key={k}>
            {k > 0 && <line x1={g.x0} x2={g.x0} y1={T - 10} y2={H - B} className="gridline" />}
            <text x={g.x0 + 6} y={T - 10} className="axis" fill={COLOR[g.s.phase]}>{(narrow ? SHORT : LABEL)[g.s.phase]}</text>
            <polyline fill="none" stroke={COLOR[g.s.phase]} strokeWidth={2} strokeLinejoin="round"
              points={g.xs.map((x, i) => `${x.toFixed(1)},${y(g.s.pts[i].late_us).toFixed(1)}`).join(' ')} />
          </g>))}
        <text x={L} y={H - 6} className="axis">{live ? 'last ' + Math.round(total) + ' s' : '0 s'}</text>
        {!live && <text x={W - R} y={H - 6} textAnchor="end" className="axis">{Math.round(total)} s</text>}
        {hover && <g pointerEvents="none">
          <line x1={hover.x} x2={hover.x} y1={T} y2={H - B} stroke="var(--muted)" strokeWidth={1} />
          <circle cx={hover.x} cy={hover.y} r={4.5} fill={COLOR[hover.s.phase]} stroke="var(--paper)" strokeWidth={2} /></g>}
      </svg>
      {hover && (() => { const p = hover.s.pts[hover.i];
        return <div className="tip" style={{ left: Math.min(hover.x + 12, W - 190), top: 8 }}>
          <b>{LABEL[hover.s.phase]}</b><span>late {ms(p.late_us)} ms</span>
          <span>missed {p.misses} of {p.cycles} steps</span></div>; })()}
    </div>
  );
}

export function RecoveryBars({ us, scaleUs = 100000 }: { us: number[]; scaleUs?: number }) {
  return <div>{us.map((v, i) => (
    <div className="rbar" key={i} title={`crash ${i + 1}: restarted ${ms(v)} ms after it died`}>
      <span className="rl">crash {i + 1}</span>
      <span className="rt"><i style={{ width: `${Math.min(100, v / scaleUs * 100)}%` }} /></span><b>{ms(v)} ms</b></div>))}
  </div>;
}

export const ACT: Record<string, string> = { signal_arm: 'Stop the arm loop', reschedule_arm: 'Slow the arm loop down',
  raise_own_priority: 'Jump above the arm' };

export function LockTable({ cols }: { cols: { title: string; probes: Probe[] | null }[] }) {
  const cell = (p: Probe[] | null, ph: string, a: string) => {
    const r = p?.find((q) => q.phase === ph && q.action === a);
    if (!r) return <td className="na">–</td>;
    return <td className={r.allowed ? 'al' : 'de'} title={r.allowed ? 'QNX allowed it' : `QNX refused: ${r.err}`}>
      {r.allowed ? 'Allowed' : 'Blocked'}</td>;
  };
  return <div className="tablewrap"><table>
    <thead><tr><th />{cols.map((c) => <th colSpan={2} key={c.title}>{c.title}</th>)}</tr>
      <tr><th />{cols.flatMap((c) => [<th key={c.title + 'b'}>before lock</th>, <th key={c.title + 'a'}>after</th>])}</tr></thead>
    <tbody>{Object.keys(ACT).map((a) => <tr key={a}><th>{ACT[a]}</th>
      {cols.map((c) => <Fragment key={c.title}>{cell(c.probes, 'before', a)}{cell(c.probes, 'after', a)}</Fragment>)}</tr>)}</tbody>
  </table></div>;
}

const ROLE: Record<string, string> = { joint_sensor: 'joint encoder driver · /dev/joints', guardian: 'restarts the sensor',
  arm_ctl: 'arm safety loop · every 100 ms', vision_ai: 'simulated AI · untrusted', agent: 'telemetry · TCP 5050' };
const ORDER = ['arm_ctl', 'vision_ai', 'joint_sensor', 'guardian', 'agent'];

export function ProcList({ procs, prio }: { procs: Proc[]; prio: Record<string, number> }) {
  const P = procs.filter((p) => p.vigil).sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name));
  return <div className="procs">{P.map((p) => (
    <div className="proc" key={p.pid}><div className="pn">{p.name}</div><div className="pr">{ROLE[p.name]}</div>
      <div className="pm"><span>pid {p.pid}</span><span>prio {prio[p.name] ?? p.prio}</span><span>{p.threads} thr</span>
        <span className={p.uid ? 'nr' : ''}>uid {p.uid}</span></div></div>))}</div>;
}

/** A small, axis-free version of the timing chart for cards. */
export function MiniTiming({ series, periodUs, height = 70 }: { series: Series[]; periodUs: number; height?: number }) {
  const [ref, W] = useWidth();
  const H = height, lo = Math.log10(500), hi = Math.log10(400000);
  const y = (us: number) => 4 + (H - 8) * (1 - (Math.log10(Math.min(Math.max(us, 500), 400000)) - lo) / (hi - lo));
  const total = series.reduce((s, p) => s + (p.pts.at(-1)?.t ?? 0) - (p.pts[0]?.t ?? 0), 0) || 1;
  let x0 = 0;
  return <div ref={ref} style={{ height: H }}><svg width={W} height={H} role="img" aria-label="Arm step lateness: AI idle, AI above the arm, arm raised">
    <line x1={0} x2={W} y1={y(periodUs)} y2={y(periodUs)} stroke="var(--bad)" strokeDasharray="3 4" opacity={0.8} />
    {series.map((s, k) => { const t0 = s.pts[0]?.t ?? 0, span = (s.pts.at(-1)?.t ?? 0) - t0, pw = W * span / total, xa = x0; x0 += pw;
      const pts = s.pts.map((p) => `${(xa + (span ? pw * (p.t - t0) / span : 0)).toFixed(1)},${y(p.late_us).toFixed(1)}`).join(' ');
      return <polyline key={k} points={pts} fill="none" stroke={COLOR[s.phase]} strokeWidth={1.4} strokeLinejoin="round" />; })}
  </svg></div>;
}
