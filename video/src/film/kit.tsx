/** The film's look: Vigil's "Evidence report" palette and fonts, and the pieces every scene is built from. */
import React, { useEffect, useState } from "react";
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, useCurrentFrame } from "remotion";
import type { Word } from "./timing";

/** The dashboard's own tokens (dashboard/app/globals.css), light and dark. */
export const C = {
  bg: "#f5f3ee",
  paper: "#fffdf8",
  ink: "#1d1f1e",
  muted: "#6a6c67",
  line: "#e3dfd5",
  grid: "#ebe7dd",
  good: "#1f7a55",
  bad: "#c2412d",
  info: "#5b7a8c",
  amber: "#9a6400",
  // night
  nBg: "#0f1110",
  nPaper: "#1a1d1b",
  nInk: "#e9e7e1",
  nMuted: "#9a9c95",
  nLine: "#2b2f2c",
  nGood: "#4fc28c",
  nBad: "#ef7a63",
  nInfo: "#8fb0c2",
  nAmber: "#e0a645",
};

export const F = {
  serif: "'Newsreader', Georgia, serif",
  sans: "'IBM Plex Sans', 'Segoe UI', sans-serif",
  mono: "'IBM Plex Mono', Consolas, monospace",
};

/** Loads the dashboard's fonts before any frame renders. */
export function useFonts(): void {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=block";
    link.onload = () => {
      const want = ["400 60px Newsreader", "italic 400 60px Newsreader", "400 20px 'IBM Plex Sans'", "600 20px 'IBM Plex Sans'", "500 20px 'IBM Plex Mono'", "600 20px 'IBM Plex Mono'"];
      Promise.all(want.map((f) => document.fonts.load(f))).then(() => continueRender(handle));
    };
    link.onerror = () => continueRender(handle);
    document.head.appendChild(link);
  }, [handle]);
}

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0 → 1 over `dur` frames starting at `at`, eased. */
export const rise = (frame: number, at: number, dur = 24, ease = easeOut) => interpolate(frame, [at, at + dur], [0, 1], { ...clamp, easing: ease });

/** The report's serif headline. */
export const serif = (size: number, color: string = C.ink, italic = false): React.CSSProperties => ({
  fontFamily: F.serif,
  fontWeight: 400,
  fontStyle: italic ? "italic" : "normal",
  fontSize: size,
  lineHeight: 1.04,
  letterSpacing: "-0.022em",
  color,
  fontOpticalSizing: "auto",
});

export const micro = (color: string = C.muted, size = 20): React.CSSProperties => ({
  fontFamily: F.mono,
  fontWeight: 500,
  fontSize: size,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color,
});

/** A headline whose lines rise out of a mask, one after another. Accent lines are set in italic. */
export function TitleLines({
  lines,
  at = 0,
  size = 150,
  color = C.ink,
  accent = C.good,
  stagger = 7,
}: {
  lines: { text: string; accent?: boolean }[];
  at?: number;
  size?: number;
  color?: string;
  accent?: string;
  stagger?: number;
}) {
  const frame = useCurrentFrame();
  return (
    <div>
      {lines.map((l, i) => {
        const p = rise(frame, at + i * stagger, 34);
        return (
          <div key={i} style={{ overflow: "hidden", paddingBottom: size * 0.14, marginBottom: -size * 0.1 }}>
            <div style={{ ...serif(size, l.accent ? accent : color, l.accent), transform: `translateY(${(1 - p) * 105}%)` }}>{l.text}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Thin corner marks, like the crop marks on a printed report. */
export function Corners({ inset = 40, size = 40, color = C.ink, width = 2, opacity = 1 }: { inset?: number; size?: number; color?: string; width?: number; opacity?: number }) {
  const mark = (style: React.CSSProperties, rot: number) => (
    <svg width={size} height={size} viewBox="0 0 40 40" style={{ position: "absolute", ...style, transform: `rotate(${rot}deg)`, opacity }}>
      <path d="M1 40 V1 H40" fill="none" stroke={color} strokeWidth={width * (40 / size)} />
    </svg>
  );
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {mark({ left: inset, top: inset }, 0)}
      {mark({ right: inset, top: inset }, 90)}
      {mark({ right: inset, bottom: inset }, 180)}
      {mark({ left: inset, bottom: inset }, 270)}
    </AbsoluteFill>
  );
}

/** Fine paper grain over everything, alive (the seed moves every few frames). */
export function Grain({ opacity = 0.07 }: { opacity?: number }) {
  const frame = useCurrentFrame();
  const seed = Math.floor(frame / 3) % 9;
  return (
    <AbsoluteFill style={{ pointerEvents: "none", opacity, mixBlendMode: "multiply" }}>
      <svg width="100%" height="100%">
        <filter id={`g${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={3} seed={seed} stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .5 0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#g${seed})`} />
      </svg>
    </AbsoluteFill>
  );
}

/** The faint report grid behind drawn scenes. */
export function Grid({ color = C.grid, step = 80, opacity = 1 }: { color?: string; step?: number; opacity?: number }) {
  return (
    <AbsoluteFill style={{ opacity, backgroundImage: `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`, backgroundSize: `${step}px ${step}px`, backgroundPosition: "-1px -1px" }} />
  );
}

/** A clean cut between scenes: a band of the next scene's colour sweeps across. */
export function Sweep({ color }: { color: string }) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 28], [0, 1], { ...clamp, easing: easeInOut });
  if (p <= 0 || p >= 1) return null;
  const x = interpolate(p, [0, 1], [-1.15, 1.15]);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: -100, bottom: -100, width: 1500, left: 210, background: color, transform: `translateX(${x * 1920}px) skewX(-12deg)` }} />
    </AbsoluteFill>
  );
}

