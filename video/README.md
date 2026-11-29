# video

The Vigil demo film, made from code with [Remotion](https://www.remotion.dev): React rendered frame by
frame in Chrome, then encoded with FFmpeg. 2:47, 1920x1080, 60 fps. The script and the source of every
number are in [docs/video/SCRIPT.md](../docs/video/SCRIPT.md).

This package is separate from the dashboard and has its own `package.json`. Recordings, voice, music
and renders are not in git (`public/rec`, `public/audio`, `public/music`, `out`); the recording logs
are copied to `docs/video/logs/`.

## Build

Needs the QNX target running (`run-qemu.ps1`), the dashboard on port 3000, Python with `edge-tts`, and FFmpeg.

```sh
cd video
npm install
# 1. recordings: the console (reboots QEMU), the live tabs, then the replay tabs
python capture/console.py
node --experimental-websocket capture/live.mjs live
node --experimental-websocket capture/live.mjs system
node --experimental-websocket capture/live.mjs lock        # last: it locks ward_sync until reboot
node --experimental-websocket capture/shots.mjs
# 2. narration with word timings
python scripts/voice-film.py
# 3. the score, then the mix
node scripts/score-film.mjs && node scripts/mix-film.mjs
# 4. the picture, with and without subtitles
npm run film
npm run film:clean
```

Then join each picture with `public/music/film-mix.wav`, normalised to -16 LUFS:

```sh
ffmpeg -i out/film-subtitled-picture.mp4 -i public/music/film-mix.wav -map 0:v -map 1:a -c:v copy \
  -af loudnorm=I=-16:TP=-1.5:LRA=11 -c:a aac -b:a 320k -shortest -movflags +faststart out/vigil-film-subtitled.mp4
```

`node scripts/stills.mjs out/stills 900 3700 ...` renders single frames for review.

## Where things are

- `capture/`: the recorders. `live.mjs` (real time, for live data), `rec60.mjs` + `shots.mjs` (frame-exact),
  `console.py` (the serial console).
- `src/film/`: the film. `script.ts` holds the narration, `words.json` its word timings, `Film.tsx` the
  scenes and callouts, `SiteScene.tsx` the framed recordings, `kit.tsx` the look (the dashboard's palette and fonts).
- `scripts/`: voice, score, mix, stills.

## Credits

Narration: Microsoft Edge's neural voice "Andrew", through edge-tts. Music: composed for the film in code
(`scripts/score-film.mjs`). Fonts: Newsreader, IBM Plex Sans and IBM Plex Mono (SIL Open Font License).
The pipeline is adapted from the author's earlier hackathon film.
