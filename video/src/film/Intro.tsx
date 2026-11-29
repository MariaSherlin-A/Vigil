/**
 * Scene 3, Vigil: the name, what it does in one line, the three claims, and the simulation stamp.
 */
import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, F, Grid, SimTag, clamp, easeOut, micro, rise, serif } from "./kit";
import { cue } from "./timing";

export function Intro() {
  const frame = useCurrentFrame();
  const name = cue("vigil", /^Vigil$/);
  const runs = cue("vigil", /^runs$/);
  const tests = cue("vigil", /^tests$/);
  const evidence = cue("vigil", /^evidence\.$/);
  const hw = cue("vigil", /^drives$/);
  const p = rise(frame, name - 6, 40);
  const sq = interpolate(frame, [name - 6, name + 50], [1.06, 1], { ...clamp, easing: easeOut });
  const claims = ["Timing", "Recovery", "Lock"];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Grid step={90} opacity={0.6} />
      <div style={{ position: "absolute", left: 150, top: 150 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28, opacity: rise(frame, name + 10, 20) }}>
          <span style={{ ...micro(C.good, 22), fontWeight: 600 }}>Ship-readiness evidence</span>
          <span style={{ width: 60, height: 1.5, background: C.ink, opacity: 0.35 }} />
          <span style={{ ...micro(C.ink, 22), fontWeight: 600 }}>QNX 8.0</span>
        </div>
        <div style={{ ...serif(300, C.ink), letterSpacing: "-0.04em", marginTop: 6, opacity: p, transform: `scale(${sq})`, transformOrigin: "0 60%" }}>Vigil</div>
        <div style={{ ...serif(50, C.muted), maxWidth: 1300, marginTop: 4, opacity: rise(frame, runs - 6, 26), transform: `translateY(${(1 - rise(frame, runs - 6, 26)) * 20}px)` }}>
          A simulated infusion pump on QNX, <span style={{ color: C.ink, fontStyle: "italic" }}>tested while it runs.</span>
        </div>
      </div>
      <div style={{ position: "absolute", left: 150, top: 690, display: "flex", gap: 22 }}>
        {claims.map((c, i) => {
          const q = rise(frame, tests + 8 + i * 9, 26);
          const kept = rise(frame, evidence - 4 + i * 6, 20);
          return (
            <div
              key={c}
              style={{
                width: 330,
                padding: "22px 26px",
                background: C.paper,
                border: `1px solid ${C.line}`,
                borderRadius: 10,
                opacity: q,
                transform: `translateY(${(1 - q) * 30}px)`,
              }}
            >
              <div style={{ ...micro(C.muted, 17) }}>Claim 0{i + 1}</div>
              <div style={{ ...serif(46, C.ink), marginTop: 6 }}>{c}</div>
              <div style={{ marginTop: 12, display: "inline-flex", ...micro(C.good, 15), fontWeight: 600, border: `1.5px solid ${C.good}`, borderRadius: 4, padding: "3px 9px", opacity: kept }}>
                ● Kept as evidence
              </div>
            </div>
          );
        })}
      </div>
      {(() => {
        const q = rise(frame, hw - 8, 24);
        return (
          <div style={{ position: "absolute", right: 150, top: 760, width: 520, opacity: q, transform: `translateY(${(1 - q) * 24}px)` }}>
            <SimTag size={22} />
            <div style={{ fontFamily: F.sans, fontSize: 27, lineHeight: 1.4, color: C.ink, marginTop: 22 }}>
              Drives no hardware. Doses no one.
              <br />
              <span style={{ color: C.muted }}>Not a medical device.</span>
            </div>
          </div>
        );
      })()}
    </AbsoluteFill>
  );
}
