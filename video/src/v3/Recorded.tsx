/**
 * The recorded scenes of the v3 film. Terminals and the QNX console replay byte logs made on the
 * target (public/rec/v3/*.json); the attack lab is a frame-exact recording of the website
 * (public/rec/v3/lab.mp4, boxes in lab.json). Callouts are placed from the recordings themselves:
 * a terminal row is found by its text, a page box was logged from the page while it was recorded.
 */
import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, F, Callout, Eyebrow, Rise, Sim, body, micro, rise } from "./kit";
import { TermView, colsFor, visible, warp, type Rec } from "./Terminal";

const sec = (s: number) => Math.round(s * 60);
const TERM = { x: 140, y: 250, w: 1530, size: 17, head: 50, pad: 18 };   // the bot has the column to its right
const lineH = TERM.size * 1.55;

/** Scene y of terminal row `i` among the `rows` shown, and its height. */
function rowBox(rec: Rec, t: number, test: (s: string) => boolean, rows: number, prompt?: string): [number, number] | null {
  const shown = visible(rec, t, rows, prompt, colsFor(TERM.w, TERM.size)).map((l) => l.map((c) => c?.ch ?? " ").join(""));
  const i = shown.findIndex(test);
  if (i < 0) return null;
  let n = 1;   // a wrapped line continues on rows that start with the 4-space indent
  while (i + n < shown.length && /^    \S/.test(shown[i + n])) n++;
  return [TERM.y + TERM.head + TERM.pad + i * lineH, n * lineH];
}

/** What the bot says, in a bubble just above its head in its own column right of the terminal. */
function Bubble({ y, label, tone, at, until }: { y: number; label: string; tone: "bad" | "good" | "accent"; at: number; until: number }) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [at, at + 12, until - 10, until], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (p <= 0) return null;
  const col = tone === "bad" ? C.dBad : tone === "good" ? C.dGood : C.accent;
  return <div style={{ position: "absolute", left: 1680, width: 226, bottom: 1080 - y, opacity: p, transform: `translateY(${(1 - p) * 10}px) scale(${0.92 + 0.08 * p})`, transformOrigin: "50% 100%" }}>
    <div style={{ background: col, color: "#111", fontFamily: F.sans, fontWeight: 600, fontSize: 21, lineHeight: 1.22, padding: "10px 14px", borderRadius: 14, letterSpacing: "-0.01em" }}>{label}</div>
    <div style={{ marginLeft: 100, width: 0, height: 0, borderLeft: "11px solid transparent", borderRight: "11px solid transparent", borderTop: `12px solid ${col}` }} />
  </div>;
}

function RunScene({ rec, eyebrow, title, start, cuts, callouts, dur, rows = 24 }: {
  rec: Rec | null; eyebrow: string; title: string; start: number; cuts: [number, number][]; dur: number; rows?: number;
  callouts: { find: (s: string) => boolean; label: string; tone: "bad" | "good" | "accent"; at: number; until: number; x?: number; w?: number }[];
}) {
  const frame = useCurrentFrame();
  if (!rec) return <AbsoluteFill style={{ background: C.dark }} />;
  const t = warp(frame / 60, start, cuts);
  const prompt = `$ ${rec.command}`;
  const cut = cuts.find(([a, b]) => t >= b && t < b + 1.2);
  return <AbsoluteFill style={{ background: C.dark }}>
    <div style={{ position: "absolute", left: TERM.x, top: 80, right: TERM.x, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div><Eyebrow text={eyebrow} dark /><div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 54, color: C.dInk, letterSpacing: "-0.045em", marginTop: 14 }}>{title}</div></div>
      <Sim dark text="Real run · QNX 8.0 in QEMU · simulated arm, real CNN" />
    </div>
    <div style={{ position: "absolute", left: TERM.x, top: TERM.y }}>
      <TermView rec={rec} t={t} title="vigil run · host terminal" rows={rows} size={TERM.size} width={TERM.w} prompt={prompt} />
    </div>
    {cut && <div style={{ position: "absolute", left: TERM.x + TERM.w - 320, width: 290, textAlign: "right", top: TERM.y + 70, ...micro("#E0A645", 16), opacity: 1 - (t - cut[1]) / 1.2 }}>
      {Math.round(cut[1] - cut[0])} s of waiting cut</div>}
    {callouts.map((c, k) => {
      const b = rowBox(rec, t, c.find, rows, prompt);
      // the box on the row; the words in the bot's bubble (the bot floats level with the row: src/v3/Bot.tsx)
      return b ? <React.Fragment key={k}>
        <Callout x={c.x ?? TERM.x + 14} y={b[0]} w={c.w ?? TERM.w - 60} h={b[1]} label="" tone={c.tone} at={c.at} until={c.until} />
        <Bubble y={b[0] + b[1] / 2 - 92} label={c.label} tone={c.tone} at={c.at} until={c.until} />
      </React.Fragment> : null;
    })}
  </AbsoluteFill>;
}

