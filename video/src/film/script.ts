/**
 * The narration of the Vigil demo film. One line per scene.
 * scripts/voice-film.py voices these with Edge's "Andrew" and records when each word is spoken.
 * Every number said here is in docs/QNX_EVIDENCE.md or on screen from a real recording.
 */
export const SCENES = ["problem", "risks", "vigil", "console", "timing", "evidence", "recovery", "lock", "codelab", "close"] as const;
export type FilmScene = (typeof SCENES)[number];

export const LINES: Record<FilmScene, string> = {
  problem:
    "An infusion pump has one job: the right dose, at the right moment, every time. Its software runs to a deadline, ten times a second. Miss one, and the dose is late. In a system like this, late means wrong.",
  risks:
    "Three things can break that promise. A busy task can push the pump aside. A driver can crash. And a program that should only sync records could reach in and change the pump. Before a system like this ships, someone has to prove it holds.",
  vigil:
    "Vigil is that proof. It runs a simulated pump on QNX, the real-time operating system, tests it while it runs, and keeps every result as evidence. It drives no hardware, and it doses no one.",
  console:
    "Five small programs boot on QNX 8.0, in an emulator: the dosing loop, a sensor driver, a guardian that watches it, a background sync task, and an agent that streams everything to the dashboard.",
  timing:
    "First, timing. We start a heavy load and rank it above the pump. Deadlines start slipping: nearly two in every three are missed. Now we raise the pump above the load. QNX's fixed-priority scheduler does exactly what it's told, and the misses drop to zero.",
  evidence:
    "Every run is captured. Across four recorded runs, the misses fell from about a hundred and ninety to zero in three of them. Run zero still missed three, and Vigil shows that too.",
  recovery:
    "Second, recovery. We kill the sensor driver. Its guardian, waiting in waitpid, wakes the moment it dies and starts it again, back in a few tens of milliseconds, before the next dose is due. The pump misses nothing.",
  lock:
    "Third, the lock. QNX's secpolgenerate watched the system run normally and recorded every permission each program used. With that policy enforced, the sync task tries to signal the pump, reschedule it, and raise its own priority. All three are denied. A runtime lock, tested live, adds a second layer.",
  codelab:
    "Vigil also ships a codelab. In forty-five minutes, you build the same periodic task, watch a busy neighbour cause fifteen missed deadlines, and fix it with one number.",
  close:
    "Timing. Recovery. Lock. Checked on the running system, with every number traced to a capture. Vigil: proof, not promises.",
};
