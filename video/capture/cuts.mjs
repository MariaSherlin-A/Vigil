// Sets the idle cuts of a recorded run: every wait longer than 2 x hold between two printed chunks is
// cut down to `hold` seconds on each side, so each "running" line stays readable. The film shows every
// cut on screen ("N s of waiting cut"). Writes `cuts` ([clipFrom, clipTo] pairs, in clip time) into the file.
//   node video/capture/cuts.mjs video/public/rec/v3/run-after.json [hold=1.2]
import fs from 'node:fs';
const [file, holdArg] = process.argv.slice(2);
const hold = Number(holdArg ?? 1.2);
const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
const times = [...new Set(rec.chunks.map((c) => c[0]))];
const cuts = [];
for (let i = 1; i < times.length; i++) {
  const a = times[i - 1] + hold, b = times[i] - hold;
  if (b - a > 0.5) cuts.push([+a.toFixed(2), +b.toFixed(2)]);
}
rec.cuts = cuts;
fs.writeFileSync(file, JSON.stringify(rec, null, 1));
const kept = times.at(-1) - cuts.reduce((s, [a, b]) => s + b - a, 0);
console.log(`${cuts.length} cuts, ${times.at(-1).toFixed(1)} s -> ${kept.toFixed(1)} s shown until the last chunk`);
