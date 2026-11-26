#!/bin/bash
# Vigil: render a design page to PNG stills at 1440 and 390 wide (headless Chrome).
# Usage: tools/still.sh design/a-bedside.html [height1440] [height390]
cd "$(dirname "$0")/.." || exit 1
f="$1"; n=$(basename "$f" .html); mkdir -p design/stills
C="/c/Program Files/Google/Chrome/Application/chrome.exe"
PROF="D:/vigil-vm/chrome-prof"        # own profile, so an open Chrome doesn't interfere
url="file:///$(cygpath -m "$PWD/$f")"
shot() { "$C" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PROF" \
  --virtual-time-budget=4000 --window-size="$1,$2" --screenshot="$(cygpath -aw "design/stills/$n-$1.png")" "$url" >/dev/null 2>&1; }
shot 1440 "${2:-1000}"
# Chrome won't open a 390-px window, so the phone still is the page inside a 390-px frame.
h="${3:-2200}"; url="file:///$(cygpath -m "$PWD/design/phone.html")?p=$(basename "$f")&h=$h"
"$C" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PROF" --virtual-time-budget=4000   --window-size="470,$((h+40))" --screenshot="$(cygpath -aw "design/stills/$n-390.png")" "$url" >/dev/null 2>&1
ls design/stills/$n-*
