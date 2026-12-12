/**
 * The film's guide: a small robot that is Vigil itself ("vigil": keeping watch). It sleeps until the
 * story starts, wakes up, then floats from scene to scene and points at each highlight as the voice
 * reaches it: worried at a finding, happy at a fix. Drawn here in SVG, in the site's palette.
 *
 * Its path is a list of keys in scene time (seconds from the scene's first frame, the same clock the
 * scenes' callouts use). Between two keys it holds, then glides to the next one in the last `MOVE` s.
 */
import React from "react";
import { Audio, Easing, Sequence, getInputProps, interpolate, staticFile, useCurrentFrame } from "remotion";
import { ArmFigure } from "./Arm";

/** Which guide the film uses: the one-arm robot (default) or the round bot (`--props '{"guide":"bot"}'`). */
const GUIDE = ((getInputProps() as { guide?: string }).guide ?? "arm") === "bot" ? "bot" : "arm";
import { C, F } from "./kit";
import type { Scene } from "./script";
import type { Timed } from "./timing";

export type Pose = "sleep" | "wake" | "idle" | "worried" | "happy";
export type Mark = "z" | "!" | "ok" | null;

/** angle in degrees, screen coordinates: 0 = right, 90 = down, 180 = left, -90 = up. */
export function BotFigure({ pose, look = [0, 0], point = null, wave = false, glow = 1, mark = null, t, dark = false }: {
  pose: Pose; look?: [number, number]; point?: number | null; wave?: boolean; glow?: number; mark?: Mark; t: number; dark?: boolean;
}) {
  const asleep = pose === "sleep";
  const blink = !asleep && (t % 3.7) < 0.12 ? 0.12 : 1;
  const [lx, ly] = [look[0] * 4, look[1] * 3];
  const eye = "#F2F0EB";
  const ink = dark ? "#A9A69E" : C.ink;   // outline: dark ink on paper, warm grey on dark scenes
  const leftArm = point !== null && Math.cos((point * Math.PI) / 180) < 0 ? point : 112;
  const rightArm = wave ? -55 + 22 * Math.sin(t * 9) : point !== null && Math.cos((point * Math.PI) / 180) >= 0 ? point : 68;
  const arm = (x: number, a: number) => <g transform={`translate(${x} 140) rotate(${a})`}>
    <rect x="0" y="-6" width="34" height="12" rx="6" fill={C.surface} stroke={ink} strokeWidth="4" />
    <circle cx="36" cy="0" r="8" fill={C.surface} stroke={ink} strokeWidth="4" />
  </g>;
  const eyes = (cx: number) => {
    if (asleep) return <path d={`M${cx - 8} 80 Q${cx} 87 ${cx + 8} 80`} stroke={eye} strokeWidth="4" fill="none" strokeLinecap="round" />;
    if (pose === "happy") return <path d={`M${cx - 8} 84 Q${cx} 72 ${cx + 8} 84`} stroke={eye} strokeWidth="4.5" fill="none" strokeLinecap="round" />;
    const h = pose === "worried" ? 15 : 20;
    return <rect x={cx - 7 + lx} y={80 - (h * blink) / 2 + ly} width="14" height={h * blink} rx="7" fill={eye} />;
  };
  const mouth = pose === "happy" ? <path d="M70 96 Q80 104 90 96" stroke={eye} strokeWidth="3.5" fill="none" strokeLinecap="round" />
    : pose === "worried" ? <ellipse cx={80 + lx * 0.5} cy="99" rx="4.5" ry="5.5" fill="none" stroke={eye} strokeWidth="3" />
    : asleep ? null : <path d={`M${74 + lx * 0.5} 98 H${86 + lx * 0.5}`} stroke={eye} strokeWidth="3.5" strokeLinecap="round" />;
  return <svg width="160" height="200" viewBox="0 0 160 200" style={{ overflow: "visible" }}>
    <ellipse cx="80" cy="190" rx={30} ry="6" fill={dark ? "#000" : C.ink} opacity={0.16} />
    {/* antenna and its light */}
    <circle cx="80" cy="12" r="18" fill={C.accent} opacity={0.22 * glow} />
    <line x1="80" y1="36" x2="80" y2="16" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    <circle cx="80" cy="12" r="8" fill={asleep ? C.tile : C.accent} stroke={ink} strokeWidth="3" />
    {/* body */}
    <rect x="50" y="118" width="60" height="52" rx="22" fill={C.surface} stroke={ink} strokeWidth="4" />
    <circle cx="80" cy="144" r="7" fill={asleep ? C.tile : C.accent} />
    {/* head */}
    <rect x="13" y="60" width="12" height="30" rx="6" fill={ink} />
    <rect x="135" y="60" width="12" height="30" rx="6" fill={ink} />
    <rect x="22" y="34" width="116" height="88" rx="34" fill={C.surface} stroke={ink} strokeWidth="4" />
    <rect x="36" y="50" width="88" height="58" rx="24" fill={C.ink} />
    {pose === "worried" && <>
      <path d="M54 70 L68 64" stroke={eye} strokeWidth="3" strokeLinecap="round" />
      <path d="M106 70 L92 64" stroke={eye} strokeWidth="3" strokeLinecap="round" />
    </>}
    {eyes(62)}{eyes(98)}
    {mouth}
    <circle cx="46" cy="98" r="5" fill={C.accent} opacity={asleep ? 0.25 : 0.55} />
    <circle cx="114" cy="98" r="5" fill={C.accent} opacity={asleep ? 0.25 : 0.55} />
    {arm(52, leftArm)}
    {arm(108, rightArm)}
    {/* what it thinks */}
    {mark === "z" && [0, 1, 2].map((i) => {
      const p = ((t * 0.6 + i / 3) % 1);
      return <text key={i} x={132 + p * 34} y={40 - p * 50} fontFamily={F.sans} fontWeight={700} fontSize={16 + p * 14}
        fill={dark ? C.dInk : C.ink} opacity={Math.sin(p * Math.PI)}>z</text>;
    })}
    {mark === "!" && <g transform="translate(138 14)">
      <circle r="17" fill={C.accent} stroke={ink} strokeWidth="3" />
      <rect x="-2.5" y="-10" width="5" height="12" rx="2.5" fill="#fff" /><circle cy="7" r="3" fill="#fff" />
    </g>}
    {mark === "ok" && <g transform="translate(138 14)">
      <circle r="17" fill={C.good} stroke={ink} strokeWidth="3" />
      <path d="M-8 0 L-2 6 L9 -6" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>}
  </svg>;
}

