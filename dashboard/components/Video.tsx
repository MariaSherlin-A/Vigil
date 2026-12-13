'use client';
// Background footage. React does not put `muted` into server HTML, and browsers only autoplay muted
// video, so it is set on the element directly. Respects "reduce motion": then only the poster shows.
// lazy: nothing loads until the clip comes near the screen, not even the poster (the posters below
//   the fold competed with the hero's on a slow phone network: G13 Lighthouse); the poster is set
//   1000 px early, the clip starts at 200 px.
// wide: the clip plays only on screens wider than 700 px; phones keep the poster (page weight).
import { useEffect, useRef } from 'react';

export default function Video({ src, poster, lazy = false, wide = false }: { src: string; poster: string; lazy?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      (wide && !window.matchMedia('(min-width: 701px)').matches);
    if (!lazy) {
      if (still) { v.pause(); return; }
      v.src = src; v.play().catch(() => {}); return;
    }
    const near = (margin: string, go: () => void) => {
      const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: margin });
      io.observe(v);
      return io;
    };
    const watchers = [near('1000px', () => { v.poster = poster; })];
    if (!still) watchers.push(near('200px', () => { v.src = src; v.play().catch(() => {}); }));
    return () => watchers.forEach((io) => io.disconnect());
  }, [lazy, wide, src, poster]);
  const deferred = lazy || wide;
  return <video ref={ref} src={deferred ? undefined : src} poster={lazy ? undefined : poster} muted loop playsInline
    autoPlay={!deferred} preload={deferred ? 'none' : 'metadata'} aria-hidden="true" />;
}
