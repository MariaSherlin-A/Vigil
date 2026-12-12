/** The v3 film's look: the website's palette and type (dashboard/app/globals.css), and shared pieces. */
import React, { useEffect, useState } from "react";
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, useCurrentFrame } from "remotion";

export const C = {
  paper: "#EEECE7",
  surface: "#F8F7F4",
  tile: "#E4E1DA",
  ink: "#1F1F1D",
  muted: "#5C5A54",
  line: "#D8D4CB",
  grid: "#E6E3DC",
  accent: "#FF5B1F",
  accentInk: "#C2410C",
  good: "#2F7A55",
  goodBg: "#DDEBE2",
  bad: "#B93C1B",
  badBg: "#F8DDD3",
  dark: "#121212",
  // on dark
  dInk: "#F2F0EB",
  dMuted: "#A9A69E",
  dSurface: "#1B1B1A",
  dLine: "#2C2B29",
  dGood: "#4CC287",
  dBad: "#FF6A47",
};

export const F = {
  sans: "'Inter Tight', 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', Consolas, monospace",
};

/** Loads the site's fonts before any frame renders. */
export function useFonts(): void {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=block";
    link.onload = () => {
      const want = ["500 60px 'Inter Tight'", "600 20px 'Inter Tight'", "400 20px 'Inter Tight'", "500 20px 'JetBrains Mono'", "700 20px 'JetBrains Mono'", "400 20px 'JetBrains Mono'"];
      Promise.all(want.map((f) => document.fonts.load(f))).then(() => continueRender(handle));
    };
    link.onerror = () => continueRender(handle);
    document.head.appendChild(link);
  }, [handle]);
}

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const rise = (frame: number, at: number, dur = 24, ease = easeOut) => interpolate(frame, [at, at + dur], [0, 1], { ...clamp, easing: ease });

/** The site's display type: big, tight, medium weight. */
export const display = (size: number, color: string = C.ink): React.CSSProperties => ({
  fontFamily: F.sans, fontWeight: 500, fontSize: size, lineHeight: 0.98, letterSpacing: "-0.055em", color,
});
export const micro = (color: string = C.muted, size = 18): React.CSSProperties => ({
  fontFamily: F.mono, fontWeight: 500, fontSize: size, letterSpacing: "0.1em", textTransform: "uppercase", color,
});
export const body = (size = 28, color: string = C.muted): React.CSSProperties => ({
  fontFamily: F.sans, fontWeight: 400, fontSize: size, lineHeight: 1.4, color, letterSpacing: "-0.01em",
});

/** Lines that rise out of a mask, one after another. */
export function Rise({ lines, at = 0, size = 120, color = C.ink, accent = C.accent, stagger = 6 }: {
  lines: { text: string; accent?: boolean }[]; at?: number; size?: number; color?: string; accent?: string; stagger?: number;
}) {
  const frame = useCurrentFrame();
  return <div>{lines.map((l, i) => {
    const p = rise(frame, at + i * stagger, 32);
    return <div key={i} style={{ overflow: "hidden", paddingBottom: size * 0.12, marginBottom: -size * 0.08 }}>
      <div style={{ ...display(size, l.accent ? accent : color), transform: `translateY(${(1 - p) * 105}%)` }}>{l.text}</div>
    </div>;
  })}</div>;
}

/** The eyebrow tag of every scene: orange dot, mono caps. */
export function Eyebrow({ text, dark = false, at = 2 }: { text: string; dark?: boolean; at?: number }) {
  const frame = useCurrentFrame();
  const p = rise(frame, at, 20);
  return <div style={{ display: "inline-flex", alignItems: "center", gap: 12, opacity: p, transform: `translateX(${(1 - p) * -16}px)` }}>
    <span style={{ width: 10, height: 10, borderRadius: 5, background: C.accent }} />
    <span style={{ ...micro(dark ? C.dMuted : C.muted, 20) }}>{text}</span>
  </div>;
}

/** The SIMULATION label, as on the site and every contract. */
export function Sim({ dark = false, text = "Simulation · QEMU x86_64 · QNX 8.0" }: { dark?: boolean; text?: string }) {
  const c = dark ? C.dMuted : C.muted;
  return <span style={{ ...micro(c, 16), border: `1.5px solid ${dark ? "#ffffff40" : C.line}`, padding: "6px 12px", borderRadius: 99 }}>{text}</span>;
}