type Key = { scene: Scene; at: number; x: number; y: number; s?: number; pose?: Pose; look?: [number, number]; point?: number | null; mark?: Mark; wave?: boolean };

/** Where the bot is, scene by scene (x, y = its centre; s = scale, 1 = 200 px tall). */
const KEYS: Key[] = [
  // 1. asleep in the middle of an empty page; wakes; then goes wherever the voice is
  { scene: "problem", at: 0, x: 960, y: 540, s: 1.5, pose: "sleep", mark: "z" },
  { scene: "problem", at: 1.25, x: 960, y: 540, s: 1.5, pose: "wake", mark: "!" },
  { scene: "problem", at: 1.9, x: 960, y: 540, s: 1.5, pose: "idle", look: [-1, 0] },
  { scene: "problem", at: 3.4, x: 1180, y: 880, s: 0.85, pose: "idle", look: [0, -1], point: -115 },          // "a safety loop ten times a second"
  { scene: "problem", at: 9.1, x: 1420, y: 190, s: 0.8, pose: "idle", look: [-1, 0], point: 180 },            // "a neural network"
  { scene: "problem", at: 12.8, x: 1450, y: 720, s: 0.85, pose: "idle", look: [-1, -0.4], point: -150 },      // "the loop must never be late"
  { scene: "problem", at: 16.8, x: 1650, y: 815, s: 0.85, pose: "worried", look: [0, -1], point: -70 },       // the four risks, as named
  { scene: "problem", at: 23.6, x: 830, y: 790, s: 0.85, pose: "worried", look: [0.6, -1], point: -40, mark: "!" }, // the late step
  // 2. Vigil: beside the contract as it is written, then under the four steps
  { scene: "vigil", at: 0.9, x: 1160, y: 620, s: 0.9, pose: "happy", look: [-1, 0] },
  { scene: "vigil", at: 3.5, x: 1160, y: 620, s: 0.9, pose: "idle", look: [-1, 0], point: 180 },
  { scene: "vigil", at: 9.9, x: 1720, y: 905, s: 0.85, pose: "idle", look: [-0.6, -1], point: -120 },
  { scene: "vigil", at: 13.2, x: 1720, y: 905, s: 0.85, pose: "happy", look: [-0.6, -1], point: -120 },
  // 3. Before: in its own column right of the terminal, level with each finding as it is spoken
  { scene: "before", at: 0.9, x: 1790, y: 560, s: 0.85, pose: "idle", look: [-1, 0] },
  { scene: "before", at: 12.2, x: 1790, y: 489, s: 0.85, pose: "worried", look: [-1, 0], point: 180, mark: "!" },
  { scene: "before", at: 15.3, x: 1790, y: 568, s: 0.85, pose: "worried", look: [-1, 0], point: 180 },
  { scene: "before", at: 20.9, x: 1790, y: 911, s: 0.85, pose: "worried", look: [-1, 0], point: 180, mark: "!" },
  // 4. The trace: the frozen driver, then the missed steps and the slowest one
  { scene: "trace", at: 3.0, x: 1840, y: 533, s: 0.78, pose: "worried", look: [-1, 0], point: 180 },
  { scene: "trace", at: 7.4, x: 1840, y: 455, s: 0.78, pose: "worried", look: [-1, 0], point: 180 },
  { scene: "trace", at: 8.2, x: 1840, y: 362, s: 0.78, pose: "worried", look: [-1, -0.3], point: 180, mark: "!" },
  // 5. After: under each fix as it is named, then exit 0
  { scene: "after", at: 3.4, x: 324, y: 900, s: 0.8, pose: "happy", look: [0, -1], point: -60 },
  { scene: "after", at: 6.1, x: 748, y: 900, s: 0.8, pose: "happy", look: [0, -1], point: -60 },
  { scene: "after", at: 9.0, x: 1172, y: 900, s: 0.8, pose: "happy", look: [0, -1], point: -60 },
  { scene: "after", at: 11.5, x: 1596, y: 900, s: 0.8, pose: "happy", look: [0, -1], point: -60 },
  { scene: "after", at: 14.6, x: 1790, y: 600, s: 0.85, pose: "idle", look: [-1, 0] },
  { scene: "after", at: 22.9, x: 1790, y: 911, s: 0.85, pose: "happy", look: [-1, 0], point: 180, mark: "ok" },
  // 6. The QNX shell: watches the console, alarmed at the frozen driver, glad at the new process ID
  { scene: "qnx", at: 0.9, x: 1545, y: 880, s: 0.8, pose: "idle", look: [-1, -0.4] },
  { scene: "qnx", at: 8.6, x: 1545, y: 880, s: 0.8, pose: "worried", look: [-1, -0.6], point: -160, mark: "!" },
  { scene: "qnx", at: 12.2, x: 1545, y: 880, s: 0.8, pose: "happy", look: [-1, -0.6], point: -160, mark: "ok" },
  { scene: "qnx", at: 15.0, x: 1545, y: 880, s: 0.8, pose: "idle", look: [0, -1], point: -60 },
  // 7. Other systems: above each card as the voice names it
  { scene: "tool", at: 2.6, x: 800, y: 300, s: 0.85, pose: "happy", look: [-0.6, 1], point: 140 },
  { scene: "tool", at: 6.3, x: 1290, y: 300, s: 0.85, pose: "happy", look: [-0.6, 1], point: 140 },
  { scene: "tool", at: 13.9, x: 1800, y: 300, s: 0.85, pose: "worried", look: [-0.6, 1], point: 140, mark: "!" },
  { scene: "tool", at: 18.0, x: 1800, y: 300, s: 0.85, pose: "happy", look: [-0.6, 1], point: 140, mark: "ok" },
  // 8. The close: waves, then keeps watch
  { scene: "close", at: 0.9, x: 1640, y: 470, s: 1.35, pose: "happy", look: [-1, 0], wave: true },
  { scene: "close", at: 6.0, x: 1640, y: 470, s: 1.35, pose: "idle", look: [0, 0] },
];
const MOVE = 0.9;
const DARK: Record<Scene, boolean> = { problem: false, vigil: false, before: true, trace: false, after: false, qnx: true, tool: false, close: true };

