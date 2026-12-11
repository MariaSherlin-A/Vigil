/**
 * "Building on QNX 8.0": a 30–60 s video for the QNX team, in Maria's own voice (not the demo film).
 * Every number and every line of console text comes from data.json, extracted from the real captures.
 * Timing comes from timing.json (scripts/voice-qnx.py): estimated before the voice exists, then Maria's takes.
 */
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill, Audio, Easing, OffthreadVideo, continueRender, delayRender, interpolate, staticFile,
  useCurrentFrame,
} from "remotion";
import data from "./data.json";
import timing from "./timing.json";

export const FPS = 60;
export const VOICE_FRAMES = Math.ceil(timing.seconds * FPS);

const P = {
  paper: "#EEECE7", surface: "#F8F7F4", tile: "#E4E1DA", ink: "#1F1F1D", muted: "#6F6D67", line: "#D8D4CB",
  accent: "#FF5B1F", good: "#2F7A55", goodLight: "#7FE0B0", bad: "#D94A26", dark: "#121212",
};
const SANS = "'Inter Tight', 'Segoe UI', sans-serif";
const MONO = "'JetBrains Mono', Consolas, monospace";
const ease = Easing.bezier(0.22, 1, 0.36, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const rise = (f: number, at: number, dur = 22) => interpolate(f, [at, at + dur], [0, 1], { ...clamp, easing: ease });

type Line = { text: string; start: number; end: number; words: [string, number, number][] };
const LINES = timing.lines as Line[];
const sec = (s: number) => Math.round(s * FPS);
/** Frame at which a word of line k is spoken (first match of the word's start). */
const at = (k: number, word: string) => {
  const w = LINES[k].words.find((x) => x[0].toLowerCase().replace(/[^a-z0-9/]/g, "").startsWith(word));
  return sec(w ? w[1] : LINES[k].start);
};
/** Scene k runs from just before line k to just before line k+1 (the last runs to the end). */
const sceneFrom = (k: number) => (k === 0 ? 0 : sec(LINES[k].start - 0.25));
const sceneTo = (k: number) => (k === LINES.length - 1 ? VOICE_FRAMES : sec(LINES[k + 1].start - 0.25));

function useFonts() {
  const [h] = useState(() => delayRender("fonts"));
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=block";
    link.onload = () => Promise.all(["500 40px 'Inter Tight'", "600 40px 'Inter Tight'", "400 20px 'JetBrains Mono'", "500 20px 'JetBrains Mono'"]
      .map((f) => document.fonts.load(f))).then(() => continueRender(h));
    link.onerror = () => continueRender(h);
    document.head.appendChild(link);
  }, [h]);
}

/** Fades a scene in and out over 12 frames at its edges. */
function Scene({ k, children, bg }: { k: number; children: React.ReactNode; bg: string }) {
  const f = useCurrentFrame();
  const a = sceneFrom(k), b = sceneTo(k);
  if (f < a - 12 || f > b + 12) return null;
  const o = interpolate(f, [a - 12, a, b, b + 12], [k === 0 ? 1 : 0, 1, 1, k === LINES.length - 1 ? 1 : 0], clamp);
  return <AbsoluteFill style={{ background: bg, opacity: o }}>{children}</AbsoluteFill>;
}

const micro = (color: string, size = 18): React.CSSProperties => ({ fontFamily: MONO, fontSize: size, letterSpacing: "0.14em", textTransform: "uppercase", color });
const head = (size: number, color: string): React.CSSProperties => ({ fontFamily: SANS, fontWeight: 500, fontSize: size, lineHeight: 0.98, letterSpacing: "-0.05em", color, margin: 0 });

function Logo({ color, size = 34 }: { color: string; size?: number }) {
  return <div style={{ display: "flex", alignItems: "center", gap: size * 0.3, fontFamily: SANS, fontWeight: 600, fontSize: size, letterSpacing: "-0.04em", color }}>
    <span style={{ width: size * 0.62, height: size * 0.62, borderRadius: "50%", border: `${size * 0.16}px solid ${color}`, position: "relative", boxSizing: "border-box" }}>
      <span style={{ position: "absolute", inset: size * 0.08, borderRadius: "50%", background: P.accent }} /></span>vigil</div>;
}

