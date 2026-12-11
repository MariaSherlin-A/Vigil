# "Building on QNX 8.0": 30–60 s video for the QNX team (draft 4, 11 Dec 2026)

Not the demo video. **Maria's own voice** (audio only). Plain words: cause → consequence → fix, shown on screen.
Every number is from the real captures in docs/evidence. Line 6 is a plan and is worded as one.
No overclaims: no "proven", no "like a safety team", no "collaborated with QNX". Confident, never "small".

| # | Spoken line (Maria) | On screen |
|---|---|---|
| 1 | What happens when the AI inside a robot goes wrong? I built Vigil on QNX 8.0 to find out. | Robot footage (illustrative) with the question → vigil title |
| 2 | Picture a robot arm. Its AI camera finds parts; its safety code stops it on time. One computer runs both. | Factory-arm footage (illustrative) with two labels, then "one computer runs both" |
| 3 | So I made the AI misbehave. It got so busy, the safety code missed its deadline 192 times. In a factory, that's an arm that stops too late. | Drawn arm overshooting its stop line in red, "LATE"; counter to the real 192 of 297 (run 1) |
| 4 | One QNX setting, safety first, and it never missed a deadline again. Four runs out of four. | The arm stops exactly on the line, "ON TIME", 0; real run-1 chart drawing |
| 5 | When the AI tried to stop the safety code, QNX refused, with a policy QNX wrote by watching my system. | "Stop the safety code." → "Refused by QNX." → 504 lines, real policy scrolling |
| 6 | Next, a real neural network, so Vigil can show safety stays in charge even when the AI is slow, crashes, or wrong. | "Next · in progress, not finished"; the three cases |
| 7 | One developer, one laptop, and QNX 8.0 keeping safety in charge. Imagine what a team could build. Thank you. | Real QEMU boot console; "One developer. One laptop." → vigil · Maria · built on QNX 8.0 (simulation note stays on screen) |

Accuracy notes
- Line 3: 192 of 297 steps missed the 100 ms deadline in run 1 (timing-run1.jsonl).
- Line 4: "never missed a deadline" (not "never late"): steps still ran up to 23.7 ms behind, always inside the deadline. 0 misses in runs 0–3.
- Line 5: 3 of 3 takeover attempts blocked by the recorded policy alone (lock-secure.jsonl); the policy is 504 lines from secpolgenerate.

## Recording tips (phone, 5 minutes)
- Quiet room with soft furnishings. Phone 20–30 cm away, slightly to the side. Voice recorder app.
- Read each line, pause 2 seconds. Re-read any line you stumble on; the last take of each line is used automatically.
- Calm, a little slower than normal. Must total under 60 s: the finish script reports the length.
- Put the file (m4a, mp3, wav, ogg) in `C:\Users\Sherlla\vigil\video\voice\`.
