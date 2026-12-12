/**
 * The Vigil v3 demo film (docs/video/SCRIPT.md). Drawn scenes, then real recordings: vigil run in a
 * terminal, the website's attack lab, the QNX console. `clean: true` renders without subtitles.
 * Voice and its word timings come from public/v3/voice.json (scripts/voice-v3.py); without it the
 * scene lengths are provisional (for stills).
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, getInputProps, staticFile } from "remotion";
import { C, Subtitles, Sweep, useFonts, useJson } from "./kit";
import { Close, Problem, Tool, Vigil } from "./Drawn";
import { After, Before, Qnx, Trace, type Lab } from "./Recorded";
import type { Rec } from "./Terminal";
import { FPS, INTRO, timeline, type Timed } from "./timing";
import { BotTrack } from "./Bot";
import type { Scene } from "./script";

const CLEAN = Boolean((getInputProps() as { clean?: boolean }).clean);
type Voice = Partial<Record<Scene, { words: { text: string; start: number; end: number }[]; seconds: number; file: string }>> & { nums?: Record<string, string> };

const BG: Record<Scene, string> = { problem: C.paper, vigil: C.paper, before: C.dark, trace: C.paper, after: C.paper, qnx: C.dark, tool: C.paper, close: C.dark };

export function useFilm() {
  const voice = useJson<Voice>(staticFile("v3/voice.json"));
  return timeline(voice);
}

export function Film3() {
  useFonts();
  const voice = useJson<Voice>(staticFile("v3/voice.json"));
  const before = useJson<Rec>(staticFile("rec/v3/run-before.json"));
  const after = useJson<Rec>(staticFile("rec/v3/run-after.json"));
  const qnx = useJson<Rec>(staticFile("rec/v3/qnx-console.json"));
  const lab = useJson<Lab>(staticFile("rec/v3/lab.json"));
  const tl: Timed[] = timeline(voice);
  const speech: [number, number][] = tl.filter((s) => voice?.[s.id]).map((s) => [s.from + s.lead, s.from + s.lead + Math.round(voice![s.id]!.seconds * FPS)]);
  const n = voice?.nums ?? (before as unknown as { nums?: Record<string, string> } | null)?.nums ?? {};
  const scene = (s: Timed) => {
    switch (s.id) {
      case "problem": return <Sequence from={Math.round(INTRO * FPS)}><Problem dur={s.frames - Math.round(INTRO * FPS)} /></Sequence>;
      case "vigil": return <Vigil dur={s.frames} />;
      case "before": return <Before rec={before} dur={s.frames} nums={{ hang: n.hang ?? "hang", escape: n.escape ?? "escape", exit: n.exit ?? "exit 1" }} />;
      case "trace": return <Trace lab={lab} dur={s.frames} />;
      case "after": return <After rec={after} dur={s.frames} />;
      case "qnx": return <Qnx rec={qnx} dur={s.frames} />;
      case "tool": return <Tool dur={s.frames} />;
      case "close": return <Close dur={s.frames} />;
    }
  };
  return <AbsoluteFill style={{ background: C.paper }}>
    {tl.map((s, i) => <Sequence key={s.id} from={s.from} durationInFrames={s.frames}>
      {scene(s)}
      {voice?.[s.id] && <Sequence from={s.lead}><Audio src={staticFile(`v3/${voice[s.id]!.file}`)} /></Sequence>}
      {i > 0 && <Sweep color={BG[s.id]} />}
    </Sequence>)}
    {/* the music bed dips under the voice: 0.32 alone, 0.12 under speech, eased over 0.4 s */}
    <Audio src={staticFile("v3/bed.wav")} volume={(f) => {
      const near = speech.reduce((m, [a, z]) => Math.min(m, f < a ? a - f : f > z ? f - z : 0), Infinity);
      return 0.12 + 0.2 * Math.min(1, near / 24);
    }} />
    <BotTrack tl={tl} fps={FPS} />
    {!CLEAN && tl.map((s) => <Sequence key={`sub-${s.id}`} from={s.from} durationInFrames={s.frames}><Subtitles words={s.words} /></Sequence>)}
  </AbsoluteFill>;
}