// ── 1. Hook: real robot footage (illustrative), the question, then the title ───────────────────────────────
function Hook() {
  const f = useCurrentFrame();
  const q = LINES[0].words.slice(0, LINES[0].words.findIndex((w) => w[0].endsWith("?")) + 1);
  const toTitle = at(0, "so");
  const t = rise(f, toTitle - 6, 26);
  return <>
    <AbsoluteFill style={{ opacity: 1 - t }}>
      <OffthreadVideo src={staticFile("voice/hero-cobot.mp4")} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${1.04 + f / 9000})` }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg,#0007 0%,#0000 35%,#000c 100%)" }} />
      <div style={{ position: "absolute", top: 44, right: 56, ...micro("#ffffffb3", 16), border: "1px solid #ffffff40", padding: "8px 12px", borderRadius: 8 }}>Illustrative footage</div>
      <div style={{ position: "absolute", left: 110, right: 110, bottom: 190 }}>
        <h1 style={{ ...head(112, "#fff") }}>{q.map((w, i) => {
          const o = interpolate(f, [sec(w[1]) - 8, sec(w[1]) + 6], [0.18, 1], clamp);
          return <span key={i} style={{ opacity: o }}>{w[0]} </span>;
        })}</h1>
      </div>
    </AbsoluteFill>
    <AbsoluteFill style={{ opacity: t, background: P.paper, justifyContent: "center", alignItems: "center" }}>
      <div style={{ transform: `translateY(${(1 - t) * 30}px)`, textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center", transform: "scale(4.2)", marginBottom: 120 }}><Logo color={P.ink} /></div>
        <div style={{ ...micro(P.muted, 24) }}>Built on <b style={{ color: P.ink }}>QNX 8.0</b></div>
      </div>
    </AbsoluteFill>
  </>;
}

// ── 2. Solo, no board: the real boot of the Vigil image in QEMU ──────────────────────────────────────────
function Boot() {
  const f = useCurrentFrame();
  const a = sceneFrom(1), dur = (sceneTo(1) - a) / FPS;
  const last = data.boot[data.boot.length - 1][0] as number;
  const speed = Math.max(1, (last + 0.6) / Math.max(1, dur - 0.8));   // real pace, or faster if the line is short
  const now = Math.max(0, (f - a) / FPS - 0.3) * speed;
  const shown = (data.boot as [number, string][]).filter(([t]) => t <= now);
  const ours = /arm_ctl|vision_ai|guardian|agent:|joint_sensor/;
  return <AbsoluteFill style={{ padding: "110px 100px", flexDirection: "row", gap: 70, alignItems: "center" }}>
    <div style={{ flex: "0 0 640px" }}>
      <div style={{ ...micro(P.accent), marginBottom: 26 }}>Maria · solo build</div>
      <h2 style={{ ...head(124, P.ink), opacity: rise(f, a + 4) }}>Solo.<br />No board.</h2>
      <p style={{ fontFamily: SANS, fontSize: 32, color: P.muted, marginTop: 34, lineHeight: 1.3, opacity: rise(f, a + 20) }}>QNX 8.0 runs in QEMU, on one Windows laptop.</p>
    </div>
    <div style={{ flex: 1, height: 760, background: P.dark, borderRadius: 34, padding: "34px 38px", boxShadow: "0 40px 80px #0002", overflow: "hidden", display: "flex", flexDirection: "column", opacity: rise(f, a + 8), transform: `translateY(${(1 - rise(f, a + 8)) * 40}px)` }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 22 }}>
        <span style={micro("#ffffff99", 15)}>Real boot · Vigil image · QEMU</span><span style={micro(P.goodLight, 15)}>● console</span></div>
      <div style={{ fontFamily: MONO, fontSize: 19, lineHeight: 1.62, color: "#ffffff73", flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        {shown.slice(-22).map(([, l], i) => <div key={i} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: ours.test(l) ? "#fff" : /Startup complete/.test(l) ? P.goodLight : undefined }}>{l}</div>)}
      </div>
    </div>
  </AbsoluteFill>;
}

// ── 3. The attacks: three beats, as spoken ───────────────────────────────────────────────────────────────
function Attacks() {
  const f = useCurrentFrame();
  const a = sceneFrom(2);
  const cards = [["01", "Hogs the processor", "hogs"], ["02", "Crashes the sensor", "crashes"], ["03", "Tries to take over", "tries"]] as const;
  return <AbsoluteFill style={{ padding: "120px 100px" }}>
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <div style={micro("#ffffff8c")}>Inside Vigil</div>
      <div style={{ ...micro("#ffffff8c", 15), border: "1px solid #ffffff30", padding: "7px 12px", borderRadius: 8 }}>Simulated arm · simulated AI load</div></div>
    <h2 style={{ ...head(104, "#fff"), marginTop: 40, opacity: rise(f, a + 2) }}>The AI attacks the arm&apos;s<br />safety loop.</h2>
    <div style={{ display: "flex", gap: 24, marginTop: 90 }}>
      {cards.map(([n, label, w]) => { const o = rise(f, at(2, w) - 6, 20);
        return <div key={n} style={{ flex: 1, height: 330, borderRadius: 32, padding: 36, background: "radial-gradient(120% 90% at 90% 0%,#2b2b29 0%,#181817 60%)", border: "1px solid #ffffff14", display: "flex", flexDirection: "column", justifyContent: "space-between", opacity: o, transform: `translateY(${(1 - o) * 50}px)` }}>
          <span style={{ fontFamily: MONO, fontSize: 22, color: P.accent }}>{n}</span>
          <span style={{ ...head(56, "#fff") }}>{label}</span></div>; })}
    </div>
  </AbsoluteFill>;
}

// ── 4. QNX held: run 1 drawn from the capture, then the two results ──────────────────────────────────────
function Held() {
  const f = useCurrentFrame();
  const a = sceneFrom(3), b = sceneTo(3);
  const S = data.series as [string, number, number][];
  const W = 1040, H = 560, x0 = 70, y0 = 30;
  const tMax = S[S.length - 1][1];
  const y = (us: number) => { const v = Math.log10(Math.max(300, Math.min(us, 600000))); return y0 + (1 - (v - 2.477) / (5.778 - 2.477)) * (H - 70); };
  const x = (t: number) => x0 + (t / tMax) * (W - x0 - 20);
  const draw = interpolate(f, [a + 6, a + (b - a) * 0.55], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const col: Record<string, string> = { baseline: "#9a968d", inverted: P.bad, fixed: P.good };
  const path = (ph: string) => S.filter((s) => s[0] === ph && s[1] <= tMax * draw).map((s, i) => `${i ? "L" : "M"}${x(s[1]).toFixed(1)},${y(s[2]).toFixed(1)}`).join("");
  const zero = rise(f, at(3, "zero") - 10), blk = rise(f, at(3, "blocked") - 10);
  return <AbsoluteFill style={{ padding: "100px 100px", flexDirection: "row", gap: 60 }}>
    <div style={{ flex: "0 0 auto", width: W + 40, background: P.surface, borderRadius: 34, padding: "34px 20px 20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 30px" }}>
        <span style={micro(P.muted, 15)}>Lateness of every arm step · run 1 · log scale</span>
        <span style={micro(P.muted, 15)}>QNX 8.0 · QEMU</span></div>
      <svg width={W} height={H} style={{ marginTop: 18 }}>
        {[1000, 10000, 100000].map((v) => <g key={v}><line x1={x0} x2={W - 20} y1={y(v)} y2={y(v)} stroke={v === 100000 ? P.bad : P.line} strokeDasharray={v === 100000 ? "7 7" : undefined} strokeWidth={v === 100000 ? 2 : 1} />
          <text x={x0 - 12} y={y(v) + 6} textAnchor="end" style={{ fontFamily: MONO, fontSize: 15, fill: P.muted }}>{v === 100000 ? "100 ms" : `${v / 1000} ms`}</text></g>)}
        <text x={W - 24} y={y(100000) - 12} textAnchor="end" style={{ fontFamily: MONO, fontSize: 15, fill: P.bad }}>deadline</text>
        {(["baseline", "inverted", "fixed"] as const).map((ph) => <path key={ph} d={path(ph)} fill="none" stroke={col[ph]} strokeWidth={2.4} strokeLinejoin="round" />)}
        {[["AI idle", 0.02], ["AI above the arm", 0.36], ["arm raised above AI", 0.63]].map(([l, p]) => <text key={l as string} x={x0 + (p as number) * (W - x0)} y={H - 14} style={{ fontFamily: MONO, fontSize: 15, fill: P.muted, opacity: draw > (p as number) ? 1 : 0 }}>{l}</text>)}
      </svg>
    </div>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 56 }}>
      <div style={{ ...micro(P.accent), opacity: rise(f, a + 2) }}>QNX held</div>
      <div style={{ opacity: zero, transform: `translateY(${(1 - zero) * 30}px)` }}>
        <div style={{ ...head(190, P.good) }}>0</div>
        <div style={{ fontFamily: SANS, fontSize: 30, color: P.ink, marginTop: 14, lineHeight: 1.25 }}>missed steps after one priority change, in {data.fixedRuns.filter((m) => m === 0).length} of {data.fixedRuns.length} runs</div>
        <div style={{ fontFamily: SANS, fontSize: 22, color: P.muted, marginTop: 8 }}>{data.invMisses} of {data.invCycles} missed before it</div></div>
      <div style={{ opacity: blk, transform: `translateY(${(1 - blk) * 30}px)` }}>
        <div style={{ ...head(150, P.good) }}>{data.blocked}/3</div>
        <div style={{ fontFamily: SANS, fontSize: 30, color: P.ink, marginTop: 12 }}>takeover attempts blocked</div></div>
    </div>
    <div style={{ position: "absolute", left: 100, bottom: 108, ...micro(P.muted, 14) }}>Source: docs/evidence/timing-run0…3.jsonl, lock-secure.jsonl · captured {data.captured} · simulated arm</div>
  </AbsoluteFill>;
}

// ── 5. The policy QNX wrote: the real recorded file ──────────────────────────────────────────────────────
function Policy() {
  const f = useCurrentFrame();
  const a = sceneFrom(4);
  const lines = data.policyHead as string[];
  const scroll = ((f - a) * 0.9) % (lines.length * 30);
  const big = rise(f, at(4, "didnt") - 8);
  return <AbsoluteFill style={{ flexDirection: "row" }}>
    <div style={{ flex: "0 0 960px", position: "relative", overflow: "hidden", padding: "0 60px 0 100px" }}>
      <div style={{ transform: `translateY(${-scroll + 120}px)`, fontFamily: MONO, fontSize: 19, lineHeight: "30px", color: "#ffffff80", whiteSpace: "pre" }}>
        {[...lines, ...lines].map((l, i) => <div key={i} style={{ color: /^type |^allow |^derive/.test(l) ? "#ffffffcc" : undefined }}>{l || " "}</div>)}</div>
      <AbsoluteFill style={{ background: "linear-gradient(180deg,#121212 0%,#12121200 22%,#12121200 78%,#121212 100%)" }} />
    </div>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", paddingRight: 110 }}>
      <div style={{ ...micro(P.accent), marginBottom: 30, opacity: rise(f, a + 2) }}>secpolgenerate</div>
      <div style={{ ...micro("#ffffff73", 14), marginBottom: 40, opacity: rise(f, a + 8) }}>image/policy/vigil-recorded.secpol</div>
      <div style={{ opacity: big, transform: `translateY(${(1 - big) * 30}px)` }}>
        <div style={{ ...head(170, "#fff") }}>{data.policyLines}</div>
        <div style={{ ...head(64, "#fff"), marginTop: 10 }}>lines of security policy.</div>
        <div style={{ fontFamily: SANS, fontSize: 34, color: "#ffffffa6", marginTop: 34, lineHeight: 1.3 }}>Recorded by QNX while the system ran. Not written by hand.</div></div>
    </div>
  </AbsoluteFill>;
}

// ── 6. Next: what is being built now (worded as a plan) ──────────────────────────────────────────────────
function Next() {
  const f = useCurrentFrame();
  const a = sceneFrom(5);
  const c1 = rise(f, at(5, "real") - 6), c2 = rise(f, at(5, "vigil") - 6);
  const layers = [10, 8, 6, 4, 2];
  return <AbsoluteFill style={{ padding: "110px 100px" }}>
    <div style={{ display: "flex", gap: 18, alignItems: "center", opacity: rise(f, a) }}>
      <span style={{ ...micro("#fff", 16), background: P.accent, padding: "8px 14px", borderRadius: 8 }}>Next</span>
      <span style={micro(P.muted, 16)}>In progress, not finished</span></div>
    <div style={{ display: "flex", gap: 24, marginTop: 60, height: 640 }}>
      <div style={{ flex: 1, background: P.surface, borderRadius: 34, padding: 48, display: "flex", flexDirection: "column", justifyContent: "space-between", opacity: c1, transform: `translateY(${(1 - c1) * 40}px)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 26, height: 260 }}>
          {layers.map((n, i) => <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Array.from({ length: n }).map((_, j) => <span key={j} style={{ width: 18, height: 18, borderRadius: "50%", background: i === layers.length - 1 ? P.accent : P.ink, opacity: interpolate(f, [at(5, "real") + i * 6, at(5, "real") + i * 6 + 14], [0.1, i === layers.length - 1 ? 1 : 0.8], clamp) }} />)}</div>)}
        </div>
        <div><div style={micro(P.muted, 15)}>Inside the arm</div>
          <h3 style={{ ...head(66, P.ink), marginTop: 16 }}>A real neural<br />network.</h3></div>
      </div>
      <div style={{ flex: 1, background: P.dark, borderRadius: 34, padding: 48, display: "flex", flexDirection: "column", justifyContent: "space-between", opacity: c2, transform: `translateY(${(1 - c2) * 40}px)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, height: 260 }}>
          {["contract", "attacks", "evidence"].map((w, i) => <React.Fragment key={w}>
            {i ? <span style={{ fontFamily: MONO, fontSize: 28, color: "#ffffff66" }}>→</span> : null}
            <span style={{ fontFamily: MONO, fontSize: 24, color: i === 2 ? P.goodLight : "#fff", border: "1px solid #ffffff30", borderRadius: 14, padding: "16px 20px", opacity: interpolate(f, [at(5, "vigil") + i * 10, at(5, "vigil") + i * 10 + 14], [0, 1], clamp) }}>{w}</span></React.Fragment>)}
        </div>
        <div><div style={micro("#ffffff8c", 15)}>For every QNX developer</div>
          <h3 style={{ ...head(66, "#fff"), marginTop: 16 }}>Point Vigil at<br />your own system.</h3></div>
      </div>
    </div>
  </AbsoluteFill>;
}

// ── 7. Close ─────────────────────────────────────────────────────────────────────────────────────────────
function Close() {
  const f = useCurrentFrame();
  const a = sceneFrom(6);
  const ty = rise(f, at(6, "thank") - 6);
  return <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
    <div style={{ textAlign: "center" }}>
      <div style={{ display: "flex", justifyContent: "center", transform: `scale(${3.6 + rise(f, a, 60) * 0.3})`, marginBottom: 110, opacity: rise(f, a) }}><Logo color="#fff" /></div>
      <div style={{ ...micro("#ffffffa6", 24), opacity: rise(f, a + 14) }}>Maria · built on <b style={{ color: "#fff" }}>QNX 8.0</b></div>
      <div style={{ ...head(84, "#fff"), marginTop: 70, opacity: ty, transform: `translateY(${(1 - ty) * 20}px)` }}>Thank you.</div>
    </div>
    <div style={{ position: "absolute", top: 44, ...micro("#ffffff59", 13) }}>Simulated arm and AI load · robot footage is illustrative (Pexels)</div>
  </AbsoluteFill>;
}

/** Subtitles: small black text on a light card, words light up as they are spoken. */
function Subs() {
  const f = useCurrentFrame();
  const t = f / FPS;
  const line = LINES.find((l) => t >= l.start - 0.1 && t <= l.end + 0.5);
  if (!line) return null;
  const chunks: [string, number, number][][] = [];
  let cur: [string, number, number][] = [];
  for (const w of line.words) { cur.push(w); if (cur.length >= 9 || (/[.?:,]$/.test(w[0]) && cur.length >= 5)) { chunks.push(cur); cur = []; } }
  if (cur.length) { if (cur.length <= 2 && chunks.length) chunks[chunks.length - 1].push(...cur); else chunks.push(cur); }
  const c = chunks.find((ch, i) => t >= ch[0][1] - 0.08 && (i === chunks.length - 1 || t < chunks[i + 1][0][1] - 0.08));
  if (!c) return null;
  const o = interpolate(t, [c[0][1] - 0.1, c[0][1] + 0.05, c[c.length - 1][2] + 0.4, c[c.length - 1][2] + 0.55], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 36 }}>
    <div style={{ opacity: o, maxWidth: 1300, padding: "8px 20px 10px", borderRadius: 8, background: "rgba(248,247,244,0.93)", fontFamily: SANS, fontWeight: 500, fontSize: 27, lineHeight: 1.3, color: "#111" }}>
      {c.map((w, i) => <span key={i} style={{ opacity: t >= w[1] - 0.03 ? 1 : 0.38 }}>{w[0]} </span>)}</div>
  </AbsoluteFill>;
}

export const Voice: React.FC<{ clean?: boolean }> = ({ clean }) => {
  useFonts();
  return <AbsoluteFill style={{ background: P.paper }}>
    {timing.audio ? <Audio src={staticFile(timing.audio)} /> : null}
    <Scene k={0} bg={P.dark}><Hook /></Scene>
    <Scene k={1} bg={P.paper}><Boot /></Scene>
    <Scene k={2} bg={P.dark}><Attacks /></Scene>
    <Scene k={3} bg={P.paper}><Held /></Scene>
    <Scene k={4} bg={P.dark}><Policy /></Scene>
    <Scene k={5} bg={P.paper}><Next /></Scene>
    <Scene k={6} bg={P.dark}><Close /></Scene>
    {clean ? null : <Subs />}
  </AbsoluteFill>;
};
