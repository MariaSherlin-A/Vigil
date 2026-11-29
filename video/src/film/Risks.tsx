/**
 * Scene 2, the risks: three ways the promise breaks (starved, crashed, tampered), each drawn as a
 * small diagram of the real programs, then "prove it holds". Drawn in code.
 */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, F, Grid, TitleLines, clamp, easeInOut, micro, rise, serif } from "./kit";
import { cue } from "./timing";

function Card({ at, n, word, line, children, dim }: { at: number; n: string; word: string; line: string; children: React.ReactNode; dim: number }) {
  const frame = useCurrentFrame();
  const p = rise(frame, at, 30);
  return (
    <div
      style={{
        width: 500,
        height: 560,
        background: C.nPaper,
        border: `1px solid ${C.nLine}`,
        borderRadius: 12,
        padding: "34px 36px",
        opacity: p * (1 - 0.88 * dim),
        filter: dim > 0 ? `blur(${dim * 4}px)` : undefined,
        transform: `translateY(${(1 - p) * 60}px) scale(${1 - 0.04 * dim})`,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ ...micro(C.nMuted, 18) }}>{n}</div>
      <div style={{ ...serif(64, C.nBad, true), marginTop: 10 }}>{word}</div>
      <div style={{ flex: 1, position: "relative", margin: "18px 0" }}>{children}</div>
      <div style={{ fontFamily: F.sans, fontSize: 25, lineHeight: 1.35, color: C.nInk }}>{line}</div>
    </div>
  );
}

const box = (x: number, y: number, w: number, h: number, label: string, sub: string, color: string, fill = "none") => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={8} fill={fill} stroke={color} strokeWidth={2} />
    <text x={x + 16} y={y + 30} fill={C.nInk} style={{ font: `500 19px ${F.mono}` }}>
      {label}
    </text>
    <text x={x + 16} y={y + 54} fill={C.nMuted} style={{ font: `400 16px ${F.mono}` }}>
      {sub}
    </text>
  </g>
);

export function Risks() {
  const frame = useCurrentFrame();
  const a = cue("risks", /^busy$/);
  const b = cue("risks", /^driver$/);
  const c = cue("risks", /^program$/);
  const holds = cue("risks", /^someone$/) - 10;
  const dim = interpolate(frame, [holds - 10, holds + 20], [0, 1], { ...clamp, easing: easeInOut });
  const t = frame / 60;
  // starved: the load burns, the pump waits
  const burn = 0.75 + 0.25 * Math.sin(t * 9);
  // crashed: the driver blinks out
  const dead = frame > b + 40 ? (Math.floor(frame / 12) % 2 ? 1 : 0.35) : 1;
  // tampered: the arrow draws across
  const reach = rise(frame, c + 20, 40);
  return (
    <AbsoluteFill style={{ background: C.nBg }}>
      <Grid color={C.nLine} step={90} opacity={0.3} />
      <div style={{ position: "absolute", left: 150, top: 92, ...micro(C.nGood, 20), fontWeight: 600, opacity: rise(frame, 4, 20) * (1 - dim) }}>
        Three ways it breaks
      </div>
      <div style={{ position: "absolute", left: 150, top: 180, display: "flex", gap: 60 }}>
        <Card at={a - 16} n="01" word="Starved" line="A busy task pushes the pump aside." dim={dim}>
          <svg width={430} height={240}>
            {box(10, 20, 410, 70, "ward_sync  prio 18", "busy · always ready", C.nBad, `${C.nBad}${Math.round(burn * 40).toString(16).padStart(2, "0")}`)}
            {box(10, 130, 410, 70, "dose_ctl   prio 12", "ready · waiting for CPU", C.nLine)}
            <text x={300} y={175} fill={C.nBad} style={{ font: `600 18px ${F.mono}` }} opacity={rise(frame, a + 40, 16)}>
              LATE
            </text>
          </svg>
        </Card>
        <Card at={b - 16} n="02" word="Crashed" line="A driver can die in the middle of a dose." dim={dim}>
          <svg width={430} height={240}>
            <g opacity={dead}>{box(10, 20, 410, 70, "flow_sensor", "serves /dev/flow", frame > b + 40 ? C.nBad : C.nInfo)}</g>
            <line x1={215} y1={90} x2={215} y2={130} stroke={C.nMuted} strokeWidth={2} strokeDasharray={frame > b + 40 ? "4 8" : "0"} />
            {box(10, 130, 410, 70, "dose_ctl", "reads the flow each tick", C.nLine)}
            {frame > b + 40 ? (
              <text x={300} y={66} fill={C.nBad} style={{ font: `600 18px ${F.mono}` }}>
                KILLED
              </text>
            ) : null}
          </svg>
        </Card>
        <Card at={c - 16} n="03" word="Tampered" line="A sync task reaches into the pump." dim={dim}>
          <svg width={430} height={240}>
            {box(10, 20, 190, 70, "ward_sync", "sync only", C.nLine)}
            {box(230, 130, 190, 70, "dose_ctl", "the pump", C.nInfo)}
            <path d={`M105 90 C 105 ${90 + 70 * reach}, ${105 + 120 * reach} 165, ${105 + 120 * reach} 165`} stroke={C.nBad} strokeWidth={3} fill="none" />
            {reach > 0.95 ? <path d="M213 157 L227 165 L213 173" stroke={C.nBad} strokeWidth={3} fill="none" /> : null}
            <text x={20} y={160} fill={C.nBad} style={{ font: `500 16px ${F.mono}` }} opacity={reach}>
              signal · reschedule
            </text>
          </svg>
        </Card>
      </div>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: dim }}>
        <div style={{ textAlign: "center" }}>
          <TitleLines at={holds} size={170} color={C.nInk} accent={C.nGood} lines={[{ text: "Prove it" }, { text: "holds.", accent: true }]} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
