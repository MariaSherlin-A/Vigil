'use client';
// The kernel-trace timeline (F4): what the loop and the attacked processes were doing, step by
// step, from a vigil-timeline/1 file. Every mark, step and span is from the trace; nothing is
// smoothed or invented. Colour is never the only cue: each lane and state has a text label.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Timeline as TL } from '@/lib/report';
import { phaseLabel } from '@/lib/report';

const STATE: Record<string, { label: string; color: string; rank: number }> = {
  run: { label: 'running', color: 'var(--ink)', rank: 4 },
  ready: { label: 'ready, waiting for a CPU', color: 'var(--accent)', rank: 3 },
  stopped: { label: 'stopped (frozen)', color: 'var(--bad)', rank: 2 },
  gone: { label: 'gone (no thread)', color: 'url(#tl-hatch)', rank: 1 },
};
const ROLE: Record<string, string> = { deadline: 'deadline loop', stopped: 'was frozen', restarted: 'died, restarted',
  ended: 'ran, then ended', started: 'started in the run', busy: 'busy' };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(900);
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

// Spans to one rect per pixel run: each pixel shows the busiest state seen in it, as the
// timeline file itself does at 0.1 ms.
function pixelRuns(spans: [number, number, string][], from: number, to: number, px: number) {
  const k = px / (to - from);
  const cell = new Int8Array(Math.ceil(px) + 1);
  for (const [a, b, s] of spans) {
    if (b < from || a > to) continue;
    const r = STATE[s]?.rank ?? 0;
    const x0 = Math.max(0, Math.floor((a - from) * k)), x1 = Math.min(cell.length - 1, Math.max(x0, Math.ceil((b - from) * k) - 1));
    for (let x = x0; x <= x1; x++) if (r > cell[x]) cell[x] = r;
  }
  const byRank = Object.entries(STATE).reduce((m, [n, v]) => ((m[v.rank] = n), m), {} as Record<number, string>);
  const out: { x: number; w: number; s: string }[] = [];
  for (let x = 0; x < cell.length; x++) {
    if (!cell[x]) continue;
    const last = out[out.length - 1];
    if (last && last.s === byRank[cell[x]] && last.x + last.w === x) last.w++;
    else out.push({ x, w: 1, s: byRank[cell[x]] });
  }
  return out;
}

