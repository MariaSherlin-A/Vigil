/** Scene lengths at 60 fps. From the voice's word timings when public/v3/words.json exists, else provisional. */
import { SCENES, type Scene } from "./script";
import type { Word } from "./kit";

export const FPS = 60;
const PROVISIONAL: Record<Scene, number> = { problem: 22, vigil: 18, before: 30, trace: 14, after: 26, qnx: 24, tool: 20, close: 10 };
const PAD: Record<Scene, [number, number]> = { problem: [1.2, 0.8], vigil: [0.5, 0.8], before: [0.6, 1.0], trace: [0.5, 0.8], after: [0.5, 2.5], qnx: [0.5, 1.0], tool: [0.5, 0.8], close: [0.6, 3.4] };

export type Timed = { id: Scene; from: number; frames: number; words: Word[] };

export function timeline(voice: Partial<Record<Scene, { words: { text: string; start: number; end: number }[]; seconds: number }>> | null): Timed[] {
  let at = 0;
  return SCENES.map((id) => {
    const v = voice?.[id];
    const [pre, post] = PAD[id];
    const frames = Math.round((v ? pre + v.seconds + post : PROVISIONAL[id]) * FPS);
    const words = v ? v.words.map((w) => ({ text: w.text, from: Math.round((pre + w.start) * FPS), to: Math.round((pre + w.end) * FPS) })) : [];
    const t = { id, from: at, frames, words };
    at += frames;
    return t;
  });
}
