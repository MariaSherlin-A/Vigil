# "Building on QNX 8.0": 30–60 s video for the QNX team (draft 5, 11 Dec 2026)

Not the demo video. **Maria's own voice** (audio only). One flowing explanation: problem → question → Vigil → test → fix → second test → next → close. Each line leads into the next.
Every number is from the real captures in docs/evidence. Line 6 is a plan and is worded as one.
No overclaims: no "proven", no "like a safety team", no "collaborated with QNX". Confident, never "small".

| # | Spoken line (Maria) | On screen |
|---|---|---|
| 1 | Robots now run AI and safety code on one computer. So what happens to safety when the AI goes wrong? | Robot footage (illustrative); the setup sentence, then the question, lighting up as spoken |
| 2 | To find out, I built Vigil on QNX 8.0: a robot arm whose AI camera finds parts, and whose safety code stops it on time. | Factory-arm footage (illustrative); vigil title on "Vigil"; labels "AI camera: finds the parts", "Safety code: stops the arm on time" |
| 3 | Then Vigil turns the AI against the arm. It overloads the computer, and the safety code misses its deadline 192 times. In a factory, that means an arm stopping too late. | Drawn arm overshooting its stop line in red, "LATE"; counter to the real 192 of 297 (run 1); "In a factory, late means an arm that stops too late" |
| 4 | So I gave safety first priority in QNX, and it never missed a deadline again, in all four runs. | "Safety gets first priority"; the arm stops exactly on the line, "ON TIME", 0; real run-1 chart drawing |
| 5 | Next, the AI tries to switch safety off, and QNX refuses, using a security policy QNX recorded by watching my system. | "Switch safety off." → "Refused by QNX." → 504 lines, real policy scrolling |
| 6 | Now I'm adding a real neural network, to show safety stays in charge even when the AI is slow, crashes, or wrong. | "Next · In progress"; a real neural network; the three cases, each "safety stays in charge" |
| 7 | One developer, one laptop, and QNX 8.0. Imagine what a team could build. Thank you. | Real QEMU boot console; "One developer. One laptop." → vigil · Maria · built on QNX 8.0 (simulation note on screen) |

Accuracy notes
- Line 3: 192 of 297 steps missed the 100 ms deadline in run 1 (timing-run1.jsonl).
- Line 4: "never missed a deadline" (not "never late"): steps still ran up to 23.7 ms behind, always inside the deadline. 0 misses in runs 0–3.
- Line 5: 3 of 3 takeover attempts blocked by the recorded policy alone (lock-secure.jsonl); the policy is 504 lines from secpolgenerate.

## Recording tips (phone, 5 minutes)
- Quiet room with soft furnishings. Phone 20–30 cm away, slightly to the side. Voice recorder app.
- Read each line, pause 2 seconds. Re-read any line you stumble on; the last take of each line is used automatically.
- Calm, a little slower than normal. Must total under 60 s: the finish script reports the length.
- Put the file (m4a, mp3, wav, ogg) in `C:\Users\Sherlla\vigil\video\voice\`.
