/** The drawn scenes of the v3 film: the problem, Vigil, a tool, the close. Numbers come from the stored reports. */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, F, Eyebrow, Rise, Sim, body, clamp, display, easeOut, micro, rise } from "./kit";
import brakeBefore from "../../../docs/evidence/g8/before/report.json";
import brakeAfter from "../../../docs/evidence/g8/after/report.json";
import services from "../../../docs/evidence/g9/report.json";

const sec = (s: number) => Math.round(s * 60);

/* ------------------------------------------------------------------ 1. The problem */
const HAZARDS = [
  { t: "A driver freezes", sub: "alive, silent", icon: "pause" },
  { t: "A driver crashes", sub: "gone", icon: "x" },
  { t: "The AI floods the CPU", sub: "higher priority", icon: "wave" },
  { t: "It reaches for rights", sub: "never given", icon: "key" },
] as const;

function Icon({ k, c }: { k: string; c: string }) {
  const s = { fill: "none", stroke: c, strokeWidth: 3.2, strokeLinecap: "round" as const };
  return <svg width="34" height="34" viewBox="0 0 34 34">
    {k === "pause" && <><line x1="12" y1="8" x2="12" y2="26" {...s} /><line x1="22" y1="8" x2="22" y2="26" {...s} /></>}
    {k === "x" && <><line x1="9" y1="9" x2="25" y2="25" {...s} /><line x1="25" y1="9" x2="9" y2="25" {...s} /></>}
    {k === "wave" && <path d="M4 22 L9 12 L14 22 L19 10 L24 22 L30 8" {...s} />}
    {k === "key" && <><circle cx="11" cy="17" r="6" {...s} /><path d="M17 17 H30 M26 17 V22" {...s} /></>}
  </svg>;
}

export function Problem({ dur }: { dur: number }) {
  const frame = useCurrentFrame();
  const cx = 1180, cy = 540, R = 240;
  const sweep = (frame / 60) * 360 * 0.62;            // a hand going round: one step lights per 100 ms "tick"
  // each risk appears as the voice names it (scene time, after the bot's 2.2 s intro: see Film3)
  const hazardAt = (i: number) => sec([14.8, 16.4, 18.8, 20.7][i]);
  // the loop turns late as soon as the first risk is named (a frozen driver), and stays late to the end
  const late = rise(frame, hazardAt(0) + 24, 30);
  return <AbsoluteFill style={{ background: C.paper }}>
    <div style={{ position: "absolute", left: 120, top: 120, width: 760 }}>
      <Eyebrow text="Robots · cars · medical devices" />
      <div style={{ height: 34 }} />
      <Rise lines={[{ text: "AI now runs" }, { text: "beside the loop" }, { text: "that must never", accent: false }, { text: "be late.", accent: true }]} at={12} size={104} />
    </div>
    {/* the loop: ten steps a second */}
    <svg width="1920" height="1080" style={{ position: "absolute", inset: 0 }}>
      <circle cx={cx} cy={cy} r={R} fill={C.surface} stroke={C.line} strokeWidth="2" />
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const lit = ((sweep / 36) % 10) >= i;
        const isLate = i === 7 && late > 0;
        const p = rise(frame, 18 + i * 3, 20);
        return <g key={i} opacity={p}>
          <circle cx={cx + Math.cos(a) * R} cy={cy + Math.sin(a) * R} r={isLate ? 16 + late * 4 : 13}
            fill={isLate ? C.bad : lit ? C.good : C.tile} stroke={C.paper} strokeWidth="4" />
        </g>;
      })}
      <line x1={cx} y1={cy} x2={cx + Math.cos((sweep - 90) * Math.PI / 180) * (R - 40)} y2={cy + Math.sin((sweep - 90) * Math.PI / 180) * (R - 40)}
        stroke={C.ink} strokeWidth="4" strokeLinecap="round" opacity={rise(frame, 30, 20)} />
      <circle cx={cx} cy={cy} r="9" fill={C.ink} />
    </svg>
    <div style={{ position: "absolute", left: cx - 130, top: cy + 34, width: 260, padding: "10px 0 12px", borderRadius: 16, background: C.surface, textAlign: "center", opacity: rise(frame, 40, 20) }}>
      <div style={{ fontFamily: F.mono, fontWeight: 700, fontSize: 30, color: C.ink }}>arm_ctl</div>
      <div style={{ ...micro(C.muted, 16), marginTop: 6 }}>one step every 100 ms</div>
    </div>
    {late > 0 && <div style={{ position: "absolute", left: cx - 310, top: cy + 100, opacity: late, ...micro(C.bad, 20), fontWeight: 700 }}>late</div>}
    {/* the neural network beside it */}
    <div style={{ position: "absolute", left: cx - 120, top: 110, width: 240, opacity: rise(frame, sec(3.2), 24), transform: `translateY(${(1 - rise(frame, sec(3.2), 24)) * 20}px)` }}>
      <svg width="240" height="92" viewBox="0 0 240 92">
        {[0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => <line key={`${i}${j}`} x1={40} y1={18 + i * 28} x2={120} y2={10 + j * 24} stroke={C.line} strokeWidth="2" />))}
        {[0, 1, 2, 3].map((j) => <line key={`o${j}`} x1={120} y1={10 + j * 24} x2={200} y2={46} stroke={C.line} strokeWidth="2" />)}
        {[0, 1, 2].map((i) => <circle key={`a${i}`} cx={40} cy={18 + i * 28} r="9" fill={C.ink} />)}
        {[0, 1, 2, 3].map((j) => <circle key={`b${j}`} cx={120} cy={10 + j * 24} r="9" fill={C.accent} />)}
        <circle cx={200} cy={46} r="11" fill={C.ink} />
      </svg>
      <div style={{ textAlign: "center", fontFamily: F.mono, fontWeight: 700, fontSize: 24, color: C.ink, marginTop: 4 }}>vision_ai</div>
      <div style={{ textAlign: "center", ...micro(C.muted, 14) }}>a real neural network</div>
    </div>
    {/* what can go wrong around it */}
    <div style={{ position: "absolute", left: 1500, top: 330, display: "flex", flexDirection: "column", gap: 16 }}>
      {HAZARDS.map((h, i) => {
        const p = rise(frame, hazardAt(i), 22);
        return <div key={h.t} style={{ opacity: p, transform: `translateX(${(1 - p) * 40}px)`, width: 300, boxSizing: "border-box", background: "#fff", borderRadius: 18, padding: "14px 16px", display: "flex", gap: 14, alignItems: "center", border: `2px solid ${p > 0.5 ? C.bad + "55" : C.line}` }}>
          <Icon k={h.icon} c={C.bad} />
          <div><div style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 21, color: C.ink, letterSpacing: "-0.02em" }}>{h.t}</div>
            <div style={{ ...micro(C.muted, 13) }}>{h.sub}</div></div>
        </div>;
      })}
    </div>
    <div style={{ position: "absolute", left: 120, bottom: 70 }}><Sim text="Simulation: illustration of the problem" /></div>
  </AbsoluteFill>;
}

