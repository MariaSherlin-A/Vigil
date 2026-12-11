"""Maria's recording as ONE continuous take (her natural flow), timed for src/voice.

  python scripts/voice-take.py voice/maria.m4a [model]

1. Whisper (default 'medium') gives every spoken word with its time; cached in public/voice/words-<model>.json.
2. Each word is assigned to a script line by aligning the transcript with the script (she may reword lines;
   subtitles show what she ACTUALLY said, with spelling/casing fixes only).
3. Long pauses are shortened (cuts only inside silences, never inside a word); word times move with the cuts.
4. Lines she did not record get a silent placeholder so the closing scene still has its timing.
Writes public/voice/voice.wav and src/voice/timing.json (same format as voice-qnx.py, plus "silent" lines).
"""
import json, os, re, subprocess, sys
from difflib import SequenceMatcher

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from importlib import import_module
LINES = import_module('voice-qnx').LINES

LEAD = 0.6          # silence before her first word
IN_LINE = 0.25      # longest pause kept inside a line
BETWEEN = 0.38      # longest pause kept between lines
CLOSE_HOLD = 3.4    # seconds of the closing card after her last word (music only; line 7 is not spoken)
LIMIT = 59.5        # QNX asks for 30-60 s
TEMPO = 1.10        # pitch-preserving speed-up (ffmpeg atempo), only to fit the 60 s limit
# Stumbles to drop: a word, when the next word starts with the given text ("a real network, neural network").
DROP = [('network,', 'neural')]

FIX = [(r'^ARM(\W*)$', r'arm\1'), (r'^\.0(\W*)$', None), (r'^vigil(\W*)$', r'Vigil\1'), (r'^qnx(\W*)$', r'QNX\1')]

def norm(w):
    w = w.lower().replace('8.0', 'eight')
    return re.sub(r"[^a-z0-9']", '', w)

def whisper_words(path, model_name):
    cache = os.path.join(ROOT, 'public', 'voice', f'words-{model_name}.json')
    if os.path.exists(cache) and os.path.getmtime(cache) > os.path.getmtime(path):
        return json.load(open(cache))
    import whisper
    model = whisper.load_model(model_name)
    res = model.transcribe(path, word_timestamps=True, language='en', fp16=False,
                           initial_prompt='Robots, QNX 8.0, Vigil, AI, safety code, deadline, secpolgenerate.')
    words = [[w['word'].strip(), round(w['start'], 3), round(w['end'], 3)] for s in res['segments'] for w in s.get('words', [])]
    json.dump(words, open(cache, 'w'), indent=0)
    return words

def tidy(words):
    """Spelling/casing fixes only; '8' + '.0' (split by Whisper) become '8.0'."""
    out = []
    for w, s, e in words:
        if re.match(r'^\.0\W*$', w) and out and out[-1][0].startswith('8'):
            out[-1] = [out[-1][0].rstrip() + w, out[-1][1], e]
            out[-1][0] = re.sub(r'^8\W*\.0', '8.0', out[-1][0])
            continue
        for pat, rep in FIX:
            if rep and re.match(pat, w):
                w = re.sub(pat, rep, w)
        out.append([w, s, e])
    return out

def assign_lines(words):
    st, sl = [], []
    for k, text in enumerate(LINES):
        for w in text.split():
            if norm(w):
                st.append(norm(w)); sl.append(k)
    wt = [norm(w[0]) for w in words]
    line = [None] * len(words)
    for b in SequenceMatcher(None, st, wt, autojunk=False).get_matching_blocks():
        for d in range(b.size):
            line[b.b + d] = sl[b.a + d]
    # Unmatched words: after a sentence end, they open the next line; otherwise they belong to the previous word's line.
    for i in range(len(words)):
        if line[i] is None:
            prev = next((line[j] for j in range(i - 1, -1, -1) if line[j] is not None), 0)
            nxt = next((line[j] for j in range(i + 1, len(words)) if line[j] is not None), prev)
            ends = i > 0 and re.search(r'[.?!]$', words[i - 1][0])
            line[i] = nxt if (ends and nxt > prev) else prev
    # Keep lines in order (a stray match can't jump back).
    for i in range(1, len(line)):
        line[i] = max(line[i], line[i - 1])
    return line

