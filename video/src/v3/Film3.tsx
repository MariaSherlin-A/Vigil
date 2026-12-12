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
import { timeline, type Timed } from "./timing";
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
  const n = voice?.nums ?? (before as unknown as { nums?: Record<string, string> } | null)?.nums ?? {};
  const scene = (s: Timed) => {
    switch (s.id) {
      case "problem": return <Problem dur={s.frames} />;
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
      {voice?.[s.id] && <Audio src={staticFile(`v3/${voice[s.id]!.file}`)} startFrom={0} />}
      {!CLEAN && <Subtitles words={s.words} />}
      {i > 0 && <Sweep color={BG[s.id]} />}
    </Sequence>)}
  </AbsoluteFill>;
}
