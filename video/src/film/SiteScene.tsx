/**
 * A recorded scene: a title card in the report's serif, then the dashboard recording in a frame,
 * with camera push-ins, callouts and a pointer, all placed in the recording's own pixels
 * (the boxes and clicks logged by capture/live.mjs and capture/shots.mjs).
 */
import React from "react";
import { AbsoluteFill, Freeze, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, ChapterTag, Corners, F, TitleLines, clamp, easeInOut, micro, rise } from "./kit";

/** Where the recording sits in the film. */
export const S = 0.85;
export const FW = 1920 * S;
export const FH = 1080 * S;
export const FX = (1920 - FW) / 2;
export const FY = 92;

export interface Zoom {
  at: number;
  until: number;
  x: number;
  y: number;
  scale: number;
}

/** A cut: from scene frame `from`, play recording `clip` from `t` seconds at `rate`. */
export interface Segment {
  from: number;
  clip: string;
  t: number;
  rate?: number;
  /** The recording's length in seconds, so its last frame is held rather than going blank. */
  len: number;
}

export type Tone = "good" | "bad" | "info" | "ink" | "amber";

export interface Mark {
  at: number;
  until: number;
  /** x, y, w, h in recording pixels. */
  box: [number, number, number, number];
  label: string;
  tone?: Tone;
  tagSide?: "top" | "bottom";
}

/** A click on the recording: the pointer glides there and presses at `at`. */
export interface Click {
  at: number;
  box: [number, number, number, number];
}

const toneColor = (t: Tone = "info") => ({ good: C.good, bad: C.bad, info: C.info, ink: C.ink, amber: C.amber })[t];

function camera(frame: number, zooms: Zoom[]): { s: number; x: number; y: number } {
  for (const z of zooms) {
    const into = interpolate(frame, [z.at, z.at + 42], [0, 1], { ...clamp, easing: easeInOut });
    const out = interpolate(frame, [z.until, z.until + 36], [0, 1], { ...clamp, easing: easeInOut });
    const k = into * (1 - out);
    if (k > 0) return { s: 1 + (z.scale - 1) * k, x: z.x, y: z.y };
  }
  return { s: 1, x: 960, y: 540 };
}