def main():
    src = sys.argv[1]
    model = sys.argv[2] if len(sys.argv) > 2 else 'medium'
    words = tidy(whisper_words(src, model))
    drop = [i for i in range(len(words) - 1) for w, nxt in DROP if words[i][0].lower() == w and words[i + 1][0].lower().startswith(nxt)]
    cuts = [(words[i - 1][2] + 0.04, words[i + 1][1] - 0.04) for i in drop]
    words = [w for i, w in enumerate(words) if i not in drop]
    line = assign_lines(words)
    # Keep-intervals in the source: everything, minus the excess part of long pauses.
    keep, a = [], max(0.0, words[0][1] - 0.15)
    for i in range(1, len(words)):
        gap = words[i][1] - words[i - 1][2]
        cap = BETWEEN if line[i] != line[i - 1] else IN_LINE
        if gap > cap:
            keep.append((a, words[i - 1][2] + cap / 2))
            a = words[i][1] - cap / 2
    keep.append((a, words[-1][2] + 0.35))
    for cs, ce in cuts:
        nk = []
        for s0, e0 in keep:
            if ce <= s0 or cs >= e0:
                nk.append((s0, e0))
            else:
                if cs > s0: nk.append((s0, cs))
                if ce < e0: nk.append((ce, e0))
        keep = nk
    def mapped(t):
        off = 0.0
        for s, e in keep:
            if t <= e:
                return LEAD + (off + max(0.0, t - s)) / TEMPO
            off += e - s
        return LEAD + off / TEMPO
    spoken = sum(e - s for s, e in keep) / TEMPO
    out_lines = []
    for k, text in enumerate(LINES):
        ws = [[w[0], round(mapped(w[1]), 3), round(mapped(w[2]), 3)] for w, l in zip(words, line) if l == k]
        if ws:
            out_lines.append({'text': ' '.join(w[0] for w in ws), 'start': ws[0][1], 'end': ws[-1][2], 'words': ws})
        else:
            # Not recorded: a silent line, its words spaced out only so the scene can stage its reveals.
            t0 = (out_lines[-1]['end'] if out_lines else LEAD) + BETWEEN
            sw = text.split()
            ws = [[w, round(t0 + i * 0.02, 3), round(t0 + (i + 1) * 0.02, 3)] for i, w in enumerate(sw)]
            out_lines.append({'text': text, 'start': ws[0][1], 'end': ws[-1][2], 'words': ws, 'silent': True})
    last_voice = max(l['end'] for l in out_lines if not l.get('silent'))
    total = last_voice + CLOSE_HOLD
    # One voice track: the kept pieces, joined.
    f, parts = [], []
    for n, (s, e) in enumerate(keep):
        f.append(f'[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, e - s - 0.03):.3f}:d=0.03[p{n}]')
        parts.append(f'[p{n}]')
    f.append(f'{"".join(parts)}concat=n={len(keep)}:v=0:a=1,aformat=channel_layouts=mono,atempo={TEMPO},adelay={int(LEAD * 1000)},apad=whole_dur={total:.3f}[out]')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-filter_complex', ';'.join(f), '-map', '[out]',
                    '-ar', '48000', '-t', f'{total:.3f}', os.path.join(ROOT, 'public', 'voice', 'voice.wav')], check=True)
    json.dump({'audio': 'voice/voice.wav', 'seconds': round(total, 3), 'lines': out_lines},
              open(os.path.join(ROOT, 'src', 'voice', 'timing.json'), 'w'), indent=1)
    for l in out_lines:
        print(f"{'(silent) ' if l.get('silent') else ''}{l['start']:6.2f}-{l['end']:6.2f}  {l['text']}")
    print(f'source {words[-1][2] - words[0][1]:.1f} s of speech -> {spoken:.1f} s after pause trims, stumble cuts and x{TEMPO} tempo; video {total:.1f} s'
          + ('' if total <= LIMIT else f'  OVER the {LIMIT} s limit'))

if __name__ == '__main__':
    main()
