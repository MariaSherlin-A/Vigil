/**
 * The v3 film's narration, one line per scene (docs/video/SCRIPT.md). Numbers in these lines are
 * filled from the recordings in public/rec (run-before.json / run-after.json): see numbers.ts.
 */
export const SCENES = ["problem", "vigil", "before", "trace", "after", "qnx", "tool", "close"] as const;
export type Scene = (typeof SCENES)[number];