export function BotTrack({ tl, fps }: { tl: Timed[]; fps: number }) {
  const frame = useCurrentFrame();
  const t = frame / fps;
  const start = Object.fromEntries(tl.map((s) => [s.id, s.from / fps])) as Record<Scene, number>;
  const keys = KEYS.map((k) => ({ ...k, g: (start[k.scene] ?? 0) + k.at }));
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].g <= t) i++;
  const k = keys[i], n = keys[i + 1];
  // glide toward the next key during the last MOVE seconds before it
  const p = n ? interpolate(t, [n.g - Math.min(MOVE, n.g - k.g), n.g], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) }) : 0;
  const lerp = (a: number, b: number) => a + (b - a) * p;
  const x = n ? lerp(k.x, n.x) : k.x, y = n ? lerp(k.y, n.y) : k.y, s = n ? lerp(k.s ?? 1, n.s ?? 1) : (k.s ?? 1);
  const pose = k.pose ?? "idle";
  const wokeAt = keys[1].g;
  const hop = GUIDE === "bot" && t >= wokeAt && t < wokeAt + 0.5 ? -Math.sin(((t - wokeAt) / 0.5) * Math.PI) * 26 : 0;
  const bob = pose === "sleep" || GUIDE === "arm" ? 0 : Math.sin(t * 2.3) * 5;
  const unfold = Easing.out(Easing.back(1.6))(Math.max(0, Math.min(1, (t - wokeAt) / 0.7)));   // the arm stretching up as it wakes
  const breathe = pose === "sleep" ? 1 + Math.sin(t * 2) * 0.02 : 1;
  const glow = pose === "sleep" ? 0 : 0.6 + 0.4 * Math.sin(t * 3);
  const scene = tl.find((sc) => t * fps >= sc.from && t * fps < sc.from + sc.frames)?.id ?? "problem";
  const markOn = k.mark && t - k.g < (k.mark === "z" ? 99 : 1.6) ? k.mark : null;
  const end = tl.at(-1)!;
  const fade = interpolate(frame, [end.from + end.frames - 40, end.from + end.frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  // its sounds, from the same keys: a chime when it wakes, a blip when worried, a chime when glad
  const sounds = keys.flatMap((kk, j) => {
    const file = j === 1 ? "sfx-wake.wav" : kk.mark === "!" ? "sfx-alert.wav" : kk.mark === "ok" ? "sfx-ok.wav" : null;
    return file ? [<Sequence key={`s${j}`} from={Math.round(kk.g * fps)} durationInFrames={Math.round(1.6 * fps)}><Audio src={staticFile(`v3/${file}`)} volume={0.55} /></Sequence>] : [];
  });
  return <>{sounds}<div style={{ position: "absolute", left: x - 80, top: y - 100 + bob + hop, transform: `scale(${s * breathe * (GUIDE === "arm" ? 1.15 : 1)})`, transformOrigin: "80px 100px", opacity: fade, pointerEvents: "none" }}>
    {GUIDE === "arm"
      ? <ArmFigure pose={pose === "wake" ? "idle" : pose} look={k.look} point={p > 0.2 && n ? n.point ?? null : k.point ?? null} wave={k.wave}
          glow={glow} mark={markOn} t={t} dark={DARK[scene]} unfold={unfold} />
      : <BotFigure pose={pose === "wake" ? "idle" : pose} look={k.look} point={p > 0.2 && n ? n.point ?? null : k.point ?? null} wave={k.wave}
          glow={glow} mark={markOn} t={t} dark={DARK[scene]} />}
  </div></>;
}