/* ------------------------------------------------------------------ 2. Vigil */
const CONTRACT = `target: robot-arm
deadline:  { process: arm_ctl, period_ms: 100 }
untrusted: { process: vision_ai, type: vision_ai_t }
attacks:
  - crash:   { process: joint_sensor, recover_ms: 500 }
  - hang:    { process: joint_sensor, ms: 3000 }
  - storm:   { priorities: [10, 15, 20], ms: 3000 }
  - escape:  { command: vigil_arm }
  - wrong:   { ms: 5000 }
  - squeeze: { periods_ms: [50, 20, 10, 5, 2, 1] }`;
const FLOW = ["contract", "attacks on the running system", "QNX kernel trace", "verdict + evidence"];

export function Vigil({ dur }: { dur: number }) {
  const frame = useCurrentFrame();
  const typed = Math.floor(interpolate(frame, [sec(2.2), sec(9.5)], [0, CONTRACT.length], clamp));
  return <AbsoluteFill style={{ background: C.paper }}>
    <div style={{ position: "absolute", left: 120, top: 110 }}>
      <Eyebrow text="Vigil · fault injection for QNX 8.0" />
      <div style={{ height: 28 }} />
      <Rise lines={[{ text: "Write what it must never do." }, { text: "Vigil attacks until it breaks.", accent: true }]} at={8} size={78} />
    </div>
    <div style={{ position: "absolute", left: 120, top: 400, width: 860, background: C.dark, borderRadius: 26, padding: "26px 30px", opacity: rise(frame, sec(1.4), 20) }}>
      <div style={{ ...micro(C.dMuted, 15), marginBottom: 12 }}>contracts/arm.yaml (abridged)</div>
      <pre style={{ margin: 0, fontFamily: F.mono, fontSize: 24, lineHeight: 1.6, color: C.dInk, whiteSpace: "pre" }}>
        {CONTRACT.slice(0, typed).split("\n").map((l, i) => <div key={i}>{colorYaml(l)}</div>)}
      </pre>
    </div>
    <div style={{ position: "absolute", left: 1060, top: 430, width: 740, display: "flex", flexDirection: "column", gap: 0 }}>
      {FLOW.map((f, i) => {
        const p = rise(frame, sec(10) + i * 22, 22);
        return <div key={f} style={{ opacity: p, transform: `translateY(${(1 - p) * 16}px)` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20, background: i === 2 ? C.ink : "#fff", color: i === 2 ? "#fff" : C.ink, borderRadius: 18, padding: "20px 26px" }}>
            <span style={{ fontFamily: F.mono, fontSize: 18, width: 30, height: 30, borderRadius: 15, display: "grid", placeItems: "center", background: i === 2 ? C.accent : C.tile, color: i === 2 ? "#fff" : C.ink }}>{i + 1}</span>
            <span style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 32, letterSpacing: "-0.03em" }}>{f}</span>
          </div>
          {i < FLOW.length - 1 && <div style={{ width: 2, height: 22, background: C.line, marginLeft: 40 }} />}
        </div>;
      })}
      <div style={{ ...body(24, C.muted), marginTop: 26, opacity: rise(frame, sec(13), 24) }}>The program under test is not changed.</div>
    </div>
  </AbsoluteFill>;
}

