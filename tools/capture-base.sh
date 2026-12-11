#!/bin/bash
# Vigil: record all base-image evidence in one go (QEMU must be running the base image).
# Each capture is raw agent output; see docs/QNX_EVIDENCE.md for what each one proves.
cd "$(dirname "$0")/.." || exit 1
set -e
for r in 0 1 2 3; do node bridge/bridge.js --capture timing-run$r --script bridge/scenarios/timing.json; done
node bridge/bridge.js --capture recovery --script bridge/scenarios/recovery.json
node bridge/bridge.js --capture lock --script bridge/scenarios/lock.json
for n in timing-run0 timing-run1 timing-run2 timing-run3 recovery lock; do python tools/summary.py $n; done
