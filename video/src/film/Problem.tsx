/**
 * Scene 1, the problem: a pump at night, and its clock. Ticks land on their deadlines, one is late,
 * and "late means wrong". Drawn in code.
 */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, F, Grid, TitleLines, clamp, easeInOut, micro, rise, serif } from "./kit";
import { cue } from "./timing";

const PX = 132; // pixels per 100 ms tick on the timeline

/** An original line drawing of an infusion pump with its bag and drip chamber. */
export function Pump({ frame, x, y, flow = "125.0", alarm = 0 }: { frame: number; x: number; y: number; flow?: string; alarm?: number }) {
  const drop = (frame % 54) / 54;
  const ink = C.nInk;
  const scr = alarm > 0 ? C.nBad : C.nGood;
  return (
    <svg width={460} height={760} viewBox="0 0 460 760" style={{ position: "absolute", left: x, top: y, overflow: "visible" }}>
      {/* bag */}
      <path d="M170 20 h120 a18 18 0 0 1 18 18 v130 a50 50 0 0 1 -50 50 h-56 a50 50 0 0 1 -50 -50 v-130 a18 18 0 0 1 18 -18z" fill="none" stroke={ink} strokeWidth={2.5} opacity={0.9} />
      <path d="M156 110 h148 v58 a50 50 0 0 1 -50 50 h-48 a50 50 0 0 1 -50 -50z" fill={C.nInfo} opacity={0.18} />
      <line x1={230} y1={2} x2={230} y2={20} stroke={ink} strokeWidth={2.5} />
      {[60, 85].map((yy) => (
        <line key={yy} x1={176} y1={yy} x2={196} y2={yy} stroke={ink} strokeWidth={1.5} opacity={0.6} />
      ))}
      {/* drip chamber */}
      <line x1={230} y1={218} x2={230} y2={250} stroke={ink} strokeWidth={2.5} />
      <rect x={210} y={250} width={40} height={74} rx={10} fill="none" stroke={ink} strokeWidth={2.5} />
      <circle cx={230} cy={262 + drop * 44} r={5} fill={C.nInfo} opacity={1 - drop * 0.6} />
      <path d="M214 312 q16 -6 32 0" stroke={C.nInfo} strokeWidth={3} fill="none" opacity={0.7} />
      {/* line into the pump */}
      <path d="M230 324 C 230 372, 230 360, 230 400" stroke={ink} strokeWidth={2.5} fill="none" />
      {/* pump body */}
      <rect x={70} y={400} width={320} height={330} rx={26} fill={C.nPaper} stroke={ink} strokeWidth={2.5} />
      <rect x={100} y={432} width={260} height={128} rx={10} fill="#0b0d0c" stroke={C.nLine} strokeWidth={2} />
      <text x={122} y={466} fill={C.nMuted} style={{ font: `500 15px ${F.mono}`, letterSpacing: "0.12em" }}>
        RATE
      </text>
      <text x={122} y={530} fill={scr} style={{ font: `500 54px ${F.mono}` }}>
        {flow}
      </text>
      <text x={300} y={530} fill={C.nMuted} style={{ font: `500 17px ${F.mono}` }}>
        ml/h
      </text>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={100 + i * 92} y={590} width={76} height={44} rx={8} fill="none" stroke={C.nLine} strokeWidth={2} />
      ))}
      <circle cx={340} cy={680} r={10} fill={alarm > 0 ? C.nBad : C.nGood} opacity={0.5 + 0.5 * Math.abs(Math.sin(frame / 14))} />
      <text x={100} y={688} fill={C.nMuted} style={{ font: `500 15px ${F.mono}`, letterSpacing: "0.12em" }}>
        SIMULATED
      </text>
      {/* line out */}
      <path d="M390 640 C 470 650, 470 740, 520 760" stroke={ink} strokeWidth={2.5} fill="none" opacity={0.7} />
    </svg>
  );
}