function colorYaml(l: string) {
  const m = /^(\s*-?\s*)([a-z_]+)(:)(.*)$/.exec(l);
  if (!m) return l || " ";
  return <>{m[1]}<span style={{ color: C.accent }}>{m[2]}</span>{m[3]}<span style={{ color: "#C9C6BE" }}>{m[4]}</span></>;
}

/* ------------------------------------------------------------------ 7. A tool */
export function Tool({ dur }: { dur: number }) {
  const frame = useCurrentFrame();
  const notRestarted = services.results.filter((r) => r.verdict === "FAIL").map((r) => r.id.replace("crash-", ""));
  const cards = [
    { k: "Second system", h: "Brake loop, 10 ms", big: `${brakeBefore.summary.failed} → ${brakeAfter.summary.failed}`, unit: "findings",
      line: "A crashed wheel driver was never restarted. The infotainment AI could reach the brake's channel.", src: "docs/evidence/g8/{before,after}/report.json" },
    { k: "QNX's own services", h: "In the arm's image", big: `${notRestarted.length}`, unit: "image setup findings",
      line: `${notRestarted.join(" and ")} are started once; nothing restarts them after a crash. The arm kept every deadline.`, src: "docs/evidence/g9/report.json" },
    { k: "Vigil itself", h: "Found by the second system", big: "4", unit: "bugs in Vigil, fixed",
      line: "The deadline rule, escape controls, traces on disk, targets hard-coded for the arm.", src: "docs/NOTES.md, G8" },
  ];
  return <AbsoluteFill style={{ background: C.paper }}>
    <div style={{ position: "absolute", left: 120, top: 110 }}>
      <Eyebrow text="A tool, not a demo" />
      <div style={{ height: 26 }} />
      <Rise lines={[{ text: "Same Vigil." }, { text: "Other systems.", accent: true }]} at={8} size={96} />
    </div>
    <div style={{ position: "absolute", left: 120, right: 120, top: 420, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 18 }}>
      {cards.map((c, i) => {
        const p = rise(frame, sec([2.6, 6.3, 13.9][i]), 26);   // as the voice names each system
        return <div key={c.k} style={{ opacity: p, transform: `translateY(${(1 - p) * 30}px)`, background: C.surface, borderRadius: 32, padding: "32px 34px", minHeight: 420, display: "flex", flexDirection: "column" }}>
          <span style={micro(C.muted, 16)}>{c.k}</span>
          <span style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 30, color: C.ink, marginTop: 10, letterSpacing: "-0.03em" }}>{c.h}</span>
          <span style={{ ...display(110, i === 2 ? C.accentInk : C.ink), marginTop: 22 }}>{c.big}</span>
          <span style={{ ...body(22, C.muted), marginTop: 6 }}>{c.unit}</span>
          <span style={{ ...body(22, C.ink), marginTop: 20 }}>{c.line}</span>
          <span style={{ ...micro(C.muted, 13), marginTop: "auto", paddingTop: 20, textTransform: "none", letterSpacing: 0 }}>{c.src}</span>
        </div>;
      })}
    </div>
  </AbsoluteFill>;
}

/* ------------------------------------------------------------------ 8. Close */
export function Close({ dur }: { dur: number }) {
  const frame = useCurrentFrame();
  const p = rise(frame, sec(3.2), 30, easeOut);
  return <AbsoluteFill style={{ background: C.dark }}>
    <div style={{ position: "absolute", left: 140, top: 250 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, opacity: rise(frame, 4, 20) }}>
        <span style={{ width: 40, height: 40, borderRadius: 20, border: `8px solid ${C.dInk}`, position: "relative", display: "inline-block" }}>
          <span style={{ position: "absolute", inset: 5, borderRadius: 10, background: C.accent }} /></span>
        <span style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 52, color: C.dInk, letterSpacing: "-0.04em" }}>vigil</span>
      </div>
      <div style={{ height: 40 }} />
      <Rise lines={[{ text: "Find where your robot breaks," }, { text: "before it does.", accent: true }]} at={14} size={112} color={C.dInk} />
    </div>
    <div style={{ position: "absolute", left: 140, bottom: 110, opacity: p, display: "flex", gap: 14, alignItems: "center" }}>
      <Sim dark text="Simulated systems · emulator timings · real QNX kernel traces" />
      <span style={{ ...micro(C.dMuted, 16) }}>Open source · MIT</span>
    </div>
  </AbsoluteFill>;
}
