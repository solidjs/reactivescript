"""Round 20 (2026-12-21), board v2 + desk9: defects per app = failed hidden + overlap (+ limit) tests + fuzz seeds with a
hole (+ second-user/limit fuzz seeds on board), minus the "after the page was left" family (Ryan 2026-11-17) and minus
tests the app passes as a consistent hold in a hold probe (Ryan 2026-11-25, all arms).
Usage: python3 score20.py <dir> [--raw] [--detail]
Desk9 hidden/overlap come from grades-srv/ (tests answer a decline's re-asks, tasks/desk9/server.mjs) unless --raw."""
import re, sys, os, statistics as st
R = sys.argv[1]; RAW = "--raw" in sys.argv
LEFT = re.compile(r"after (the|its)? ?(board|archive|issues page|page) was left|answers after the page was left")
def sec(txt, name):
    m = re.search(r"^== %s\n(.*?)(?=^== |\Z)" % re.escape(name), txt, re.S | re.M); return m.group(1) if m else None
def fails(s): return [l[2:].strip() for l in (s or "").splitlines() if l.startswith("✗")]
def seeds(s):
    if s is None: return None
    m = re.search(r"(\d+)/\d+ seeds found a hole", s); return int(m.group(1)) if m else None
rows = {}
# hold probes whose replay is a hidden test under another name (results/effectui-prep/holds9-effectui.mjs)
ALIAS = {"a detail retried while a rename is out": "base: a detail that loads while a rename is out keeps the new title",
         "open issues re-opened while a row close is out": "rows: open issues that load while a row close is out keep the row out"}
for f in sorted(os.listdir(f"{R}/grades")):
    if not f.endswith(".txt"): continue
    d = f[:-4]; g = open(f"{R}/grades/{f}").read(); board = d.startswith("board-")
    pr = open(f"{R}/probes/{f}").read() if os.path.exists(f"{R}/probes/{f}") else ""
    holds = {l[len("✓ HOLD "):].strip() for l in pr.splitlines() if l.startswith("✓ HOLD ")}
    holds |= {ALIAS[h] for h in holds if h in ALIAS}
    sv = f"{R}/grades-srv/{f}"
    if not board and not RAW and os.path.exists(sv): g = open(sv).read() + "\n== fuzz\n" + (sec(g, "fuzz") or "")
    tests = fails(sec(g, "hidden")) + fails(sec(g, "overlap")) + (fails(sec(g, "limit")) if board else [])
    fz = seeds(sec(g, "fuzz")); fl = seeds(sec(g, "fuzz limit")) if board else 0
    # [serial]: the app's own write queue held a write the test wanted out (Ryan 2026-12-22); only apps that pass probe-serial
    sp = f"{R}/probes-serial/{f}"; serial = os.path.exists(sp) and "✓ SERIAL" in open(sp).read()
    excused = lambda t: not RAW and serial and t.endswith(" [serial]")
    tests = [(t, t.removesuffix(" [serial]")) for t in tests]
    kept = [n for t, n in tests if RAW or (not LEFT.search(n) and n not in holds and not excused(t))]
    n = None if fz is None or fl is None else len(kept) + fz + fl
    rows[d] = (n, kept, fz, fl, bool(pr))
arms = ["rx", "react", "contract", "exact3", "xstate", "effectui", "vanilla"]
print("# defects per app" + (" (raw)" if RAW else " (after-left excluded, valid holds excused)"))
for task in ["board", "desk9"]:
    print(f"## {task}")
    for tier in ["opus", "haiku"]:
        for a in arms:
            ks = sorted(d for d in rows if d.startswith(f"{task}-{a}-{tier}-"))
            v = [rows[d][0] for d in ks]; ok = [x for x in v if x is not None]
            if not ok: continue
            np = sum(1 for d in ks if not rows[d][4])
            print(f"{tier:6} {a:9} mean {st.mean(ok):5.2f}  apps {' '.join(str(x) for x in v)}" + (f"  ({np} unprobed)" if np else ""))
if "--detail" in sys.argv:
    for d, (n, kept, fz, fl, p) in rows.items(): print(d, n, f"fuzz {fz} limitfuzz {fl}", "|", "; ".join(kept))