/** The dosing clock: a tick every 100 ms, each landing on its deadline. Tick `lateIndex` lands late. */
function Timeline({ frame, start, lateAt }: { frame: number; start: number; lateAt: number }) {
  const show = rise(frame, start, 30);
  if (show <= 0) return null;
  const y0 = 905;
  // the track scrolls left at real speed until the late tick, then slows to a stop on it
  const t = Math.max(0, frame - start) / 60; // seconds
  const stopAt = (lateAt - start) / 60;
  const run = t < stopAt ? t : stopAt + (1 - Math.exp(-(t - stopAt) * 2.5)) * 0.25;
  const offset = run * 10 * PX; // 10 ticks per second
  const now = 1400; // x of "now"
  const lateTick = Math.round((stopAt * 10 * PX) / PX);
  const ticks = [];
  for (let k = Math.max(0, Math.floor((offset - now) / PX)); k <= Math.floor((offset + 600) / PX); k++) {
    const x = now - offset + k * PX;
    const past = x <= now;
    const late = k === lateTick && t >= stopAt - 0.05;
    const landed = (past && k < lateTick) || late;
    ticks.push(
      <g key={k}>
        <line x1={x} y1={y0 - 36} x2={x} y2={y0 + 36} stroke={C.nLine} strokeWidth={2} />
        {k === lateTick ? <line x1={x} y1={y0 - 52} x2={x} y2={y0 + 52} stroke={C.nBad} strokeWidth={2} strokeDasharray="5 6" opacity={late ? 1 : 0.5} /> : null}
        {landed ? (
          <circle cx={late ? x + 0.55 * PX * Math.min(1, (t - stopAt + 0.05) * 3) : x - 8} cy={y0} r={late ? 12 : 9} fill={late ? C.nBad : C.nGood} opacity={late ? 1 : 0.85} />
        ) : null}
      </g>,
    );
  }
  const lateP = rise(frame, lateAt, 20);
  const lateX = now - offset + lateTick * PX + 0.55 * PX;
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: show }}>
      <line x1={140} y1={y0} x2={1780} y2={y0} stroke={C.nMuted} strokeWidth={1.5} opacity={0.5} />
      {ticks}
      <line x1={now} y1={y0 - 70} x2={now} y2={y0 + 70} stroke={C.nInk} strokeWidth={2} opacity={0.6} />
      <text x={now + 12} y={y0 - 58} fill={C.nInk} style={{ font: `500 17px ${F.mono}`, letterSpacing: "0.1em" }}>
        NOW
      </text>
      <text x={140} y={y0 - 58} fill={C.nMuted} style={{ font: `500 17px ${F.mono}`, letterSpacing: "0.1em" }}>
        DOSE TICK · EVERY 100 MS · EACH ONE HAS A DEADLINE
      </text>
      {lateP > 0 ? (
        <g opacity={lateP}>
          <rect x={lateX - 70} y={y0 + 30} width={140} height={40} rx={5} fill={C.nBad} />
          <text x={lateX - 52} y={y0 + 57} fill={C.nBg} style={{ font: `600 19px ${F.mono}`, letterSpacing: "0.1em" }}>
            LATE
          </text>
        </g>
      ) : null}
    </svg>
  );
}

export function Problem() {
  const frame = useCurrentFrame();
  const job = cue("problem", /^job:$/);
  const deadline = cue("problem", /^deadline,$/);
  const late = cue("problem", /^late\.$/);
  const wrong = cue("problem", /^late$/, 30);
  const swap = interpolate(frame, [wrong - 18, wrong], [1, 0], { ...clamp, easing: easeInOut });
  const night = interpolate(frame, [0, 50], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: C.nBg }}>
      <Grid color={C.nLine} step={90} opacity={0.35 * night} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at 22% 48%, ${C.nInfo}22, transparent 55%)` }} />
      <div style={{ opacity: night, transform: `translateY(${(1 - rise(frame, 0, 60)) * 30}px)` }}>
        <Pump frame={frame} x={150} y={70} alarm={frame > late ? 1 : 0} flow={frame > late ? "125.0" : "125.0"} />
      </div>
      <div style={{ position: "absolute", left: 760, top: 170, width: 1050, opacity: swap }}>
        <div style={{ ...micro(C.nGood, 20), fontWeight: 600, marginBottom: 30, opacity: rise(frame, job - 20, 20) }}>One job</div>
        <TitleLines at={job} size={104} color={C.nInk} accent={C.nGood} lines={[{ text: "The right dose," }, { text: "at the right moment.", accent: true }]} />
        <div style={{ ...serif(40, C.nMuted), marginTop: 26, opacity: rise(frame, deadline - 10, 24) }}>Its software runs to a deadline, ten times a second.</div>
      </div>
      <div style={{ position: "absolute", left: 760, top: 250, width: 1100, opacity: 1 - swap }}>
        <TitleLines at={wrong - 6} size={150} color={C.nInk} accent={C.nBad} lines={[{ text: "Late means" }, { text: "wrong.", accent: true }]} />
      </div>
      <Timeline frame={frame} start={deadline - 10} lateAt={late} />
    </AbsoluteFill>
  );
}
