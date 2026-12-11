#!/bin/bash
# The "Building on QNX 8.0" video, end to end.
#   bash scripts/finish-voice.sh voice/maria.m4a     with Maria's recording
#   bash scripts/finish-voice.sh                      preview: estimated timing, music only
# Writes out/qnx-voice.mp4 (subtitled) and out/qnx-voice-clean.mp4.
set -e
cd "$(dirname "$0")/.."
if [ -n "$1" ]; then python scripts/voice-take.py "$1" medium; else python scripts/voice-qnx.py --estimate; fi
node scripts/score-voice.mjs
npx remotion render src/index.ts Voice out/qnx-voice-picture.mp4 --codec h264 --crf 16 --muted --gl=angle
npx remotion render src/index.ts Voice out/qnx-voice-clean-picture.mp4 --codec h264 --crf 16 --muted --gl=angle --props='{"clean":true}'

# Sound: the voice on top; the score sits low and dips further while she speaks; then -16 LUFS.
if [ -n "$1" ]; then
  ffmpeg -v error -y -i public/voice/voice.wav -i public/voice/score.wav -filter_complex \
    "[0:a]aformat=channel_layouts=stereo,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=5:release=120,asplit=2[v][key];\
     [1:a]volume=-13dB[m];[m][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[md];\
     [v][md]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]" -map "[out]" -ar 48000 public/voice/mix.wav
else
  ffmpeg -v error -y -i public/voice/score.wav -af "volume=-6dB,loudnorm=I=-16:TP=-1.5:LRA=11" -ar 48000 public/voice/mix.wav
fi
for n in "" "-clean"; do
  ffmpeg -v error -y -i "out/qnx-voice${n}-picture.mp4" -i public/voice/mix.wav -map 0:v -map 1:a -c:v copy \
    -c:a aac -b:a 256k -shortest -movflags +faststart "out/qnx-voice${n}.mp4"
done
ls -la out/qnx-voice.mp4 out/qnx-voice-clean.mp4
