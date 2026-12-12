/** Total length of the v3 film: from public/v3/voice.json when it exists (read at bundle time), else provisional. */
import { timeline } from "./timing";
let voice = null;
try { voice = require("../../public/v3/voice.json"); } catch { voice = null; }
const tl = timeline(voice);
export const V3_FRAMES = tl[tl.length - 1].from + tl[tl.length - 1].frames;
