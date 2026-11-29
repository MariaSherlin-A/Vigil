/**
 * The Vigil demo film: ten scenes. The problem, the risks, the intro and the close are drawn in code;
 * the console is a replay of a recorded QNX serial session; everything else is the dashboard, recorded
 * live from the QNX target or replaying the real captures. `clean: true` (input props) renders without subtitles.
 *
 * Callout boxes and clicks come from public/rec/<shot>.json, logged from the page while it was recorded.
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, getInputProps, interpolate, staticFile } from "remotion";
import { Close } from "./Close";
import { Codelab } from "./Codelab";
import { Console } from "./Console";
import { Intro } from "./Intro";
import { C, Grain, Subtitles, Sweep, useFonts } from "./kit";
import { Problem } from "./Problem";
import { Risks } from "./Risks";
import { SiteScene, type Mark } from "./SiteScene";
import { FPS, TIMELINE, TOTAL, cue, type SceneTiming } from "./timing";
import type { FilmScene } from "./script";
import liveLog from "../../public/rec/live.json";
import evidenceLog from "../../public/rec/evidence.json";
import policyLog from "../../public/rec/policy.json";
import lockLog from "../../public/rec/lock.json";

const CLEAN = Boolean((getInputProps() as { clean?: boolean }).clean);
const sec = (s: number) => Math.round(s * FPS);

type Box = [number, number, number, number];
type Ev = { t: number; mark?: string; click?: string; box: Box | null };

/** A logged box by name (the n-th time it was logged), and the clip time of a logged click. */
function from(log: { events: Ev[]; offset?: number }) {
  const off = log.offset ?? 0;
  return {
    box(name: string, nth = 0): Box {
      const e = log.events.filter((x) => x.mark === name || x.click === name)[nth];
      if (!e?.box) throw new Error(`no box ${name}`);
      return e.box;
    },
    /** Seconds into the recording at which this click happened. */
    at(name: string, nth = 0): number {
      const e = log.events.filter((x) => x.click === name)[nth];
      return e.t - off;
    },
  };
}
const live = from(liveLog as never);
const ev = from(evidenceLog as never);
const pol = from(policyLog as never);
const lk = from(lockLog as never);
const LEN = { live: liveLog.seconds, evidence: evidenceLog.seconds, policy: policyLog.seconds, lock: lockLog.seconds };

/** The left half of a box (the "No policy" table inside the two lock tables). */
const leftHalf = (b: Box): Box => [b[0], b[1], Math.round(b[2] / 2) - 12, b[3]];

function TimingScene() {
  const clickLoad = cue("timing", /^load$/);
  const nearly = cue("timing", /^nearly$/);
  // clip times of the clicks, so each lands on the word that names it
  const t0 = live.at("Start load") - clickLoad / FPS;
  const seg1 = nearly - 6;
  const raiseAt = seg1 + Math.round((live.at("Pump above load") - 21.0) * FPS);
  const resetAt = raiseAt + Math.round((live.at("Reset counters") - live.at("Pump above load")) * FPS);
  const zero = cue("timing", /^zero\.$/);
  const end = TIMELINE.find((s) => s.id === "timing")!.frames;
  const marks: Mark[] = [
    { at: clickLoad - 10, until: clickLoad + 160, box: live.box("Start load"), label: "Load above the pump", tone: "bad" },
    { at: cue("timing", /^slipping:$/), until: seg1 - 4, box: live.box("chart"), label: "Every dose tick, live · past the 100 ms deadline", tone: "bad", tagSide: "bottom" },
    { at: nearly, until: raiseAt - 20, box: live.box("misses", 1), label: "Missed deadlines, counted on QNX", tone: "bad", tagSide: "bottom" },
    { at: raiseAt - 10, until: resetAt + 90, box: live.box("Pump above load"), label: "Pump raised to priority 24", tone: "good" },
    { at: zero - 30, until: end, box: live.box("misses", 2), label: "0 misses · same load still running", tone: "good", tagSide: "bottom" },
  ];
  return (
    <SiteScene
      n="02"
      chapter="Timing"
      title={[{ text: "Who runs" }, { text: "first?", accent: true }]}
      note="Live from the QNX target"
      segments={[
        { from: 0, clip: "live", t: t0, len: LEN.live },
        { from: seg1, clip: "live", t: 21.0, len: LEN.live },
      ]}
      zooms={[{ at: cue("timing", /^slipping:$/) - 10, until: seg1 - 30, x: 700, y: 560, scale: 1.1 }]}
      marks={marks}
      clicks={[
        { at: clickLoad, box: live.box("Start load") },
        { at: raiseAt, box: live.box("Pump above load") },
        { at: resetAt, box: live.box("Reset counters") },
      ]}
    />
  );
}

function EvidenceScene() {
  const cut = sec(7.8);
  const run0 = cut + Math.round((ev.at("Run 0") - 7.3) * FPS);
  const end = TIMELINE.find((s) => s.id === "evidence")!.frames;
  return (
    <SiteScene
      n="02"
      chapter="Timing · evidence"
      title={[{ text: "Every run," }, { text: "on record.", accent: true }]}
      titleFrames={60}
      note="Replay of captured runs · docs/evidence"
      segments={[
        { from: 0, clip: "evidence", t: 0.6, len: LEN.evidence },
        { from: cut, clip: "evidence", t: 7.3, len: LEN.evidence },
      ]}
      marks={[
        { at: cue("evidence", /^Across$/) + 10, until: cue("evidence", /^fell$/) - 4, box: ev.box("chart1"), label: "Every dose tick of a captured run", tone: "info", tagSide: "bottom" },
        { at: cue("evidence", /^fell$/), until: cut - 6, box: ev.box("facts1"), label: "Run 1 · 187 misses → 0", tone: "good", tagSide: "bottom" },
        { at: run0 + 14, until: end, box: ev.box("facts1run0"), label: "Run 0 · still 3 · reported", tone: "amber", tagSide: "bottom" },
        { at: run0 + 40, until: end, box: ev.box("caption1"), label: "Cause not tested · said so", tone: "amber", tagSide: "top" },
      ]}
      clicks={[{ at: run0, box: ev.box("Run 0") }]}
    />
  );
}

