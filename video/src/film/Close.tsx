/** Scene 10, the close: the three claims checked, the name, and the limits stated plainly. */
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, F, Grid, SimTag, micro, rise, serif } from "./kit";
import { cue } from "./timing";

export function Close() {
  const frame = useCurrentFrame();
  const words = [cue("close", /^Timing\.$/), cue("close", /^Recovery\.$/), cue("close", /^Lock\.$/)];
  const checked = cue("close", /^Checked$/);
  const name = cue("close", /^Vigil:$/);
  const out = rise(frame, name - 24, 24);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Grid step={90} opacity={0.6} />
      <div style={{ position: "absolute", left: 150, top: 230, opacity: 1 - out }}>
        <div style={{ display: "flex", gap: 70 }}>
          {["Timing.", "Recovery.", "Lock."].map((w, i) => {
            const q = rise(frame, words[i] - 4, 22);
            const tick = rise(frame, checked + i * 8, 18);
            return (
              <div key={w} style={{ opacity: q, transform: `translateY(${(1 - q) * 30}px)` }}>
                <div style={{ ...serif(130, C.ink) }}>{w}</div>
                <div style={{ marginTop: 18, display: "inline-flex", ...micro(C.good, 18), fontWeight: 600, border: `1.5px solid ${C.good}`, borderRadius: 4, padding: "4px 10px", opacity: tick }}>
                  ● Checked on the running system
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ ...serif(48, C.muted, true), marginTop: 70, opacity: rise(frame, cue("close", /^every$/) - 6, 24) }}>Every number traced to a capture.</div>
      </div>
      <AbsoluteFill style={{ justifyContent: "center", paddingLeft: 150, opacity: out }}>
        <div style={{ ...serif(280, C.ink), letterSpacing: "-0.04em" }}>Vigil</div>
        <div style={{ ...serif(84, C.good, true), marginTop: 6 }}>Proof, not promises.</div>
        <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 80, opacity: rise(frame, name + 70, 30) }}>
          <SimTag size={18} />
          <span style={{ fontFamily: F.sans, fontSize: 24, color: C.muted }}>
            Not a medical device. QNX 8.0 in QEMU on one laptop; the numbers are the app&apos;s own deadlines, not a QNX benchmark. Open source, MIT.
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
