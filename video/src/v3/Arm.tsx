/**
 * The film's guide as a small one-arm robot (Vigil itself, keeping watch): a base, two arm segments
 * on orange joints, and a head with a face screen at the end, with a little two-finger gripper it
 * points with. Asleep it folds down onto its base; awake it stretches up. An original drawing, in
 * the site's palette. Same inputs as the round bot (src/v3/Bot.tsx), so it follows the same path.
 */
import React from "react";
import { C, F } from "./kit";
import type { Mark, Pose } from "./Bot";

const rad = (d: number) => (d * Math.PI) / 180;
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

export function ArmFigure({ pose, look = [0, 0], point = null, wave = false, glow = 1, mark = null, t, dark = false, unfold = 1 }: {
  pose: Pose; look?: [number, number]; point?: number | null; wave?: boolean; glow?: number; mark?: Mark; t: number; dark?: boolean; unfold?: number;
}) {
  const asleep = pose === "sleep";
  const ink = dark ? "#A9A69E" : C.ink;
  const eye = "#F2F0EB";
  const u = asleep ? 0 : unfold;                       // 0 folded, 1 stretched up
  const sway = asleep ? 0 : Math.sin(t * 1.7) * 3;
  // the arm leans a little toward where it points
  const lean = point === null ? 0 : Math.max(-1, Math.min(1, Math.cos(rad(point)))) * 14;
  const d1 = mix(-28, -66 + lean + sway, u);           // shoulder -> elbow (a desk-lamp bend)
  const d2 = mix(168, -120 + lean * 1.6 + sway * 1.4, u); // elbow -> wrist
  const S = { x: 80, y: 160 };
  const E = { x: S.x + Math.cos(rad(d1)) * 50, y: S.y + Math.sin(rad(d1)) * 50 };
  const W = { x: E.x + Math.cos(rad(d2)) * 42, y: E.y + Math.sin(rad(d2)) * 42 };
  const H = { x: W.x, y: W.y - 22 };                    // head centre, above the wrist
  const tilt = asleep ? 16 + Math.sin(t * 2) * 2 : wave ? Math.sin(t * 6) * 6 : look[0] * 5;
  // the gripper: out of the head's side, toward the point (resting: out to the right, a little down)
  const g = wave ? -50 + Math.sin(t * 9) * 25 : point ?? 28;
  const gx = H.x + Math.cos(rad(g)) * 46, gy = H.y + Math.sin(rad(g)) * 32;
  const open = 9 + (wave ? Math.sin(t * 9) * 4 : point !== null ? 3 : 0);
  const [lx, ly] = [look[0] * 3, look[1] * 2.5];
  const blink = !asleep && (t % 3.7) < 0.12 ? 0.12 : 1;
  const eyes = (cx: number) => {
    if (asleep) return <path d={`M${cx - 6} 2 Q${cx} 7 ${cx + 6} 2`} stroke={eye} strokeWidth="3.5" fill="none" strokeLinecap="round" />;
    if (pose === "happy") return <path d={`M${cx - 6} 4 Q${cx} -5 ${cx + 6} 4`} stroke={eye} strokeWidth="4" fill="none" strokeLinecap="round" />;
    const h = pose === "worried" ? 11 : 15;
    return <rect x={cx - 5 + lx} y={-h * blink / 2 + ly} width="10" height={h * blink} rx="5" fill={eye} />;
  };
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }, w: number) => <>
    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ink} strokeWidth={w + 8} strokeLinecap="round" />
    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={C.surface} strokeWidth={w} strokeLinecap="round" />
  </>;
  const joint = (p: { x: number; y: number }, r: number) => <circle cx={p.x} cy={p.y} r={r} fill={C.accent} stroke={ink} strokeWidth="3.5" />;
  return <svg width="160" height="200" viewBox="0 0 160 200" style={{ overflow: "visible" }}>
    <ellipse cx="80" cy="191" rx="40" ry="6" fill={dark ? "#000" : C.ink} opacity={0.16} />
    {/* base */}
    <rect x="44" y="168" width="72" height="20" rx="10" fill={C.ink} stroke={ink} strokeWidth="3" />
    <rect x="58" y="175" width="44" height="6" rx="3" fill={asleep ? "#3a3a38" : C.accent} opacity={asleep ? 1 : 0.65 + 0.35 * glow} />
    <path d="M58 168 Q80 146 102 168 Z" fill={C.surface} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
    {/* arm */}
    {seg(S, E, 15)}
    {seg(E, W, 13)}
    {joint(S, 9)}{joint(E, 8)}
    {/* gripper */}
    <g transform={`translate(${gx} ${gy}) rotate(${g})`}>
      <line x1="-14" y1="0" x2="2" y2="0" stroke={ink} strokeWidth="10" strokeLinecap="round" />
      <line x1="-14" y1="0" x2="2" y2="0" stroke={C.surface} strokeWidth="4" strokeLinecap="round" />
      <path d={`M2 0 L12 ${-open} M2 0 L12 ${open}`} stroke={ink} strokeWidth="5" strokeLinecap="round" />
    </g>
    {joint(W, 7)}
    {/* head */}
    <g transform={`translate(${H.x} ${H.y}) rotate(${tilt})`}>
      <circle cx="0" cy="-30" r="12" fill={C.accent} opacity={asleep ? 0 : 0.22 * glow} />
      <line x1="0" y1="-22" x2="0" y2="-30" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="0" cy="-31" r="5" fill={asleep ? C.tile : C.accent} stroke={ink} strokeWidth="2.5" />
      <rect x="-34" y="-23" width="68" height="46" rx="18" fill={C.surface} stroke={ink} strokeWidth="4" />
      <rect x="-25" y="-15" width="50" height="30" rx="11" fill={C.ink} />
      {pose === "worried" && <>
        <path d="M-17 -8 L-7 -11" stroke={eye} strokeWidth="2.5" strokeLinecap="round" />
        <path d="M17 -8 L7 -11" stroke={eye} strokeWidth="2.5" strokeLinecap="round" />
      </>}
      <g transform="translate(0 -1)">{eyes(-10)}{eyes(10)}</g>
      {pose === "happy" && <path d="M-5 8 Q0 12 5 8" stroke={eye} strokeWidth="2.5" fill="none" strokeLinecap="round" />}
      {pose === "worried" && <ellipse cx={lx * 0.5} cy="9" rx="2.6" ry="3.2" fill="none" stroke={eye} strokeWidth="2.2" />}
      <circle cx="-20" cy="9" r="3" fill={C.accent} opacity={asleep ? 0.25 : 0.6} />
      <circle cx="20" cy="9" r="3" fill={C.accent} opacity={asleep ? 0.25 : 0.6} />
      {/* what it thinks */}
      {mark === "z" && [0, 1, 2].map((i) => {
        const p = (t * 0.6 + i / 3) % 1;
        return <text key={i} x={30 + p * 30} y={-24 - p * 46} fontFamily={F.sans} fontWeight={700} fontSize={14 + p * 12}
          fill={dark ? C.dInk : C.ink} opacity={Math.sin(p * Math.PI)}>z</text>;
      })}
      {mark === "!" && <g transform="translate(40 -30)">
        <circle r="15" fill={C.accent} stroke={ink} strokeWidth="3" />
        <rect x="-2.2" y="-9" width="4.4" height="10.5" rx="2.2" fill="#fff" /><circle cy="6" r="2.7" fill="#fff" />
      </g>}
      {mark === "ok" && <g transform="translate(40 -30)">
        <circle r="15" fill={C.good} stroke={ink} strokeWidth="3" />
        <path d="M-7 0 L-2 5 L8 -5" stroke="#fff" strokeWidth="3.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>}
    </g>
  </svg>;
}