function RecoveryScene() {
  const kill = cue("recovery", /^kill$/) + 4;
  const t0 = live.at("Crash the sensor") - kill / FPS;
  const second = kill + Math.round((live.at("Crash the sensor", 1) - live.at("Crash the sensor")) * FPS);
  const end = TIMELINE.find((s) => s.id === "recovery")!.frames;
  return (
    <SiteScene
      n="03"
      chapter="Recovery"
      title={[{ text: "Kill the" }, { text: "driver.", accent: true }]}
      note="Live from the QNX target"
      segments={[{ from: 0, clip: "live", t: t0, len: LEN.live }]}
      marks={[
        { at: kill - 14, until: kill + 150, box: live.box("Crash the sensor"), label: "SIGKILL flow_sensor", tone: "bad" },
        { at: cue("recovery", /^back$/) - 6, until: cue("recovery", /^The$/, 20) - 4, box: live.box("recovery", 2), label: "Death to restart, measured on QNX", tone: "good", tagSide: "bottom" },
        { at: cue("recovery", /^The$/, 20), until: end, box: live.box("misses", 3), label: "0 missed doses", tone: "good", tagSide: "bottom" },
      ]}
      zooms={[{ at: cue("recovery", /^back$/) - 20, until: end - 40, x: 960, y: 210, scale: 1.12 }]}
      clicks={[
        { at: kill, box: live.box("Crash the sensor") },
        { at: second, box: live.box("Crash the sensor", 1) },
      ]}
    />
  );
}

function LockScene() {
  const withAt = cue("lock", /^With$/) - 8;
  const runtime = cue("lock", /^runtime$/) - 20;
  const end = TIMELINE.find((s) => s.id === "lock")!.frames;
  const lockT = 3.2;
  const tableAt = runtime + Math.round((lockLog.events.find((e) => e.mark === "locktable")!.t - lockLog.offset - lockT) * FPS);
  return (
    <SiteScene
      n="04"
      chapter="Lock"
      title={[{ text: "Hands off" }, { text: "the pump.", accent: true }]}
      note="Recorded policy · captures · live target"
      segments={[
        { from: 0, clip: "policy", t: 0, len: LEN.policy },
        { from: withAt, clip: "evidence", t: 22.4, len: LEN.evidence },
        { from: runtime, clip: "lock", t: lockT, len: LEN.lock },
      ]}
      marks={[
        { at: cue("lock", /^recorded$/), until: withAt - 6, box: pol.box("ward2"), label: "ward_sync_t · only what it used", tone: "info" },
        { at: cue("lock", /^signal$/) - 20, until: cue("lock", /^All$/) - 4, box: leftHalf(ev.box("locks")), label: "No policy · allowed until lockdown", tone: "bad", tagSide: "top" },
        { at: cue("lock", /^All$/) - 4, until: runtime - 4, box: ev.box("lockPolicy"), label: "Recorded policy · denied, no lock needed", tone: "good", tagSide: "top" },
        { at: tableAt + 30, until: end, box: lk.box("locktable"), label: "Runtime lock, live · allowed, then denied", tone: "info", tagSide: "top" },
      ]}
    />
  );
}

function SceneBody({ id }: { id: FilmScene }) {
  switch (id) {
    case "problem":
      return <Problem />;
    case "risks":
      return <Risks />;
    case "vigil":
      return <Intro />;
    case "console":
      return <Console />;
    case "timing":
      return <TimingScene />;
    case "evidence":
      return <EvidenceScene />;
    case "recovery":
      return <RecoveryScene />;
    case "lock":
      return <LockScene />;
    case "codelab":
      return <Codelab />;
    case "close":
      return <Close />;
  }
}

/** Music volume: full between lines, down under the voice, with short fades. */
function musicVolume(f: number): number {
  let v = 1;
  for (const s of TIMELINE) {
    const a = s.start + s.lead - 8;
    const b = s.start + s.frames - Math.round(0.25 * FPS);
    if (f < a - 12 || f > b + 18) continue;
    const edge = Math.min(1, (f - (a - 12)) / 12, (b + 18 - f) / 18);
    v = Math.min(v, 1 - 0.7 * Math.max(0, edge));
  }
  return v;
}

const DARK = new Set<FilmScene>(["problem", "risks"]);

export const Film: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {TIMELINE.map((s: SceneTiming) => (
        <Sequence key={s.id} from={s.start} durationInFrames={s.frames} name={s.id}>
          <SceneBody id={s.id} />
          <Sequence from={s.lead} name="voice">
            <Audio src={staticFile(`audio/${s.file}`)} />
          </Sequence>
          {CLEAN ? null : <Subtitles words={s.words} />}
        </Sequence>
      ))}
      {TIMELINE.map((s) =>
        s.start > 0 ? (
          <Sequence key={`sw-${s.id}`} from={s.start - 14} durationInFrames={30} name={`cut-${s.id}`}>
            <Sweep color={DARK.has(s.id) ? C.nPaper : s.id === "vigil" ? C.good : C.ink} />
          </Sequence>
        ) : null,
      )}
      <Audio src={staticFile("music/film-score.wav")} volume={(f) => interpolate(musicVolume(f), [0, 1], [0, 0.85])} />
      <Grain />
    </AbsoluteFill>
  );
};

export const FILM_FRAMES = TOTAL;
