'use client';
// Background footage. React does not put `muted` into server HTML, and browsers only autoplay muted
// video, so it is set on the element directly. Respects "reduce motion": then only the poster shows.
import { useEffect, useRef } from 'react';

export default function Video({ src, poster, style }: { src: string; poster: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { v.pause(); return; }
    v.play().catch(() => {});
  }, []);
  return <video ref={ref} src={src} poster={poster} muted loop playsInline autoPlay preload="metadata" style={style} aria-hidden="true" />;
}
