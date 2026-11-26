# Design direction: B, "Evidence report"

Three directions were drawn from the same real captures (`design/stills/*-1440.png` and `*-390.png`):

| | A · Bedside | **B · Evidence report** | C · Console |
|---|---|---|---|
| Feel | dark monitor, big numbers | light paper, claim → verdict → figure | dense terminal |
| Best at | the live feel | explaining *why* each number matters | showing many details at once |
| Risk | looks like a real medical screen, which is wrong for a simulation | the live view needs its own tab | hard to read in a video and on a phone |

**Chosen: B.** The reasons:
1. Vigil is a tool that **produces evidence**. B reads as three claims, each with a verdict and a figure, which is what a judge looks for.
   It also matches what the README and QNX_EVIDENCE.md will say.
2. B is honest by layout. The verdict says "0 misses in 3 of 4 runs", and the four results (3 · 0 · 0 · 0) sit next to it.
3. A dark "bedside monitor" look (A) suggests a real medical product. Our licence terms and the SIMULATION rule push the other way.
4. B is the most readable at phone width and in a video. C fails both.

**Borrowed from A:** the four big live tiles (flow, misses, recovery, denied) become B's **Live** tab, which updates from the agent.
**Borrowed from C:** the process list with pid, priority and uid becomes B's **System** tab.

Tabs in the dashboard: Evidence (default, replays docs/evidence) · Live (bridge to the running QEMU) · System · Policy (the recorded policy, per program).
