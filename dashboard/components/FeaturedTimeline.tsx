'use client';
// Home page: one attack's kernel-trace timeline, before and after the fixes, on the same scale
// and zoomed to the same moment (the attack's start). Loaded when it scrolls into view.
import { useEffect, useRef, useState } from 'react';
import Timeline from './Timeline';
import { asset, type Timeline as TL } from '@/lib/report';

export default function FeaturedTimeline({ runs, file, label }:
  { runs: { id: string; title: string; dir: string }[]; file: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tls, setTls] = useState<(TL | null)[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(async (e) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      try {
        setTls(await Promise.all(runs.map((r) => fetch(asset(`/reports/${r.id}/${file}`)).then((x) => (x.ok ? x.json() : null)))));
      } catch { setErr(true); }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [runs, file]);

  // Same window for both: from just before the attack mark, 12 periods long.
  const win = (tl: TL): [number, number] => {
    const m = tl.marks.find((x) => x.label === label);
    const a = m ? m.at_ms - tl.period_ms * 2 : 0;
    return [a, a + tl.period_ms * 14];
  };

  return <div ref={ref} className="feat">
    {err && <p className="alert">The timeline could not be loaded.</p>}
    {!tls && !err && <div className="skeleton tall" aria-busy="true">Loading the kernel trace...</div>}
    {tls && runs.map((r, i) => tls[i] && <div key={r.id} className="featrow">
      <p className="k muted">{r.title}</p>
      <Timeline tl={tls[i]!} compact window={win(tls[i]!)} src={`${r.dir}/${file} (from ${tls[i]!.source})`} />
    </div>)}
  </div>;
}
