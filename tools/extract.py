"""Vigil: turn the raw evidence captures (docs/evidence/*.jsonl) into one JSON file
that the dashboard's replay mode and the design stills read. It only copies or derives
values from the captures and never invents a number.

Usage: python tools/extract.py  ->  dashboard/public/evidence.json
"""
import json, os

ROOT = os.path.join(os.path.dirname(__file__), "..")
EV = os.path.join(ROOT, "docs", "evidence")
OUT = os.path.join(ROOT, "dashboard", "public", "evidence.json")
HIST_EDGES_US = [100, 250, 500, 1000, 2000, 5000, 10000]   # from target/arm_ctl.c


def load(name):
    with open(os.path.join(EV, name + ".jsonl"), encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def timing(name):
    """Split a timing capture into phases at each 'reset' event."""
    rows, phases, cur, label, t0, load_on = load(name), [], None, "setup", None, False
    for r in rows:
        if r["type"] == "event":
            if r["what"].startswith("prio arm"):
                label = "fixed" if r["what"].endswith("24") else "inverted"
            if r["what"] in ("load on", "load off"):
                load_on = r["what"] == "load on"
            if r["what"] == "reset":
                # baseline = AI idle; inverted = AI load above the arm; fixed = arm raised above the AI
                cur = {"phase": label if load_on else "baseline", "ticks": []}
                phases.append(cur)
                t0 = r["t_ms"]
            if r["what"] == "load off" and cur is not None and cur["phase"] != "baseline":
                cur = None
        elif r["type"] == "tick" and cur is not None:
            d = r["arm"]
            cur["ticks"].append({"t_s": round((r["t_ms"] - t0) / 1000, 2), "cycles": d["cycles"],
                                 "misses": d["misses"], "late_us": d["last_late_us"],
                                 "max_late_us": d["max_late_us"], "arm_prio": d["prio"],
                                 "ai_prio": r["ai"]["prio"], "load_on": r["ai"]["load_on"]})
    for p in phases:
        last = p["ticks"][-1]
        p.update(cycles=last["cycles"], misses=last["misses"], max_late_us=last["max_late_us"])
    return {"name": name, "phases": phases}


def timing_hists(name, result):
    """Attach the lateness histogram at the end of each phase (last tick before the next reset)."""
    rows, k, last_tick = load(name), -1, None
    for r in rows:
        if r["type"] == "tick":
            last_tick = r
        elif r["type"] == "event" and r["what"] in ("reset", "load off"):
            if k >= 0 and last_tick is not None:
                result["phases"][k]["hist"] = last_tick["arm"]["hist"]
            if r["what"] == "reset":
                k += 1
    return result


def recovery(name):
    out, last = [], 0
    rows = load(name)
    for r in rows:
        if r["type"] == "tick" and r["guard"]["restarts"] > last:
            last = r["guard"]["restarts"]
            out.append({"restart": last, "recovery_us": r["guard"]["last_recovery_us"],
                        "arm_misses": r["arm"]["misses"]})
    end = [r for r in rows if r["type"] == "tick"][-1]
    return {"name": name, "restarts": out, "arm_misses_total": end["arm"]["misses"],
            "alarm_limit_us": end["guard"]["alarm_limit_us"]}


def lock(name):
    return {"name": name, "probes": [{k: p[k] for k in ("phase", "action", "allowed", "err")}
                                     for p in load(name) if p["type"] == "probe"]}


def system(name):
    rows = load(name)
    snap = [r for r in rows if r["type"] == "procs"][-1]
    tick = [r for r in rows if r["type"] == "tick"][-1]
    return {"procs": snap["list"], "links": snap["links"], "tick": tick}


def captured(name):
    """The date the run was recorded, from the bridge's own host_cmd timestamps (e.g. '11 Dec 2026')."""
    import datetime
    t = next(r["host_time"] for r in load(name) if r["type"] == "host_cmd")
    d = datetime.datetime.fromisoformat(t.replace("Z", "+00:00"))
    return f"{d.day} {d.strftime('%b %Y')}"


data = {
    "captured": captured("timing-run1"),
    "note": "SIMULATION. Real captures from Vigil running on QNX 8.0 in QEMU (tcg) on one Windows laptop. "
            "These numbers are the app's own deadlines, not a QNX benchmark.",
    "hist_edges_us": HIST_EDGES_US,
    "period_us": 100000,
    "timing": [timing_hists(n, timing(n)) for n in
               ("timing-run0", "timing-run1", "timing-run2", "timing-run3", "timing-secure")],
    "recovery": [recovery(n) for n in ("recovery", "recovery-secure")],
    "lock": [lock(n) for n in ("lock", "lock-secure")],
    "system": system("normal"),
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(data, f, separators=(",", ":"))

for t in data["timing"]:
    print(t["name"], [(p["phase"], p["cycles"], p["misses"], p["max_late_us"], p.get("hist")) for p in t["phases"]])
for r in data["recovery"]:
    print(r["name"], r["restarts"], r["arm_misses_total"])
for l in data["lock"]:
    print(l["name"], [(p["phase"][0], p["action"], p["allowed"]) for p in l["probes"]])
print("wrote", os.path.normpath(OUT), os.path.getsize(OUT), "bytes")

# The design stills open straight from disk (file://), so they get the same data as a script.
with open(os.path.join(ROOT, "design", "data.js"), "w", encoding="utf-8") as f:
    f.write("window.VIGIL = " + json.dumps(data, separators=(",", ":")) + ";\n")