export default function Timeline({ tl, src, compact = false, window: win, playhead, bare = false }:
  { tl: TL; src: string; compact?: boolean; window?: [number, number]; playhead?: number; bare?: boolean }) {
  const [ref, W] = useWidth();
  const marks = tl.marks.filter((m) => m.label !== 'end');
  const end = tl.marks.find((m) => m.label === 'end')?.at_ms ?? tl.duration_ms;
  const phases = marks.filter((m) => m.label !== 'start').map((m, i, a) => ({ label: m.label, from: m.at_ms, to: a[i + 1]?.at_ms ?? end }));
  const attackPhases = phases.filter((p) => !['baseline', 'after'].includes(p.label));
  const whole: [number, number] = [phases[0]?.from ?? 0, end];
  const [view, setView] = useState<[number, number]>(win ?? whole);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { if (win) setView(win); }, [win]);

  const narrow = W < 600;
  const L = narrow ? 8 : 230, R = 12, laneH = compact ? 18 : 22, gap = narrow ? 30 : 10;
  const top = 30, stepH = compact ? 56 : 80;
  const lanesTop = top + stepH + 26;
  const H = lanesTop + tl.lanes.length * (laneH + gap) + 26;
  const [from, to] = view;
  const px = Math.max(10, W - L - R);
  const x = (t: number) => L + ((t - from) / (to - from)) * px;
  const period = tl.period_ms;

  // Step lateness on a log scale from 0.1 ms to 30 periods; the deadline (one period) is marked.
  const lo = Math.log10(0.1), hi = Math.log10(period * 30);
  const yStep = (ms: number) => top + stepH - ((Math.log10(Math.min(Math.max(ms, 0.1), period * 30)) - lo) / (hi - lo)) * stepH;
  // playhead (a replay): only what the trace had recorded up to that moment is drawn
  const upTo = playhead ?? Infinity;
  const steps = useMemo(() => tl.steps.filter((s) => s.t >= from && s.t <= Math.min(to, upTo)), [tl, from, to, upTo]);
  const runs = useMemo(() => tl.lanes.map((l) => pixelRuns(
    l.spans.filter((x) => x[0] < upTo).map((x) => [x[0], Math.min(x[1], upTo), x[2]] as [number, number, string]), from, to, px)),
  [tl, from, to, px, upTo]);
  // The value plotted per step: how long after its expiry the step ended (start late + run time),
  // which is what the deadline rule judges; a step that never ran is drawn at the top.
  const doneMs = (s: TL['steps'][number]) => (s.s === null ? period * 30 : s.late_ms + (s.run_ms ?? 0));

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = from + ((e.clientX - r.left - L) / px) * (to - from);
    if (t < from || t > to || !steps.length) return setHover(null);
    let best = 0;
    steps.forEach((s, i) => { if (Math.abs(s.t - t) < Math.abs(steps[best].t - t)) best = i; });
    setHover(best);
  };
  const hs = hover !== null ? steps[hover] : null;
  const missN = steps.reduce((a, s) => a + s.miss, 0);
  const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 2 : 1)} ms`);

  return <figure className="tl" ref={ref}>
    {!compact && <div className="tlbar" role="group" aria-label="Zoom the timeline">
      <button className={view[0] === whole[0] && view[1] === whole[1] ? 'on' : ''} onClick={() => setView(whole)}>Whole run</button>
      {attackPhases.map((p) => {
        const pad = Math.min(1000, (p.to - p.from) * 0.15);
        const w: [number, number] = [Math.max(whole[0], p.from - pad), Math.min(end, p.from + Math.min(p.to - p.from, period * 12) + pad)];
        return <button key={p.label} className={view[0] === w[0] && view[1] === w[1] ? 'on' : ''} onClick={() => setView(w)}>
          Start of {phaseLabel(p.label)}</button>;
      })}
    </div>}
    <svg width={W} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
      aria-label={`Kernel-trace timeline of ${tl.process}: ${steps.length} timer expiries shown, ${missN} missed. Lanes: ${tl.lanes.map((l) => l.process).join(', ')}.`}>
      <defs><pattern id="tl-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill="var(--surface)" /><line x1="0" y1="0" x2="0" y2="5" stroke="var(--bad)" strokeWidth="2" /></pattern></defs>
      {phases.map((p) => {
        const a = Math.max(from, p.from), b = Math.min(to, p.to);
        if (b <= a) return null;
        const atk = !['baseline', 'after'].includes(p.label);
        return <g key={p.label}>
          <rect x={x(a)} y={top - 4} width={x(b) - x(a)} height={H - top - 18} fill={atk ? 'var(--atk)' : 'transparent'} />
          <line x1={x(p.from)} x2={x(p.from)} y1={4} y2={H - 22} stroke="var(--muted)" strokeDasharray="2 3" opacity={p.from >= from ? 1 : 0} />
          {x(b) - x(a) > 40 && <text x={x(a) + 5} y={16} className="tlk">{phaseLabel(p.label)}</text>}
        </g>;
      })}
      {!narrow && <text x={0} y={top + 10} className="tlk">step done after</text>}
      <line x1={L} x2={L + px} y1={yStep(period)} y2={yStep(period)} stroke="var(--bad)" strokeDasharray="4 3" />
      <text x={L + px - 2} y={yStep(period) - 4} textAnchor="end" className="tlk bad">deadline {period} ms</text>
      {!narrow && [0.1, 1, 10, 100, 1000].filter((v) => v <= period * 30).map((v) =>
        <text key={v} x={L - 8} y={yStep(v) + 3} textAnchor="end" className="tlax">{v >= 1000 ? `${v / 1000} s` : `${v} ms`}</text>)}
      {steps.map((s, i) => {
        const cx = x(s.t), cy = yStep(doneMs(s));
        return <g key={i}>
          <line x1={cx} x2={cx} y1={top + stepH} y2={cy} stroke={s.miss ? 'var(--bad)' : 'var(--good)'} strokeWidth={steps.length > 300 ? 1 : 2} opacity={0.75} />
          <circle cx={cx} cy={cy} r={s.miss ? 3 : 2} fill={s.miss ? 'var(--bad)' : 'var(--good)'} />
        </g>;
      })}
      {tl.lanes.map((l, i) => {
        const y = lanesTop + i * (laneH + gap);
        return <g key={l.process}>
          <text x={narrow ? L : L - 10} y={narrow ? y - 6 : y + laneH / 2 + 4} textAnchor={narrow ? 'start' : 'end'} className="tll">
            {l.process}<tspan className="tlk" dx={6}>{ROLE[l.role] ?? l.role}</tspan></text>
          <rect x={L} y={y} width={px} height={laneH} fill="var(--grid)" rx={3} />
          {runs[i].map((r, k) => <rect key={k} x={L + r.x} y={y + (r.s === 'run' ? 0 : 3)} width={r.w} height={r.s === 'run' ? laneH : laneH - 6} fill={STATE[r.s].color} />)}
        </g>;
      })}
      <text x={L} y={H - 6} className="tlax">{fmt(from)}</text>
      <text x={L + px} y={H - 6} textAnchor="end" className="tlax">{fmt(to)} from trace start</text>
      {playhead !== undefined && playhead < to && <line x1={x(Math.max(from, playhead))} x2={x(Math.max(from, playhead))} y1={4} y2={H - 22} stroke="var(--accent)" strokeWidth={2} />}
      {hs && <line x1={x(hs.t)} x2={x(hs.t)} y1={top} y2={H - 22} stroke="var(--ink)" opacity={0.35} />}
    </svg>
    {!bare && <><div className="tlinfo" aria-live="polite">
      {hs ? <span><b className={hs.miss ? 'bad' : 'good'}>{hs.miss ? 'Missed' : 'On time'}</b> · timer expiry at {fmt(hs.t)} ·{' '}
        {hs.s === null ? 'no step ran for it' : <>step started {fmt(hs.late_ms)} after it, ran {hs.run_ms === null ? 'past the trace end' : fmt(hs.run_ms)}</>}</span>
        : <span className="muted">{steps.length} timer expiries in view, {missN} missed. Hover for each step.</span>}
    </div>
    <figcaption className="tllegend">
      <span><i style={{ background: 'var(--good)' }} />step on time</span><span><i style={{ background: 'var(--bad)' }} />step missed its deadline</span>
      {Object.entries(STATE).map(([k, v]) => <span key={k}><i className={k === 'gone' ? 'hatch' : ''} style={k === 'gone' ? {} : { background: v.color }} />{v.label}</span>)}
      <span><i className="blank" />blocked, waiting</span>
      <span className="srcline">Source: {src}</span>
    </figcaption></>}
  </figure>;
}