/** A clean cut: a band of the next scene's colour sweeps across. */
export function Sweep({ color }: { color: string }) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 26], [0, 1], { ...clamp, easing: easeInOut });
  if (p <= 0 || p >= 1) return null;
  const x = interpolate(p, [0, 1], [-1.2, 1.2]);
  return <AbsoluteFill style={{ pointerEvents: "none" }}>
    <div style={{ position: "absolute", top: -100, bottom: -100, width: 1500, left: 210, background: color, transform: `translateX(${x * 1920}px) skewX(-12deg)` }} />
  </AbsoluteFill>;
}

/** A callout box around a detail, with a short label tab. Coordinates are scene pixels. */
export function Callout({ x, y, w, h, label, tone = "bad", at, until, side = "top" }: {
  x: number; y: number; w: number; h: number; label: string; tone?: "bad" | "good" | "accent"; at: number; until: number; side?: "top" | "bottom" | "topRight";
}) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [at, at + 14, until - 10, until], [0, 1, 1, 0], clamp);
  if (p <= 0) return null;
  const col = tone === "bad" ? C.dBad : tone === "good" ? C.dGood : C.accent;
  return <div style={{ position: "absolute", left: x - 8, top: y - 8, width: w + 16, height: h + 16, opacity: p,
    border: `3px solid ${col}`, borderRadius: 12, boxShadow: `0 0 0 6px ${col}22`, transform: `scale(${0.98 + 0.02 * p})` }}>
    {label && <span style={{ position: "absolute", ...(side === "topRight" ? { right: -3 } : { left: -3 }), [side === "bottom" ? "top" : "bottom"]: "100%", marginBottom: side === "bottom" ? 0 : 8, marginTop: side === "bottom" ? 8 : 0,
      background: col, color: tone === "accent" ? "#fff" : "#111", fontFamily: F.sans, fontWeight: 600, fontSize: 24, padding: "6px 14px", borderRadius: 8, whiteSpace: "nowrap" }}>{label}</span>}
  </div>;
}

export type Word = { text: string; from: number; to: number };

/** Words that light as the voice reaches them: black type on a light band, a bit small. */
const RED = /^(late|wrong|crash|crashes|freezes|missed|fail|findings|breaks|floods)$/i;
const GOOD = /^(zero|none|fixed|pass|held)$/i;
export function Subtitles({ words }: { words: Word[] }) {
  const frame = useCurrentFrame();
  const lines: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= 9 || (/[.!?:]$/.test(w.text) && cur.length >= 4)) { lines.push(cur); cur = []; }
  }
  if (cur.length) lines.push(cur);
  const line = lines.find((l, i) => frame >= l[0].from - 4 && (i === lines.length - 1 || frame < lines[i + 1][0].from - 4));
  if (!line) return null;
  const end = line[line.length - 1].to + 20;
  const show = interpolate(frame, [line[0].from - 4, line[0].from + 4, end, end + 8], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 30, pointerEvents: "none" }}>
    <div style={{ opacity: show, maxWidth: 1300, padding: "7px 18px 9px", borderRadius: 8, background: "rgba(248,247,244,0.92)",
      fontFamily: F.sans, fontWeight: 500, fontSize: 26, lineHeight: 1.3, textAlign: "center", color: "#111" }}>
      {line.map((w, i) => {
        const bare = w.text.replace(/[^\w-]/g, "");
        const color = RED.test(bare) ? C.bad : GOOD.test(bare) ? C.good : "#111";
        return <span key={i} style={{ color, opacity: frame >= w.from - 2 ? 1 : 0.38 }}>{w.text}{" "}</span>;
      })}
    </div>
  </AbsoluteFill>;
}

/** Fetch a JSON recording from public/ before rendering. */
export function useJson<T>(url: string): T | null {
  const [v, setV] = useState<T | null>(null);
  const [h] = useState(() => delayRender(url));
  useEffect(() => { fetch(url).then((r) => r.json()).then((j) => { setV(j); continueRender(h); }).catch(() => continueRender(h)); }, [url, h]);
  return v;
}
