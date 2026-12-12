"""
Voices the v3 film's narration (src/v3/lines.json) with Edge's neural voice "Andrew" and records
when each word is spoken, for the word-lit subtitles. Numbers are filled from the recorded runs'
reports, so the voice says exactly what the screen shows:
  docs/evidence/film/before/report.json   (scene "before")
  docs/evidence/selftest/before/report.json (scene "trace": the website replays that stored trace)

    python scripts/voice-v3.py              (from video/)

Writes public/v3/vNN-<scene>.wav (48 kHz mono, -16 LUFS) and public/v3/voice.json:
{ scene: { file, seconds, words: [{text, start, end}] }, nums: {...callout labels} }.
"""
import asyncio, json, pathlib, re, subprocess, tempfile
import edge_tts

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = ROOT.parent
VOICE = "en-US-AndrewMultilingualNeural"
ORDER = ["problem", "vigil", "before", "trace", "after", "qnx", "tool", "close"]
SAY = [("QNX's", "Q N X's"), ("QNX", "Q N X"), ("8.0", "eight point oh"), ("CI.", "C I."), ("ten-millisecond", "ten millisecond")]
WORDS = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine"}


def nums() -> dict:
    before = json.loads((REPO / "docs/evidence/film/before/report.json").read_text(encoding="utf8"))
    stored = json.loads((REPO / "docs/evidence/selftest/before/report.json").read_text(encoding="utf8"))
    res = {r["attack"]: r for r in before["results"]}
    m = re.search(r"(\d+) of (\d+) deadlines missed", res["hang"]["key"])
    e = re.search(r"(\d+) of (\d+) rights", res["escape"]["key"])
    w = re.search(r"worst lateness (\d+) us", next(r for r in stored["results"] if r["attack"] == "hang")["key"])
    worst = int(w.group(1)) / 1e6
    n = {"hang_missed": m.group(1), "hang_total": m.group(2), "escaped": e.group(1),
         "findings": WORDS.get(before["summary"]["failed"], str(before["summary"]["failed"])).capitalize(),
         "worst_s": WORDS[round(worst)] if abs(worst - round(worst)) < 0.15 else f"{worst:.1f}"}
    labels = {"hang": f"hang: {m.group(1)} of {m.group(2)} deadlines missed",
              "escape": f"escape: {e.group(1)} of {e.group(2)} rights it was never given",
              "exit": f"{before['summary']['failed']} findings · exit {before['summary']['exit_code']}",
              # as the website words it: lateness plus one 100 ms period
              "worst": f"slowest step finished after {worst + 0.1:.2f} s · deadline 100 ms"}
    assert before["summary"]["exit_code"] == 1, "the before run must end with exit 1"
    return n, labels


def spoken(text: str) -> str:
    for a, b in SAY:
        text = text.replace(a, b)
    return text


def seconds(path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


async def voice(text: str, mp3: pathlib.Path) -> list:
    words = []
    com = edge_tts.Communicate(spoken(text), VOICE, rate="-4%", pitch="-2Hz", boundary="WordBoundary")
    with open(mp3, "wb") as f:
        async for chunk in com.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                s = chunk["offset"] / 1e7
                words.append([chunk["text"], round(s, 3), round(s + chunk["duration"] / 1e7, 3)])
    return words


def to_written(text: str, spoken_words: list) -> list:
    out, j = [], 0
    for w in text.split():
        parts = len(spoken(w).split())
        g = spoken_words[j:j + parts] or spoken_words[-1:]
        out.append({"text": w, "start": g[0][1], "end": g[-1][2]})
        j += parts
    return out


async def main():
    n, labels = nums()
    lines = json.loads((ROOT / "src/v3/lines.json").read_text(encoding="utf8"))
    outdir = ROOT / "public" / "v3"
    outdir.mkdir(parents=True, exist_ok=True)
    result = {"nums": labels}
    with tempfile.TemporaryDirectory() as tmp:
        for i, key in enumerate(ORDER, 1):
            text = lines[key].format(**n)
            mp3 = pathlib.Path(tmp) / f"{key}.mp3"
            for attempt in range(4):
                try:
                    words = await voice(text, mp3)
                    break
                except Exception:
                    if attempt == 3:
                        raise
                    await asyncio.sleep(2)
            wav = outdir / f"v{i:02d}-{key}.wav"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(mp3), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-ac", "1", str(wav)], check=True)
            result[key] = {"file": wav.name, "seconds": round(seconds(wav), 3), "text": text, "words": to_written(text, words)}
            print(f"{key:8s} {result[key]['seconds']:6.2f} s  {text[:70]}")
    (outdir / "voice.json").write_text(json.dumps(result, indent=1), encoding="utf8")
    print("total voice", round(sum(result[k]["seconds"] for k in ORDER), 1), "s")


asyncio.run(main())
