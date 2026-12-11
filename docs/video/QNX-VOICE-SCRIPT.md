# "Building on QNX 8.0": 30–60 s video for the QNX team (draft 2, 11 Dec 2026)

Not the demo video. **Maria's own voice** (audio only), over real project footage. ~115 words ≈ 50 s at a calm pace.
Every number is from the real captures in docs/evidence. Line 6 is a plan and is worded as one.

| # | Spoken line (Maria) | On screen |
|---|---|---|
| 1 | What happens when the AI inside a robot goes wrong? I wanted to find out, so I built Vigil on QNX 8.0. | Robot arm footage (Pexels, "illustrative footage") → title "Vigil · built on QNX 8.0" |
| 2 | I'm Maria, building solo with no board: QNX runs in QEMU on my laptop. | Real QEMU boot of the Vigil image |
| 3 | In Vigil, the AI attacks the robot arm's safety loop: it hogs the processor, crashes the sensor, tries to take over. | Three attack cards, one per beat |
| 4 | QNX held. After one priority change, the arm missed zero steps in four runs, and every takeover was blocked. | Real chart: red misses → green zero; "3/3 blocked" |
| 5 | The best part? I didn't write that security policy. QNX's secpolgenerate watched my system and wrote it for me. | The real recorded policy scrolling, "504 lines, recorded by QNX" |
| 6 | Next: a real neural network on the arm, and Vigil as a tool any QNX developer can point at their own system. | Plan card: "Next: real AI model · contract → attacks → evidence" |
| 7 | QNX 8.0 let one person test a robot like a safety team would. Thank you. | End card: "Vigil · Maria · built on QNX 8.0" |

## Recording tips (phone, 5 minutes)
- Quiet room, soft furnishings (a bedroom is better than a kitchen). Phone 20–30 cm from your mouth, slightly to the side.
- Voice recorder app, not a video. Read each line, pause 2 seconds, move on. Re-read any line you stumble on; I'll pick the best take.
- Speak a little slower than feels natural, and smile on line 1 and line 7.
- Send the file to the laptop (any format: m4a, mp3, wav, ogg). Put it in `C:\Users\Sherlla\vigil\video\voice\`.

## Rules
- "Simulated" is on screen whenever the arm or the current AI process shows. Footage of other robots is labelled "illustrative footage".
- No benchmarks, no comparisons with other OSes. Line 6 is a plan.
