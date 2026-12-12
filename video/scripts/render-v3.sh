#!/usr/bin/env bash
# Render FilmV3 (narrated + clean) to D:\vigil-vm and normalise to -16 LUFS.
set -u
cd "$(dirname "$0")/.."
export TEMP='D:\vigil-vm\tmp' TMP='D:\vigil-vm\tmp'
OUT=D:/vigil-vm
norm(){ # $1 raw, $2 final
  J=$(ffmpeg -hide_banner -i "$OUT/$1" -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
  g(){ echo "$J" | grep "\"$1\"" | grep -o '[-0-9.]*' | tail -1; }
  ffmpeg -v error -y -i "$OUT/$1" -c:v copy -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true" -c:a aac -b:a 256k "$OUT/$2"
}
R(){ npx remotion render src/index.ts FilmV3 "$OUT/$1" --props="$2" --codec h264 --crf 16 --audio-codec aac --audio-bitrate 256k --gl angle; }
R film-v3-raw.mp4 '{}' > $OUT/render-v3.log 2>&1 && norm film-v3-raw.mp4 vigil-film-v3.mp4 &&
R film-v3-clean-raw.mp4 '{"clean":true}' > $OUT/render-v3-clean.log 2>&1 && norm film-v3-clean-raw.mp4 vigil-film-v3-clean.mp4
echo "exit $?" > $OUT/render-done.txt