/* ------------------------------------------------------------------ 3. Before */
export function Before({ rec, dur, nums }: { rec: Rec | null; dur: number; nums: { hang: string; escape: string; exit: string } }) {
  // Cuts come from the recording (video/capture/cuts.mjs: before hold 2 s, after hold 0.8 s); callout times follow its rows.
  const cuts = (rec as { cuts?: [number, number][] } | null)?.cuts ?? [];
  const all = (rec?.chunks ?? []).map((c) => c[1]).join("").replace(/\x1b\[[0-9;]*m/g, "");
  const n = Number(/(\d+) findings?,/.exec(all)?.[1] ?? NaN);
  const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven"];
  const title = Number.isFinite(n) ? `One command. ${words[n] ?? n} finding${n === 1 ? "" : "s"}.` : "One command.";
  return <RunScene rec={rec} dur={dur} eyebrow="Before the fixes" title={title} start={0} cuts={cuts}
    callouts={[
      { find: (s) => /FAIL\s+hang-joint_sensor/.test(s), label: nums.hang, tone: "bad", at: sec(12.2), until: sec(15.3) },
      { find: (s) => /FAIL\s+escape-vision_ai_t/.test(s), label: nums.escape, tone: "bad", at: sec(15.3), until: sec(20.7) },
      { find: (s) => /->\s+exit 1/.test(s), label: nums.exit, tone: "bad", at: sec(20.9), until: dur },
    ]} />;
}

/* ------------------------------------------------------------------ 5. After */
const FIXES = [
  { t: "A time limit on every sensor call", api: "TimerTimeout()" },
  { t: "A watchdog that restarts a frozen driver", api: "posix_spawn(), heartbeat" },
  { t: "The loop above the AI's priority", api: "SCHED_FIFO, priority 24" },
  { t: "A policy recorded by QNX, enforced", api: "secpolgenerate, mkqnximage" },
];
export function After({ rec, dur }: { rec: Rec | null; dur: number }) {
  const frame = useCurrentFrame();
  const split = sec(14);
  if (frame < split) {
    return <AbsoluteFill style={{ background: C.paper }}>
      <div style={{ position: "absolute", left: 120, top: 110 }}>
        <Eyebrow text="The findings led to four fixes" />
        <div style={{ height: 26 }} />
        <Rise lines={[{ text: "Fix what it found." }, { text: "Run it again.", accent: true }]} at={6} size={96} />
      </div>
      <div style={{ position: "absolute", left: 120, right: 120, top: 520, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
        {FIXES.map((f, i) => {
          const p = rise(frame, sec([3.4, 6.1, 9.0, 11.5][i]), 24);   // as each fix is spoken
          return <div key={f.t} style={{ opacity: p, transform: `translateY(${(1 - p) * 26}px)`, background: C.surface, borderRadius: 28, padding: "28px 28px", minHeight: 290, display: "flex", flexDirection: "column" }}>
            <span style={{ fontFamily: F.mono, fontSize: 18, width: 34, height: 34, borderRadius: 17, display: "grid", placeItems: "center", background: C.ink, color: "#fff" }}>{i + 1}</span>
            <span style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 30, lineHeight: 1.1, color: C.ink, marginTop: 22, letterSpacing: "-0.03em" }}>{f.t}</span>
            <span style={{ fontFamily: F.mono, fontSize: 18, color: C.accentInk, marginTop: "auto", paddingTop: 18 }}>{f.api}</span>
          </div>;
        })}
      </div>
    </AbsoluteFill>;
  }
  const cuts = (rec as { cuts?: [number, number][] } | null)?.cuts ?? [];
  return <Sequence from={split}>
    <RunScene rec={rec} dur={dur - split} eyebrow="After the fixes · policy enforced" title="Same contract. No findings." start={(rec as { start?: number } | null)?.start ?? 0} cuts={cuts}
      callouts={[{ find: (s) => /->\s+exit 0/.test(s), label: "exit 0 · junit.xml for CI", tone: "good", at: sec(8.9), until: dur - split }]} />
  </Sequence>;
}

/* ------------------------------------------------------------------ 4. The trace (website recording) */
export type Lab = { seconds: number; boxes: Record<string, [number, number, number, number]>; worst?: { t: number; box: [number, number, number, number] } };
/** The third of the lab's four meter tiles ("slowest step finished after"); tiles are equal, 8 px apart. */
const slowest = ([x, y, w, h]: [number, number, number, number]): [number, number, number, number] => {
  const tw = (w - 3 * 8) / 4;
  return [x + 2 * (tw + 8), y, tw, h];
};
export function Trace({ lab, dur }: { lab: Lab | null; dur: number }) {
  const frame = useCurrentFrame();
  const S = 0.86, X = (1920 - 1920 * S) / 2, Y = 120;
  const tr = (b: [number, number, number, number]) => ({ x: X + b[0] * S, y: Y + b[1] * S, w: b[2] * S, h: b[3] * S });
  return <AbsoluteFill style={{ background: C.paper }}>
    <div style={{ position: "absolute", left: X, top: 40, right: X, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <Eyebrow text="The kernel trace of the hang attack, before the fixes" />
      <Sim text="Recorded from Vigil's website · real trace" />
    </div>
    <div style={{ position: "absolute", left: X, top: Y, width: 1920 * S, height: 890 * S, borderRadius: 24, overflow: "hidden"   /* cropped under the lab: the next section stays out */, boxShadow: "0 40px 90px -40px #0006" }}>
      {lab && <OffthreadVideo src={staticFile("rec/v3/lab.mp4")} muted style={{ width: 1920 * S, height: 1080 * S }} />}
    </div>
    {lab?.boxes.lane && <Callout {...tr(lab.boxes.lane)} label="joint_sensor frozen: the loop waits on it" tone="bad" at={sec(3)} until={sec(8)} side="top" />}
    {/* no tag here: the page itself prints the number, and a tag would cover it */}
    {lab?.boxes.steps && <Callout {...tr(lab.boxes.steps)} label="" tone="bad" at={sec(7.4)} until={dur} side="top" />}
    {lab?.boxes.meters && <Callout {...tr(slowest(lab.boxes.meters))} label="" tone="bad" at={sec(8.2)} until={dur} side="top" />}
  </AbsoluteFill>;
}

/* ------------------------------------------------------------------ 6. Built on QNX */
const FEATURES = [   // "at": lights once this many console commands have been typed
  { k: "Resource manager", d: "/dev/vigil takes commands from the shell", at: 0 },
  { k: "Message passing", d: "the agent commands the system over QNX channels", at: 2 },
  { k: "Process manager", d: "the guardian restarted the frozen driver: new process ID", at: 3 },
  { k: "Security types", d: "the probe runs as the untrusted program's own type", at: 3 },
  { k: "slog2 + kernel trace", d: "every attack and verdict in QNX's own formats", at: 4 },
];
export function Qnx({ rec, dur }: { rec: Rec | null; dur: number }) {
  const frame = useCurrentFrame();
  if (!rec) return <AbsoluteFill style={{ background: C.dark }} />;
  const t = frame / 60 + ((rec as { start?: number }).start ?? 0);
  const typedN = (rec.typed ?? []).filter((x) => x[0] <= t).length;
  return <AbsoluteFill style={{ background: C.dark }}>
    <div style={{ position: "absolute", left: 120, top: 80 }}>
      <Eyebrow text="Built on QNX's own parts" dark />
      <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 54, color: C.dInk, letterSpacing: "-0.045em", marginTop: 14 }}>An attack, straight from the QNX shell.</div>
    </div>
    <div style={{ position: "absolute", left: 120, top: 250 }}>
      <TermView rec={rec} t={t} title="QNX 8.0 serial console · QEMU" rows={20} size={20} width={1120} />
    </div>
    <div style={{ position: "absolute", left: 1290, top: 250, width: 510, display: "flex", flexDirection: "column", gap: 12 }}>
      {FEATURES.map((f, i) => {
        const on = typedN > f.at;
        const p = rise(frame, sec(1) + i * 14, 20);
        return <div key={f.k} style={{ opacity: p * (on ? 1 : 0.4), background: on ? C.dSurface : "transparent", border: `1.5px solid ${on ? C.accent : C.dLine}`, borderRadius: 16, padding: "16px 20px" }}>
          <div style={{ fontFamily: F.sans, fontWeight: 600, fontSize: 25, color: C.dInk, letterSpacing: "-0.02em" }}>{f.k}</div>
          <div style={{ ...body(18, C.dMuted), marginTop: 4 }}>{f.d}</div>
        </div>;
      })}
    </div>
  </AbsoluteFill>;
}
