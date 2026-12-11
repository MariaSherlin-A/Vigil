#!/bin/bash
# Vigil v2: render design/v2/<name>.html to design/v2/stills/<name>-1440.png and -390.png.
# Usage: design/v2/still.sh a-checkpoint [height1440] [height390]
cd "$(dirname "$0")/.." || exit 1
n="$1"; mkdir -p v2/stills
C="/c/Program Files/Google/Chrome/Application/chrome.exe"; PROF="D:/vigil-vm/chrome-prof"
run() { "$C" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PROF" --virtual-time-budget=6000 "$@" >/dev/null 2>&1; }
run --window-size="1440,${2:-1000}" --screenshot="$(cygpath -aw "v2/stills/$n-1440.png")" "file:///$(cygpath -m "$PWD/v2/$n.html")"
h="${3:-2400}"
run --window-size="470,$((h+40))" --screenshot="$(cygpath -aw "v2/stills/$n-390.png")" "file:///$(cygpath -m "$PWD/phone.html")?p=v2/$n.html&h=$h"
ls v2/stills/$n-*
