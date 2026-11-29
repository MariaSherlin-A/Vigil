/**
 * Scene 9, the codelab: the heart of docs/codelab/deadline.c, and its three real runs on the target
 * (copied from docs/codelab/README.md): no load, a busy neighbour above it, and the fix.
 */
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, F, micro, rise, serif } from "./kit";
import { cue } from "./timing";

const CODE: [string, string][] = [
  ["c", "/* a timer that sends a pulse every period */"],
  ["", "SIGEV_PULSE_INIT(&ev, coid, task_prio, PULSE_TICK, 0);"],
  ["", "timer_create(CLOCK_MONOTONIC, &ev, &timer);"],
  ["", ""],
  ["c", "/* wake, and measure how late we are */"],
  ["", "MsgReceivePulse(chid, &p, sizeof(p), NULL);"],
  ["", "uint64_t now = ClockCycles(), due = start + n * period;"],
  ["", "if (now > due + period) misses++;"],
  ["", ""],
  ["c", "/* one number decides who runs */"],
  ["k", "pthread_setschedparam(t, SCHED_FIFO, &sp);"],
];

const RUNS = [
  { cmd: "deadline -s 10", out: ["period 100 ms, task prio 12, load prio 0 x 0:", "0 misses in 100 ticks, worst 3599 us late"], tone: C.nInk },
  { cmd: "deadline -r 12 -l 18 -s 10", out: ["period 100 ms, task prio 12, load prio 18 x 2:", "15 misses in 100 ticks, worst 127888 us late"], tone: C.nBad },
  { cmd: "deadline -r 24 -l 18 -s 10", out: ["period 100 ms, task prio 24, load prio 18 x 2:", "0 misses in 100 ticks, worst 3171 us late"], tone: C.nGood },
];

export function Codelab() {
  const frame = useCurrentFrame();
  const at = [cue("codelab", /^build$/), cue("codelab", /^fifteen$/) - 20, cue("codelab", /^one$/, 15) - 10];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <div style={{ position: "absolute", left: 136, top: 34, display: "flex", alignItems: "center", gap: 16, opacity: rise(frame, 4, 20) }}>
        <span style={{ ...micro(C.good, 20), fontWeight: 600 }}>05</span>
        <span style={{ width: 54, height: 1.5, background: C.ink, opacity: 0.4 }} />
        <span style={{ ...micro(C.ink, 20), fontWeight: 600 }}>Codelab</span>
      </div>
      <div style={{ position: "absolute", left: 136, top: 110, opacity: rise(frame, 0, 26) }}>
        <div style={{ ...serif(78, C.ink) }}>
          Catch a missed deadline <span style={{ fontStyle: "italic", color: C.good }}>on QNX.</span>
        </div>
        <div style={{ ...micro(C.muted, 19), marginTop: 16 }}>docs/codelab · about 45 minutes · beginner in QNX, some C</div>
      </div>
      <div style={{ position: "absolute", left: 136, top: 330, width: 790, height: 640, background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "26px 30px", opacity: rise(frame, 10, 26) }}>
        <div style={{ ...micro(C.muted, 16), marginBottom: 18 }}>deadline.c</div>
        {CODE.map(([k, l], i) => {
          const q = rise(frame, 18 + i * 4, 16);
          const hot = k === "k" && frame >= at[2];
          return (
            <div key={i} style={{ fontFamily: F.mono, fontSize: 19.5, lineHeight: "44px", whiteSpace: "pre", opacity: q, color: k === "c" ? C.muted : C.ink, background: hot ? `${C.good}1f` : "transparent", margin: "0 -10px", padding: "0 10px", borderRadius: 4 }}>
              {l || " "}
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 960, top: 330, width: 830, height: 640, background: "#101211", borderRadius: 10, padding: "22px 28px", opacity: rise(frame, 16, 26), boxShadow: "0 30px 80px rgba(29,31,30,0.22)" }}>
        <div style={{ ...micro(C.nMuted, 15), marginBottom: 18 }}>on the QNX target · runs from the codelab</div>
        {RUNS.map((r, i) => {
          const q = rise(frame, at[i], 14);
          const typed = Math.max(0, Math.min(r.cmd.length, Math.floor((frame - at[i]) / 1.6)));
          const outQ = rise(frame, at[i] + r.cmd.length * 1.6 + 8, 12);
          return (
            <div key={i} style={{ fontFamily: F.mono, fontSize: 20.5, lineHeight: "34px", marginBottom: 26, opacity: q }}>
              <div style={{ color: C.nGood, whiteSpace: "pre" }}>
                #{" "}
                <span style={{ color: C.nInk }}>
                  {r.cmd.slice(0, typed).split(" ").map((w, j) => (
                    <span key={j} style={{ background: i === 2 && w === "24" ? `${C.nGood}44` : "transparent", borderRadius: 3 }}>
                      {w}
                      {j < r.cmd.slice(0, typed).split(" ").length - 1 ? " " : ""}
                    </span>
                  ))}
                </span>
              </div>
              <div style={{ opacity: outQ, color: C.nMuted, whiteSpace: "pre" }}>{r.out[0]}</div>
              <div style={{ opacity: outQ, color: r.tone, whiteSpace: "pre", fontWeight: 500 }}>{r.out[1]}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}