export function SiteScene({
  n,
  chapter,
  title,
  titleFrames = 70,
  segments,
  zooms = [],
  marks = [],
  clicks = [],
  note,
  children,
}: {
  n: string;
  chapter: string;
  title: { text: string; accent?: boolean }[];
  titleFrames?: number;
  segments: Segment[];
  zooms?: Zoom[];
  marks?: Mark[];
  clicks?: Click[];
  /** A small source line under the frame, e.g. "Live from the QNX target". */
  note?: string;
  children?: React.ReactNode;
}) {
  const frame = useCurrentFrame();
  const wipe = interpolate(frame, [titleFrames - 22, titleFrames + 8], [0, 1], { ...clamp, easing: easeInOut });
  const cam = camera(frame, zooms);
  const enter = rise(frame, titleFrames - 18, 36);

  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill>
        <ChapterTag n={n} label={chapter} />
        {note ? (
          <div style={{ position: "absolute", right: FX, top: 36, display: "flex", alignItems: "center", gap: 10, opacity: rise(frame, 10, 20) }}>
            <span style={{ width: 9, height: 9, borderRadius: 5, background: C.good, boxShadow: `0 0 0 4px ${C.good}33` }} />
            <span style={{ ...micro(C.ink, 17), fontWeight: 500 }}>{note}</span>
          </div>
        ) : null}
        <div
          style={{
            position: "absolute",
            left: FX,
            top: FY,
            width: FW,
            height: FH,
            overflow: "hidden",
            borderRadius: 10,
            border: `1px solid ${C.line}`,
            boxShadow: "0 30px 80px rgba(29,31,30,0.18), 0 2px 8px rgba(29,31,30,0.08)",
            transform: `translateY(${(1 - enter) * 40}px) scale(${0.97 + 0.03 * enter})`,
            opacity: enter,
            background: C.paper,
          }}
        >
          <div style={{ width: 1920, height: 1080, transform: `scale(${S})`, transformOrigin: "0 0" }}>
            <div style={{ width: 1920, height: 1080, transform: `scale(${cam.s})`, transformOrigin: `${cam.x}px ${cam.y}px` }}>
              <Recording segments={segments} />
              <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
                {marks.map((m, i) => (
                  <MarkBox key={i} m={m} frame={frame} />
                ))}
              </svg>
              <Pointer clicks={clicks} frame={frame} />
            </div>
          </div>
        </div>
        <div style={{ position: "absolute", left: FX - 26, top: FY - 26, width: FW + 52, height: FH + 52, pointerEvents: "none", opacity: enter * 0.55 }}>
          <Corners inset={0} size={30} color={C.ink} width={1.5} />
        </div>
        {marks.map((m, i) => (
          <MarkTag key={i} m={m} frame={frame} cam={cam} />
        ))}
        {children}
      </AbsoluteFill>

      {/* the title card */}
      <AbsoluteFill style={{ background: C.bg, justifyContent: "center", paddingLeft: 150, clipPath: `inset(0 0 ${wipe * 100}% 0)` }}>
        <span style={{ ...micro(C.good, 22), fontWeight: 600, marginBottom: 34 }}>
          {n} — {chapter}
        </span>
        <TitleLines at={2} size={150} lines={title} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function markOpacity(m: Mark, frame: number): number {
  const p = rise(frame, m.at, 18);
  const out = interpolate(frame, [m.until - 10, m.until], [1, 0], clamp);
  return Math.min(p, out);
}

function MarkBox({ m, frame }: { m: Mark; frame: number }) {
  const o = markOpacity(m, frame);
  if (o <= 0) return null;
  const [x, y, w, h] = m.box;
  const pad = 8;
  const per = 2 * (w + h + 4 * pad);
  const draw = interpolate(frame, [m.at, m.at + 24], [0, 1], { ...clamp, easing: easeInOut });
  return (
    <g opacity={o}>
      <rect x={x - pad} y={y - pad} width={w + 2 * pad} height={h + 2 * pad} rx={8} fill="none" stroke={toneColor(m.tone)} strokeWidth={4.5} strokeDasharray={per} strokeDashoffset={per * (1 - draw)} />
    </g>
  );
}

function MarkTag({ m, frame, cam }: { m: Mark; frame: number; cam: { s: number; x: number; y: number } }) {
  const o = markOpacity(m, frame);
  if (o <= 0) return null;
  const [x, y, , h] = m.box;
  const px = cam.x + (x - 8 - cam.x) * cam.s;
  const py = cam.y + ((m.tagSide === "bottom" ? y + h + 8 : y - 8) - cam.y) * cam.s;
  const sx = FX + px * S;
  const sy = FY + py * S;
  const p = rise(frame, m.at + 4, 16);
  return (
    <div
      style={{
        position: "absolute",
        left: Math.max(24, Math.min(sx, 1920 - 24 - m.label.length * 15)),
        top: m.tagSide === "bottom" ? sy + 10 : sy - 50,
        padding: "8px 14px",
        borderRadius: 5,
        background: toneColor(m.tone),
        color: C.paper,
        fontFamily: F.mono,
        fontWeight: 600,
        fontSize: 20,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        whiteSpace: "nowrap",
        opacity: o,
        transform: `translateY(${(1 - p) * 10}px)`,
        boxShadow: "0 8px 20px rgba(29,31,30,0.2)",
      }}
    >
      {m.label}
    </div>
  );
}

/** A pointer that glides to each click target, then presses (a ring spreads from the tip). */
function Pointer({ clicks, frame }: { clicks: Click[]; frame: number }) {
  if (!clicks.length) return null;
  const centre = (c: Click): [number, number] => [c.box[0] + c.box[2] * 0.42, c.box[1] + c.box[3] * 0.55];
  const first = clicks[0];
  const appear = rise(frame, first.at - 50, 14);
  if (appear <= 0) return null;
  let pos: [number, number] = [centre(first)[0] + 260, centre(first)[1] + 220];
  let ring = -1;
  for (let i = 0; i < clicks.length; i++) {
    const c = clicks[i];
    const from = i === 0 ? pos : centre(clicks[i - 1]);
    const to = centre(c);
    const k = interpolate(frame, [c.at - 34, c.at - 2], [0, 1], { ...clamp, easing: easeInOut });
    if (frame >= c.at - 34) pos = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    if (frame >= c.at && frame < c.at + 24) ring = (frame - c.at) / 24;
  }
  const press = ring >= 0 && ring < 0.3 ? 0.88 : 1;
  return (
    <div style={{ position: "absolute", left: pos[0], top: pos[1], opacity: appear, pointerEvents: "none" }}>
      {ring >= 0 ? (
        <div style={{ position: "absolute", left: -30 * (0.3 + ring), top: -30 * (0.3 + ring), width: 60 * (0.3 + ring), height: 60 * (0.3 + ring), borderRadius: "50%", border: `3px solid ${C.info}`, opacity: 1 - ring }} />
      ) : null}
      <svg width={34} height={40} viewBox="0 0 17 20" style={{ transform: `scale(${press})`, transformOrigin: "0 0", filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.3))" }}>
        <path d="M1 1 L1 16 L5 12.4 L7.8 18.6 L10.4 17.4 L7.7 11.4 L13 11.4 Z" fill={C.ink} stroke={C.paper} strokeWidth={1.3} strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** The recording, as a run of cuts; each cut holds its last frame if the scene outlasts it. */
function Recording({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((seg, i) => {
        const next = segments[i + 1]?.from;
        const rate = seg.rate ?? 1;
        const room = Math.floor(((seg.len - seg.t) * 60) / rate) - 2;
        return (
          <Sequence key={i} from={seg.from} durationInFrames={next === undefined ? undefined : next - seg.from} layout="none">
            <Held room={room}>
              <OffthreadVideo src={staticFile(`rec/${seg.clip}.mp4`)} muted playbackRate={rate} startFrom={Math.round(seg.t * 60)} style={{ position: "absolute", width: 1920, height: 1080 }} />
            </Held>
          </Sequence>
        );
      })}
    </>
  );
}

function Held({ room, children }: { room: number; children: React.ReactNode }) {
  const frame = useCurrentFrame();
  return (
    <Freeze frame={room} active={frame > room}>
      {children}
    </Freeze>
  );
}
