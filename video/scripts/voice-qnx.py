"""Timing for the 'Building on QNX 8.0' video (src/voice).

  python scripts/voice-qnx.py --estimate          timings from word counts (for stills, before the voice exists)
  python scripts/voice-qnx.py voice/maria.m4a     Maria's recording: Whisper finds each script line, keeps the
                                                  LAST take of every line, cuts the audio to those takes and
                                                  writes public/voice/voice.wav + src/voice/timing.json

The spoken text on screen is always the script's wording; Whisper only supplies the times.
"""
import json, os, re, subprocess, sys
from difflib import SequenceMatcher

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_JSON = os.path.join(ROOT, 'src', 'voice', 'timing.json')
OUT_WAV = os.path.join(ROOT, 'public', 'voice', 'voice.wav')

LINES = [
    "What happens when the AI inside a robot goes wrong? I wanted to find out, so I built Vigil on QNX 8.0.",
    "I'm Maria, building solo with no board: QNX runs in QEMU on my laptop.",
    "In Vigil, the AI attacks the robot arm's safety loop: it hogs the processor, crashes the sensor, tries to take over.",
    "QNX held. After one priority change, the arm missed zero steps in four runs, and every takeover was blocked.",
    "The best part? I didn't write that security policy. QNX's secpolgenerate watched my system and wrote it for me.",
    "Next: a real neural network on the arm, and Vigil as a tool any QNX developer can point at their own system.",
    "QNX 8.0 let one person test a robot like a safety team would. Thank you.",
]
LEAD, GAP, TAIL = 0.8, 0.45, 2.2
GAP_AFTER = {0: 1.3}   # hold the title card after the first line   # seconds: before the first line, between lines, after the last

def norm(w):
    w = w.lower().replace('8.0', 'eight').replace('qnx', 'q n x')
    return re.sub(r"[^a-z0-9']", '', w)

def toks(text):
    out = []
    for w in text.split():
        out += [t for t in norm(w).split() if t] or []
    return out

def estimate():
    t, lines = LEAD, []
    for text in LINES:
        words = text.split()
        dur = len(words) / 2.45
        step = dur / len(words)
        lines.append({'text': text, 'start': round(t, 3), 'end': round(t + dur, 3),
                      'words': [[w, round(t + i * step, 3), round(t + (i + 1) * step, 3)] for i, w in enumerate(words)]})
        t += dur + GAP_AFTER.get(len(lines) - 1, GAP)
    return lines, t - GAP + TAIL

def whisper_words(path):
    import whisper
    model = whisper.load_model('small')
    res = model.transcribe(path, word_timestamps=True, language='en',
                           initial_prompt='QNX, QEMU, Vigil, secpolgenerate, Maria')
    words = []
    for seg in res['segments']:
        for w in seg.get('words', []):
            words.append((w['word'].strip(), w['start'], w['end']))
    return words

def best_window(line_toks, tw):
    """Return (i, j) of the transcript window that best matches the line; ties go to the LATER take."""
    tnorm = [norm(w[0]) for w in tw]
    L, best = len(line_toks), (0.0, 0, 0)
    for i in range(len(tw)):
        for n in range(max(1, L - 4), L + 5):
            j = min(len(tw), i + n)
            r = SequenceMatcher(None, line_toks, [t for t in tnorm[i:j] if t]).ratio()
            if r > best[0] + 0.03 or (r >= best[0] - 0.03 and i > best[1] and r >= 0.75):
                best = (r, i, j) if r > best[0] - 0.03 else best
    return best

def from_audio(path):
    tw = whisper_words(path)
    print('whisper:', ' '.join(w[0] for w in tw))
    segs = []
    for text in LINES:
        r, i, j = best_window(toks(text), tw)
        print(f'{r:.2f}  {text[:60]}  ->  {" ".join(w[0] for w in tw[i:j])}')
        if r < 0.6:
            sys.exit(f'line not found clearly in the recording: {text}')
        segs.append((text, tw[i:j]))
    # Cut each chosen take out of the recording and join them with fixed gaps.
    parts, t, lines = [], LEAD, []
    tmp = os.path.join(ROOT, 'public', 'voice', 'parts')
    os.makedirs(tmp, exist_ok=True)
    for k, (text, ws) in enumerate(segs):
        a, b = max(0.0, ws[0][1] - 0.12), ws[-1][2] + 0.22
        part = os.path.join(tmp, f'line{k + 1}.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-i', path,
                        '-ac', '1', '-ar', '48000', part], check=True)
        parts.append((part, t))
        # Script words get times from the matching Whisper words; the rest are interpolated.
        sw = text.split()
        st = [norm(w) for w in sw]
        wt = [norm(w[0]) for w in ws]
        times = [None] * len(sw)
        for blk in SequenceMatcher(None, st, wt).get_matching_blocks():
            for d in range(blk.size):
                w = ws[blk.b + d]
                times[blk.a + d] = (w[1] - a + t, w[2] - a + t)
        known = [i for i, x in enumerate(times) if x]
        for i in range(len(sw)):
            if times[i] is None:
                prev = max([k2 for k2 in known if k2 < i], default=None)
                nxt = min([k2 for k2 in known if k2 > i], default=None)
                s0 = times[prev][1] if prev is not None else t
                e0 = times[nxt][0] if nxt is not None else t + (b - a)
                span = (e0 - s0) / ((nxt if nxt is not None else len(sw)) - (prev if prev is not None else -1))
                off = i - (prev if prev is not None else -1)
                times[i] = (s0 + span * (off - 1), s0 + span * off)
        lines.append({'text': text, 'start': round(t, 3), 'end': round(t + (b - a), 3),
                      'words': [[w, round(x[0], 3), round(x[1], 3)] for w, x in zip(sw, times)]})
        t += (b - a) + GAP_AFTER.get(k, GAP)
    total = t - GAP + TAIL
    # One voice track: each take placed at its start time.
    inputs, filt = [], []
    for n, (p, at) in enumerate(parts):
        inputs += ['-i', p]
        filt.append(f'[{n}:a]adelay={int(at * 1000)}|{int(at * 1000)}[a{n}]')
    mix = ''.join(f'[a{n}]' for n in range(len(parts)))
    filt.append(f'{mix}amix=inputs={len(parts)}:normalize=0,apad=whole_dur={total:.3f}[out]')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(filt), '-map', '[out]',
                    '-t', f'{total:.3f}', OUT_WAV], check=True)
    return lines, total

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] != '--estimate':
        lines, total = from_audio(sys.argv[1])
        audio = 'voice/voice.wav'
    else:
        lines, total = estimate()
        audio = None
    json.dump({'audio': audio, 'seconds': round(total, 3), 'lines': lines}, open(OUT_JSON, 'w'), indent=1)
    print(f'{total:.1f} s, {len(lines)} lines -> {OUT_JSON}')
