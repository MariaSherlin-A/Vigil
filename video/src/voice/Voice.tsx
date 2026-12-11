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
  const toTitle = at(0, "built");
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

// ── 2. Picture a robot arm: two jobs, one computer (footage is illustrative) ─────────────────────────────
function Picture() {
  const f = useCurrentFrame();
  const a = sceneFrom(1);
  const cam = rise(f, at(1, "camera") - 6), saf = rise(f, at(1, "safety") - 6), one = rise(f, at(1, "computer") - 14, 26);
  const chip = (label: string, sub: string, o: number, color: string) => <div style={{ opacity: o, transform: `translateY(${(1 - o) * 24}px)`, background: "rgba(248,247,244,0.94)", borderRadius: 22, padding: "22px 28px", minWidth: 430, boxShadow: "0 20px 50px #0004" }}>
    <div style={{ ...micro(color, 15) }}>{label}</div>
    <div style={{ ...head(40, P.ink), marginTop: 10, lineHeight: 1.05 }}>{sub}</div></div>;
  return <>
    <OffthreadVideo src={staticFile("voice/factory-arm.mp4")} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${1.02 + (f - a) / 12000})` }} />
    <AbsoluteFill style={{ background: "linear-gradient(90deg,#000a 0%,#0004 45%,#0000 70%)" }} />
    <div style={{ position: "absolute", top: 44, right: 56, ...micro("#ffffffb3", 16), border: "1px solid #ffffff40", padding: "8px 12px", borderRadius: 8 }}>Illustrative footage</div>
    <div style={{ position: "absolute", left: 100, top: 150, ...head(96, "#fff"), opacity: rise(f, a + 2) }}>Picture a<br />robot arm.</div>
    <div style={{ position: "absolute", left: 100, top: 470, display: "flex", flexDirection: "column", gap: 18 }}>
      {chip("The AI camera", "finds the parts", cam, P.accent)}
      {chip("The safety code", "stops the arm on time", saf, P.good)}
    </div>
    <div style={{ position: "absolute", left: 100, top: 470 + 2 * 128 + 50, opacity: one, ...micro("#fff", 20), display: "flex", alignItems: "center", gap: 14 }}>
      <span style={{ width: 430 * one, height: 2, background: "#fff" }} />one computer runs both</div>
  </>;
}

/** A drawn arm that swings to a stop line. late: it overshoots in red on the missed steps. */
function SwingArm({ from, dur = 1, late, misses, total, label }: { from: number; dur?: number; late: boolean; misses: number; total: number; label: string }) {
  const f = useCurrentFrame();
  const CYC = 72;                                     // one swing every 1.2 s
  const i = Math.floor(Math.max(0, f - from) / CYC), p = (Math.max(0, f - from) % CYC) / CYC;
  const isLate = late && Math.floor((i + 1) * (misses / total)) > Math.floor(i * (misses / total));
  const STOP = -8, START = -62, OVER = 22;            // degrees: where it must stop, where it starts, how far a late step overshoots
  const target = isLate ? STOP + OVER : STOP;
  const go = Easing.inOut(Easing.cubic);
  const ang = p < 0.45 ? START + (target - START) * go(p / 0.45) : p < 0.75 ? target : target + (START - target) * go((p - 0.75) / 0.25);
  const col = isLate && p > 0.3 && p < 0.85 ? P.bad : P.ink;
  const S = { x: 300, y: 520 }, L1 = 300, L2 = 260;
  const r = (d: number) => (d * Math.PI) / 180;
  const e = { x: S.x + L1 * Math.cos(r(ang - 60)), y: S.y + L1 * Math.sin(r(ang - 60)) };
  const g = { x: e.x + L2 * Math.cos(r(ang + 20)), y: e.y + L2 * Math.sin(r(ang + 20)) };
  const sE = { x: S.x + L1 * Math.cos(r(STOP - 60)), y: S.y + L1 * Math.sin(r(STOP - 60)) };
  const sG = { x: sE.x + L2 * Math.cos(r(STOP + 20)), y: sE.y + L2 * Math.sin(r(STOP + 20)) };
  const lineX = sG.x + 20;
  const shown = late ? Math.round(misses * interpolate(f, [from, from + dur], [0, 1], clamp)) : 0;
  const flag = isLate && p > 0.35 && p < 0.85;
  const okFlash = !late && p > 0.42 && p < 0.75;
  const link = (a1: { x: number; y: number }, b1: { x: number; y: number }, w: number) => <>
    <line x1={a1.x} y1={a1.y} x2={b1.x} y2={b1.y} stroke={P.ink} strokeWidth={w + 8} strokeLinecap="round" />
    <line x1={a1.x} y1={a1.y} x2={b1.x} y2={b1.y} stroke="#fff" strokeWidth={w} strokeLinecap="round" /></>;
  const ga = r(ang + 20);
  return <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
    <svg width={860} height={660}>
      <line x1={lineX} y1={sG.y - 210} x2={lineX} y2={sG.y + 210} stroke={late ? P.bad : P.good} strokeWidth={4} strokeDasharray="12 10" />
      <text x={lineX} y={sG.y - 226} textAnchor="middle" style={{ fontFamily: MONO, fontSize: 19, letterSpacing: "0.12em", fill: late ? P.bad : P.good }}>STOP HERE, ON TIME</text>
      <rect x={S.x - 130} y={S.y + 78} width={260} height={30} rx={12} fill={P.ink} />
      <rect x={S.x - 70} y={S.y + 10} width={140} height={72} rx={16} fill="#fff" stroke={P.ink} strokeWidth={5} />
      {link(S, e, 58)}
      {link(e, g, 44)}
      <circle cx={S.x} cy={S.y} r={32} fill={P.ink} stroke={P.accent} strokeWidth={7} />
      <circle cx={e.x} cy={e.y} r={26} fill={P.ink} stroke={col === P.bad ? P.bad : P.accent} strokeWidth={7} />
      {[-1, 1].map((sd) => <line key={sd} x1={g.x} y1={g.y} x2={g.x + 34 * Math.cos(ga + sd * 0.5)} y2={g.y + 34 * Math.sin(ga + sd * 0.5)} stroke={col} strokeWidth={10} strokeLinecap="round" />)}
      <circle cx={g.x} cy={g.y} r={14} fill={col} />
      {flag ? <text x={g.x + 40} y={g.y - 34} style={{ fontFamily: SANS, fontWeight: 600, fontSize: 34, fill: P.bad }}>LATE</text> : null}
      {okFlash ? <text x={lineX + 18} y={sG.y + 60} style={{ fontFamily: SANS, fontWeight: 600, fontSize: 30, fill: P.good }}>ON TIME</text> : null}
    </svg>
    <div>
      <div style={micro(P.muted, 16)}>{label}</div>
      <div style={{ ...head(170, late ? P.bad : P.good), marginTop: 12 }}>{late ? shown : 0}</div>
      <div style={{ fontFamily: SANS, fontSize: 30, color: P.ink, marginTop: 12 }}>missed deadlines{late ? <span style={{ color: P.muted }}> of {total} steps</span> : null}</div>
    </div>
  </div>;
}

// ── 3. The AI misbehaves: the safety code runs late (real count from run 1) ──────────────────────────────
function Late() {
  const f = useCurrentFrame();
  const a = sceneFrom(2), b = sceneTo(2);
  const total = data.invCycles, misses = data.invMisses;
  const fact = rise(f, at(2, "factory") - 8);
  return <AbsoluteFill style={{ padding: "90px 100px" }}>
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <div style={micro(P.accent)}>The AI misbehaves</div>
      <div style={{ ...micro(P.muted, 15), border: `1px solid ${P.line}`, padding: "7px 12px", borderRadius: 8 }}>Simulated arm · simulated AI</div></div>
    <div style={{ marginTop: 30 }}>
      <SwingArm from={a + 20} dur={b - a - 50} late misses={misses} total={total} label="Run 1 · real capture · QNX 8.0 in QEMU" />
    </div>
    <div style={{ position: "absolute", right: 100, bottom: 120, maxWidth: 640, opacity: fact, transform: `translateY(${(1 - fact) * 20}px)`, background: P.surface, borderRadius: 24, padding: "24px 30px", fontFamily: SANS, fontSize: 30, lineHeight: 1.25, color: P.ink }}>
      In a factory, late means <b style={{ color: P.bad, fontWeight: 600 }}>an arm that stops too late.</b></div>
  </AbsoluteFill>;
}

/** The real run-1 lateness chart, drawn from the capture (small). */
function RunChart({ from, to, w = 880, h = 300 }: { from: number; to: number; w?: number; h?: number }) {
  const f = useCurrentFrame();
  const S = data.series as [string, number, number][];
  const x0 = 64, tMax = S[S.length - 1][1];
  const y = (us: number) => { const v = Math.log10(Math.max(300, Math.min(us, 600000))); return 16 + (1 - (v - 2.477) / (5.778 - 2.477)) * (h - 50); };
  const x = (t: number) => x0 + (t / tMax) * (w - x0 - 16);
  const draw = interpolate(f, [from, to], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const col: Record<string, string> = { baseline: "#9a968d", inverted: P.bad, fixed: P.good };
  const path = (ph: string) => S.filter((s) => s[0] === ph && s[1] <= tMax * draw).map((s, i) => `${i ? "L" : "M"}${x(s[1]).toFixed(1)},${y(s[2]).toFixed(1)}`).join("");
  return <svg width={w} height={h}>
    {[1000, 10000, 100000].map((v) => <g key={v}><line x1={x0} x2={w - 16} y1={y(v)} y2={y(v)} stroke={v === 100000 ? P.bad : P.line} strokeDasharray={v === 100000 ? "7 7" : undefined} strokeWidth={v === 100000 ? 2 : 1} />
      <text x={x0 - 10} y={y(v) + 5} textAnchor="end" style={{ fontFamily: MONO, fontSize: 13, fill: P.muted }}>{v === 100000 ? "deadline" : `${v / 1000} ms`}</text></g>)}
    {(["baseline", "inverted", "fixed"] as const).map((ph) => <path key={ph} d={path(ph)} fill="none" stroke={col[ph]} strokeWidth={2} strokeLinejoin="round" />)}
    {[["AI idle", 0.02], ["AI misbehaving", 0.34], ["safety first", 0.62]].map(([l, p]) => <text key={l as string} x={x0 + (p as number) * (w - x0)} y={h - 8} style={{ fontFamily: MONO, fontSize: 13, fill: P.muted, opacity: draw > (p as number) ? 1 : 0 }}>{l}</text>)}
  </svg>;
}

// ── 4. One QNX setting: safety first. Never missed again (real: 0 in 4 of 4 runs) ────────────────────────
function Fixed() {
  const f = useCurrentFrame();
  const a = sceneFrom(3), b = sceneTo(3);
  const runs = rise(f, at(3, "four") - 8);
  return <AbsoluteFill style={{ padding: "90px 100px" }}>
    <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
      <span style={{ ...micro("#fff", 16), background: P.good, padding: "8px 14px", borderRadius: 8 }}>One QNX setting</span>
      <span style={{ ...head(40, P.ink) }}>Safety first.</span></div>
    <div style={{ marginTop: 10, transform: "scale(0.92)", transformOrigin: "left top" }}>
      <SwingArm from={a + 10} late={false} misses={0} total={1} label="After the fix · every run" />
    </div>
    <div style={{ position: "absolute", right: 100, bottom: 110, background: P.surface, borderRadius: 26, padding: "22px 24px 14px", opacity: rise(f, a + 30) }}>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 8px 6px" }}>
        <span style={micro(P.muted, 13)}>Real capture · run 1 · every arm step</span>
        <span style={{ ...micro(P.good, 13), opacity: runs }}>0 missed · {data.fixedRuns.filter((m) => m === 0).length} of {data.fixedRuns.length} runs</span></div>
      <RunChart from={a + 30} to={b - 20} w={820} h={260} />
    </div>
  </AbsoluteFill>;
}

// ── 5. The AI tries to stop the safety code: QNX refuses, with the policy it recorded ────────────────────
function Refused() {
  const f = useCurrentFrame();
  const a = sceneFrom(4);
  const lines = data.policyHead as string[];
  const scroll = ((f - a) * 0.9) % (lines.length * 30);
  const ask = rise(f, a + 6), no = rise(f, at(4, "refused") - 6), pol = rise(f, at(4, "policy") - 8);
  return <AbsoluteFill style={{ flexDirection: "row" }}>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 60px 0 110px", gap: 26 }}>
      <div style={{ opacity: ask, transform: `translateY(${(1 - ask) * 20}px)`, alignSelf: "flex-start", background: "#ffffff12", border: "1px solid #ffffff24", borderRadius: 22, padding: "20px 26px" }}>
        <div style={micro("#ffffff8c", 14)}>The AI (simulated) asks QNX</div>
        <div style={{ ...head(48, "#fff"), marginTop: 10 }}>Stop the safety code.</div></div>
      <div style={{ opacity: no, transform: `scale(${0.9 + no * 0.1})`, transformOrigin: "left center", alignSelf: "flex-start", background: P.good, borderRadius: 22, padding: "20px 30px" }}>
        <div style={{ ...head(64, "#fff") }}>Refused by QNX.</div></div>
      <div style={{ opacity: pol, transform: `translateY(${(1 - pol) * 20}px)`, marginTop: 30 }}>
        <div style={{ ...head(110, "#fff") }}>{data.policyLines} lines</div>
        <div style={{ fontFamily: SANS, fontSize: 32, color: "#ffffffb3", marginTop: 14, lineHeight: 1.3 }}>of security policy, written by QNX itself<br />(secpolgenerate) while it watched the system run.</div>
        <div style={{ ...micro("#ffffff73", 14), marginTop: 18 }}>{data.blocked}/3 takeover attempts blocked · lock-secure.jsonl</div></div>
    </div>
    <div style={{ flex: "0 0 620px", position: "relative", overflow: "hidden", opacity: 0.25 + pol * 0.75 }}>
      <div style={{ transform: `translateY(${-scroll + 120}px)`, fontFamily: MONO, fontSize: 18, lineHeight: "30px", color: "#ffffff70", whiteSpace: "pre", paddingLeft: 20 }}>
        {[...lines, ...lines].map((l, i) => <div key={i} style={{ color: /^type |^allow |^derive/.test(l) ? "#ffffffc0" : undefined }}>{l || " "}</div>)}</div>
      <AbsoluteFill style={{ background: "linear-gradient(180deg,#121212 0%,#12121200 22%,#12121200 78%,#121212 100%)" }} />
    </div>
  </AbsoluteFill>;
}

// ── 6. Next (a plan, labelled so): a real neural network, and safety stays in charge ─────────────────────
function Next() {
  const f = useCurrentFrame();
  const a = sceneFrom(5);
  const layers = [10, 8, 6, 4, 2];
  const nn = at(5, "real");
  const cases = [["slow", "slow"], ["crashes", "crashes"], ["wrong", "is wrong"]] as const;
  return <AbsoluteFill style={{ padding: "100px 100px", flexDirection: "row", gap: 40 }}>
    <div style={{ flex: "0 0 700px", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 18, alignItems: "center", opacity: rise(f, a) }}>
        <span style={{ ...micro("#fff", 16), background: P.accent, padding: "8px 14px", borderRadius: 8 }}>Next</span>
        <span style={micro(P.muted, 16)}>In progress, not finished</span></div>
      <h2 style={{ ...head(96, P.ink), marginTop: 40, opacity: rise(f, nn - 8) }}>A real neural<br />network.</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 50 }}>
        {layers.map((n, i) => <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {Array.from({ length: n }).map((_, j) => <span key={j} style={{ width: 16, height: 16, borderRadius: "50%", background: i === layers.length - 1 ? P.accent : P.ink, opacity: interpolate(f, [nn + i * 6, nn + i * 6 + 14], [0.1, i === layers.length - 1 ? 1 : 0.8], clamp) }} />)}</div>)}
      </div>
    </div>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 18 }}>
      <div style={{ ...micro(P.muted, 16), marginBottom: 8, opacity: rise(f, at(5, "show") - 8) }}>Vigil will show, with evidence</div>
      {cases.map(([w, label]) => { const o = rise(f, at(5, w) - 6, 18);
        return <div key={w} style={{ opacity: o, transform: `translateX(${(1 - o) * 30}px)`, display: "flex", justifyContent: "space-between", alignItems: "center", background: P.surface, borderRadius: 22, padding: "24px 30px" }}>
          <span style={{ fontFamily: SANS, fontSize: 34, color: P.ink }}>When the AI <b style={{ fontWeight: 600 }}>{label}</b></span>
          <span style={{ ...micro(P.good, 16) }}>safety stays in charge</span></div>; })}
    </div>
  </AbsoluteFill>;
}

// ── 7. Close: a small, simulated test, built alone on a laptop (the real boot) ───────────────────────────
function Close() {
  const f = useCurrentFrame();
  const a = sceneFrom(6);
  const last = data.boot[data.boot.length - 1][0] as number;
  const now = Math.max(0, (f - a) / FPS - 0.2) * Math.max(1, last / 2.6);
  const shown = (data.boot as [number, string][]).filter(([t]) => t <= now);
  const ours = /arm_ctl|vision_ai|guardian|agent:|joint_sensor/;
  const ty = rise(f, at(6, "thank") - 6), logo = rise(f, at(6, "qnx") - 10);
  return <AbsoluteFill style={{ flexDirection: "row", padding: "100px 100px", gap: 70, alignItems: "center" }}>
    <div style={{ flex: "0 0 760px", height: 640, background: "#1b1b1a", borderRadius: 30, padding: "28px 32px", display: "flex", flexDirection: "column", border: "1px solid #ffffff14", opacity: rise(f, a) }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 18 }}>
        <span style={micro("#ffffff8c", 14)}>Real boot · QNX 8.0 in QEMU · one laptop</span><span style={micro(P.goodLight, 14)}>● console</span></div>
      <div style={{ fontFamily: MONO, fontSize: 16, lineHeight: 1.6, color: "#ffffff66", flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        {shown.slice(-21).map(([, l], i) => <div key={i} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: ours.test(l) ? "#fff" : /Startup complete/.test(l) ? P.goodLight : undefined }}>{l}</div>)}</div>
    </div>
    <div style={{ flex: 1 }}>
      <div style={{ ...micro("#ffffff8c", 18), opacity: rise(f, a + 6) }}>A small, simulated test</div>
      <div style={{ ...head(84, "#fff"), marginTop: 22, opacity: rise(f, a + 14) }}>Built alone,<br />on a laptop.</div>
      <div style={{ marginTop: 60, opacity: logo, transform: "scale(1.6)", transformOrigin: "left center" }}><Logo color="#fff" /></div>
      <div style={{ ...micro("#ffffffa6", 20), marginTop: 30, opacity: logo }}>Maria · built on <b style={{ color: "#fff" }}>QNX 8.0</b></div>
      <div style={{ ...head(72, "#fff"), marginTop: 46, opacity: ty, transform: `translateY(${(1 - ty) * 20}px)` }}>Thank you.</div>
    </div>
    <div style={{ position: "absolute", top: 40, left: 0, right: 0, textAlign: "center", ...micro("#ffffff59", 13) }}>Simulated arm and AI · robot footage is illustrative (Pexels)</div>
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
    <Scene k={1} bg={P.dark}><Picture /></Scene>
    <Scene k={2} bg={P.paper}><Late /></Scene>
    <Scene k={3} bg={P.paper}><Fixed /></Scene>
    <Scene k={4} bg={P.dark}><Refused /></Scene>
    <Scene k={5} bg={P.paper}><Next /></Scene>
    <Scene k={6} bg={P.dark}><Close /></Scene>
    {clean ? null : <Subs />}
  </AbsoluteFill>;
};
