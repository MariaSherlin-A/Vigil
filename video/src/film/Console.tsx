/**
 * Scene 4, the system: the real QNX serial console, replayed from capture/console.py's log at the pace
 * it happened (one idle gap before the second command is cut), with the five programs named alongside.
 */
import React from "react";
import { AbsoluteFill, staticFile, useCurrentFrame, continueRender, delayRender } from "remotion";
import { C, F, micro, rise, serif } from "./kit";
import { FPS, cue } from "./timing";

type Log = { chunks: [number, string][] };

function useLog(): Log | null {
  const [log, setLog] = React.useState<Log | null>(null);
  const [h] = React.useState(() => delayRender("console log"));
  React.useEffect(() => {
    fetch(staticFile("rec/console.json"))
      .then((r) => r.json())
      .then((j) => {
        setLog(j);
        continueRender(h);
      });
  }, [h]);
  return log;
}

const clean = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/\r/g, "");

/** Scene seconds → console seconds: real pace, with the idle wait before the second command cut out. */
const warp = (s: number) => (s < 9.6 ? s + 2.0 : s + 7.0);

const PROGRAMS = [
  { name: "dose_ctl", role: "the dosing loop", api: "timer_create pulse · ClockCycles", cue: /^dosing$/ },
  { name: "flow_sensor", role: "the sensor driver", api: "resource manager · /dev/flow", cue: /^sensor$/ },
  { name: "guardian", role: "watches the driver", api: "posix_spawn · waitpid", cue: /^guardian$/ },
  { name: "ward_sync", role: "background sync task", api: "SCHED_FIFO load · procmgr_ability", cue: /^background$/ },
  { name: "agent", role: "streams to the dashboard", api: "/proc · MsgSend · TCP 5050", cue: /^agent$/ },
];

export function Console() {
  const frame = useCurrentFrame();
  const log = useLog();
  const s = frame / FPS;
  const c = warp(s);
  let text = "";
  if (log) for (const [t, chunk] of log.chunks) if (t <= c) text += chunk;
  const lines = clean(text).split("\n");
  const shown = lines.slice(-24);
  const lit = PROGRAMS.map((p) => frame >= cue("console", p.cue));
  const current = PROGRAMS.findIndex((p, i) => lit[i] && (i === PROGRAMS.length - 1 || !lit[i + 1]));
  const enter = rise(frame, 0, 30);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <div style={{ position: "absolute", left: 136, top: 34, display: "flex", alignItems: "center", gap: 16, opacity: rise(frame, 4, 20) }}>
        <span style={{ ...micro(C.good, 20), fontWeight: 600 }}>01</span>
        <span style={{ width: 54, height: 1.5, background: C.ink, opacity: 0.4 }} />
        <span style={{ ...micro(C.ink, 20), fontWeight: 600 }}>The system under test</span>
      </div>
      <div
        style={{
          position: "absolute",
          left: 136,
          top: 92,
          width: 1110,
          height: 900,
          background: "#101211",
          borderRadius: 10,
          boxShadow: "0 30px 80px rgba(29,31,30,0.25)",
          overflow: "hidden",
          opacity: enter,
          transform: `translateY(${(1 - enter) * 30}px)`,
        }}
      >
        <div style={{ height: 50, borderBottom: `1px solid ${C.nLine}`, display: "flex", alignItems: "center", padding: "0 22px", gap: 14 }}>
          <span style={{ width: 9, height: 9, borderRadius: 5, background: C.nGood }} />
          <span style={{ ...micro(C.nInk, 16), fontWeight: 500 }}>QNX 8.0 · serial console · QEMU x86_64</span>
          <span style={{ marginLeft: "auto", ...micro(C.nMuted, 15) }}>recorded session · real time</span>
        </div>
        <div style={{ padding: "18px 26px", fontFamily: F.mono, fontSize: 21, lineHeight: "33px", color: C.nInk, whiteSpace: "pre" }}>
          {shown.map((l, i) => {
            const prog = PROGRAMS.findIndex((p) => l.includes(p.name));
            const hot = prog >= 0 && prog === current;
            const vigil = /SIMULATION|Starting Vigil/.test(l);
            const last = i === shown.length - 1;
            return (
              <div key={i} style={{ background: hot ? `${C.nGood}2e` : "transparent", margin: "0 -12px", padding: "0 12px", borderRadius: 4, color: hot ? "#ffffff" : vigil ? C.nInk : l.startsWith("#") ? C.nGood : C.nMuted, overflow: "hidden" }}>
                {l || " "}
                {last && Math.floor(frame / 30) % 2 === 0 ? <span style={{ background: C.nInk, color: C.nBg }}> </span> : null}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ position: "absolute", left: 1290, top: 92, width: 494 }}>
        <div style={{ ...serif(46, C.ink), marginBottom: 20, opacity: rise(frame, 6, 24) }}>
          Five programs, <span style={{ fontStyle: "italic", color: C.good }}>on QNX.</span>
        </div>
        {PROGRAMS.map((p, i) => {
          const q = rise(frame, cue("console", p.cue) - 6, 18);
          const on = i === current;
          return (
            <div
              key={p.name}
              style={{
                height: 140,
                marginBottom: 14,
                borderRadius: 10,
                padding: "18px 22px",
                background: C.paper,
                border: `1.5px solid ${on ? C.good : C.line}`,
                opacity: 0.35 + 0.65 * q,
                transform: `translateX(${(1 - q) * 16}px)`,
                boxShadow: on ? "0 12px 30px rgba(31,122,85,0.16)" : "none",
              }}
            >
              <div style={{ fontFamily: F.mono, fontWeight: 600, fontSize: 25, color: C.ink }}>{p.name}</div>
              <div style={{ fontFamily: F.sans, fontSize: 22, color: C.muted, marginTop: 4 }}>{p.role}</div>
              <div style={{ ...micro(on ? C.good : C.muted, 15), marginTop: 12, letterSpacing: "0.04em", textTransform: "none" }}>{p.api}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}