/** Words that light up as the voice reaches them: black type, no outline, on a light band. */
const RED = /^(late|wrong|crash|miss|missed|misses|slipping|kill|dies|busy)$/i;
const GOOD = /^(zero|denied|proof|nothing|again|holds|evidence)$/i;

export function Subtitles({ words }: { words: Word[] }) {
  const frame = useCurrentFrame();
  const lines: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= 9 || (/[.!?:]$/.test(w.text) && cur.length >= 4)) {
      lines.push(cur);
      cur = [];
    }
  }
  if (cur.length) lines.push(cur);
  const line = lines.find((l, i) => frame >= l[0].from - 4 && (i === lines.length - 1 || frame < lines[i + 1][0].from - 4));
  if (!line) return null;
  const end = line[line.length - 1].to + 20;
  const show = interpolate(frame, [line[0].from - 4, line[0].from + 4, end, end + 8], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 34, pointerEvents: "none" }}>
      <div
        style={{
          opacity: show,
          transform: `translateY(${(1 - show) * 8}px)`,
          maxWidth: 1300,
          padding: "8px 20px 10px",
          borderRadius: 6,
          background: "rgba(255,253,248,0.9)",
          fontFamily: F.sans,
          fontWeight: 500,
          fontSize: 27,
          lineHeight: 1.3,
          textAlign: "center",
          color: "#111312",
        }}
      >
        {line.map((w, i) => {
          const lit = frame >= w.from - 2;
          const bare = w.text.replace(/[^\w-]/g, "");
          const color = RED.test(bare) ? C.bad : GOOD.test(bare) ? C.good : "#111312";
          return (
            <span key={i} style={{ color, opacity: lit ? 1 : 0.38 }}>
              {w.text}{" "}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/** The chapter tag in the top-left corner of every recorded scene: "02 — TIMING". */
export function ChapterTag({ n, label, dark = false }: { n: string; label: string; dark?: boolean }) {
  const frame = useCurrentFrame();
  const p = rise(frame, 4, 20);
  return (
    <div style={{ position: "absolute", left: 136, top: 34, display: "flex", alignItems: "center", gap: 16, opacity: p, transform: `translateX(${(1 - p) * -20}px)` }}>
      <span style={{ ...micro(dark ? C.nGood : C.good, 20), fontWeight: 600 }}>{n}</span>
      <span style={{ width: 54, height: 1.5, background: dark ? C.nInk : C.ink, opacity: 0.4 }} />
      <span style={{ ...micro(dark ? C.nInk : C.ink, 20), fontWeight: 600 }}>{label}</span>
    </div>
  );
}

/** The SIMULATION stamp, as on the dashboard and every program's banner. */
export function SimTag({ dark = false, size = 18, style }: { dark?: boolean; size?: number; style?: React.CSSProperties }) {
  const c = dark ? C.nBad : C.bad;
  return <span style={{ ...micro(c, size), fontWeight: 600, border: `1.5px solid ${c}`, padding: `${size * 0.25}px ${size * 0.6}px`, borderRadius: 4, ...style }}>Simulation</span>;
}
