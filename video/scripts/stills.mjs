// Renders chosen frames of the film as PNG stills, from one bundle (for review before a full render).
//   node scripts/stills.mjs out/stills 500 900 1700 ...
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const [dir, ...frames] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const serveUrl = await bundle({ entryPoint: resolve("src/index.ts") });
const props = process.env.CLEAN ? { clean: true } : {};
const composition = await selectComposition({ serveUrl, id: process.env.COMP || "Film", inputProps: props });
for (const f of frames) {
  const output = join(dir, `f${String(f).padStart(5, "0")}.png`);
  await renderStill({ serveUrl, composition, frame: Number(f), output, inputProps: props, chromiumOptions: { gl: "angle" } });
  console.log(output);
}
