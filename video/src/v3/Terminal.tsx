/**
 * A recorded terminal or serial console, replayed: the bytes logged by capture/vigil-run.mjs or
 * capture/qnx-console.py, shown up to clip time t. Handles what the CLI and the QNX shell send:
 * \r (back to the line start), ESC[K (clear the rest of the line), ESC[...m (colour), \b (back).
 * Nothing is typed in here: the text is the recording.
 */
import React from "react";
import { C, F } from "./kit";

export type Rec = { command?: string; chunks: [number, string][]; typed?: [number, string][]; exit?: number };
type Cell = { ch: string; style: string };

const SGR: Record<string, string> = { "31": C.dBad, "32": C.dGood, "33": "#E0A645" };

/** The screen as lines of styled cells, after every chunk that arrived by clip time t. */
export function screen(rec: Rec, t: number): Cell[][] {
  const lines: Cell[][] = [[]];
  let row = 0, col = 0, style = "";
  const text = rec.chunks.filter((c) => c[0] <= t).map((c) => c[1]).join("");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\x1b") {
      const m = /^\x1b\[([0-9;?]*)([A-Za-z])/.exec(text.slice(i, i + 16));
      if (m) {
        if (m[2] === "m") {
          const codes = m[1].split(";");
          style = codes.includes("0") || m[1] === "" ? "" : (codes.map((c) => SGR[c]).find(Boolean) ?? style) + (codes.includes("1") ? "|b" : "");
        } else if (m[2] === "K") {
          lines[row].length = col;
        } else if (m[2] === "J" || m[2] === "H") {
          if (m[2] === "J") { lines.length = 0; lines.push([]); row = 0; col = 0; }
        }
        i += m[0].length - 1;
      }
      continue;
    }
    if (ch === "\r") { col = 0; continue; }
    if (ch === "\n") { row++; col = 0; if (!lines[row]) lines[row] = []; continue; }
    if (ch === "\b") { col = Math.max(0, col - 1); continue; }
    if (ch < " " && ch !== "\t") continue;
    lines[row][col] = { ch: ch === "\t" ? "  " : ch, style };
    col++;
  }
  return lines;
}

/** Last `rows` lines of the screen, drawn in a dark terminal window with a title bar. */
/** Columns that fit a TermView of this width and font size (JetBrains Mono advances 0.6 em). */
export const colsFor = (width: number, size: number) => Math.floor((width - 52) / (size * 0.6));

/** Long lines wrap at `cols`, continued under a 4-space indent, as a terminal of that width would show them. */
function wrap(lines: Cell[][], cols: number): Cell[][] {
  const out: Cell[][] = [];
  const pad: Cell[] = [..."    "].map((ch) => ({ ch, style: "" }));
  for (const l of lines) {
    if (l.length <= cols) { out.push(l); continue; }
    out.push(l.slice(0, cols));
    for (let i = cols; i < l.length; i += cols - 4) out.push([...pad, ...l.slice(i, i + cols - 4)]);
  }
  return out;
}

/** The rows a TermView shows at time t: the prompt line first, wrapped, trailing blank rows dropped, the last `rows`. */
export function visible(rec: Rec, t: number, rows: number, prompt?: string, cols = 1000) {
  let lines = screen(rec, t);
  if (prompt) lines = [[...prompt].map((ch) => ({ ch, style: "dim" })), ...lines];
  lines = wrap(lines, cols);
  while (lines.length > 1 && lines[lines.length - 1].length === 0 && lines.length > rows) lines.pop();
  return lines.slice(-rows);
}

export function TermView({ rec, t, title, rows = 18, size = 22, width = 1640, cursor = true, prompt }: {
  rec: Rec; t: number; title: string; rows?: number; size?: number; width?: number; cursor?: boolean; prompt?: string;
}) {
  const shown = visible(rec, t, rows, prompt, colsFor(width, size));
  const blink = Math.floor(t * 2) % 2 === 0;
  return <div style={{ width, background: "#0B0B0A", borderRadius: 22, border: `1px solid ${C.dLine}`, boxShadow: "0 40px 90px -30px #000c", overflow: "hidden" }}>
    <div style={{ height: 50, display: "flex", alignItems: "center", gap: 9, padding: "0 20px", borderBottom: `1px solid ${C.dLine}`, background: "#151514" }}>
      {["#3a3a38", "#3a3a38", "#3a3a38"].map((c, i) => <i key={i} style={{ width: 13, height: 13, borderRadius: 7, background: c }} />)}
      <span style={{ fontFamily: F.mono, fontSize: 17, color: C.dMuted, marginLeft: 14 }}>{title}</span>
    </div>
    <div style={{ padding: "18px 26px 22px", fontFamily: F.mono, fontSize: size, lineHeight: 1.55, color: "#DAD7D0", whiteSpace: "pre", overflow: "hidden", minHeight: rows * size * 1.55 + 40 }}>
      {shown.map((l, r) => <div key={r} style={{ minHeight: size * 1.55 }}>
        {runs(l).map((s, k) => <span key={k} style={{ color: s.style === "dim" ? "#8D8A83" : s.style.split("|")[0] || undefined, fontWeight: s.style.includes("|b") ? 700 : 400 }}>{s.text}</span>)}
        {cursor && r === shown.length - 1 && blink && <span style={{ display: "inline-block", width: size * 0.55, height: size * 1.05, background: "#DAD7D0", verticalAlign: "-0.18em" }} />}
      </div>)}
    </div>
  </div>;
}

function runs(l: Cell[]) {
  const out: { text: string; style: string }[] = [];
  for (const c of l) {
    const cell = c ?? { ch: " ", style: "" };
    const last = out[out.length - 1];
    if (last && last.style === cell.style) last.text += cell.ch; else out.push({ text: cell.ch, style: cell.style });
  }
  return out;
}

/** Clip time for a scene frame: real pace, with idle stretches cut. cuts: [clipFrom, clipTo] pairs skipped. */
export function warp(sceneSec: number, start: number, cuts: [number, number][] = []): number {
  let t = start + sceneSec;
  for (const [a, b] of cuts) if (t >= a) t += b - a;
  return t;
}
