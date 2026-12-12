'use client';
// Background footage. React does not put `muted` into server HTML, and browsers only autoplay muted
// video, so it is set on the element directly. Respects "reduce motion": then only the poster shows.
// lazy: nothing but the poster loads until the clip scrolls near the screen.
// wide: the clip plays only on screens wider than 700 px; phones keep the poster (page weight).
import { useEffect, useRef } from 'react';

export default function Video({ src, poster, lazy = false, wide = false }: { src: string; poster: string; lazy?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { v.pause(); return; }
    if (wide && !window.matchMedia('(min-width: 701px)').matches) return;
    if (!lazy) { v.src = src; v.play().catch(() => {}); return; }
    const io = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      v.src = src;
      v.play().catch(() => {});
    }, { rootMargin: '200px' });
    io.observe(v);
    return () => io.disconnect();
  }, [lazy, src]);
  const deferred = lazy || wide;
  return <video ref={ref} src={deferred ? undefined : src} poster={poster} muted loop playsInline autoPlay={!deferred}
    preload={deferred ? 'none' : 'metadata'} aria-hidden="true" />;
}
