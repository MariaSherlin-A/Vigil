'use client';
// A figure that counts up once when it scrolls into view (the final value is the real one, and is
// what screen readers and no-JS visitors get). Reduced motion: no animation.
import { useEffect, useRef, useState } from 'react';

export default function CountUp({ value, prefix = '' }: { value: number; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setV(0);
    const io = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now: number) => {
        const q = Math.min(1, (now - t0) / 1400);
        setV(Math.round(value * (1 - Math.pow(1 - q, 3))));
        if (q < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [value]);
  return <span ref={ref}><span className="sr">{prefix}{value.toLocaleString('en-US')}</span><span aria-hidden="true">{prefix}{v.toLocaleString('en-US')}</span></span>;
}
