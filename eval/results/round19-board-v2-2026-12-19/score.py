"""Board v2 round (2026-12-19): defects per app = failed hidden tests + failed overlap tests (rerun with the
7e14571 test fix) + fuzz seeds with a hole + failed limit tests + second-user fuzz seeds with a hole, minus the
"after the page was left" family (Ryan 2026-11-17) and minus tests the app passes as a valid hold in a hold probe
(Ryan 2026-11-25: valid in every arm). Usage: python3 score.py <r19 dir> [--raw]"""
import re, sys, os, statistics as st
R = sys.argv[1]; RAW = "--raw" in sys.argv
LEFT = re.compile(r"after (the|its)? ?(board|archive|issues page|page) was left|answers after the page was left")
def sec(txt, name):
    m = re.search(r"^== %s\n(.*?)(?=^== |\Z)" % re.escape(name), txt, re.S | re.M); return m.group(1) if m else ""
def fails(s): return [l[2:].strip() for l in s.splitlines() if l.startswith("✗")]
def seeds(s):
    m = re.search(r"(\d+)/\d+ seeds found a hole", s); return int(m.group(1)) if m else None
rows = {}
for f in sorted(os.listdir(f"{R}/grades")):
    if not f.endswith(".txt"): continue
    d = f[:-4]; g = open(f"{R}/grades/{f}").read()
    ov = open(f"{R}/overlap2/{f}").read() if os.path.exists(f"{R}/overlap2/{f}") else sec(g, "overlap")
    pr = open(f"{R}/probes/{f}").read() if os.path.exists(f"{R}/probes/{f}") else ""
    holds = {l[len("✓ HOLD "):].strip() for l in pr.splitlines() if l.startswith("✓ HOLD ")}
    tests = fails(sec(g, "hidden")) + fails(ov) + fails(sec(g, "limit"))
    fz, fl = seeds(sec(g, "fuzz")), seeds(sec(g, "fuzz limit"))
    kept = [t for t in tests if RAW or (not LEFT.search(t) and t not in holds)]
    n = len(kept) + (fz or 0) + (fl or 0)
    if fz is None or fl is None: n = None
    rows[d] = (n, kept, fz, fl)
arms = ["rx", "react", "contract", "xstate", "foldkit", "vanilla"]
print("# defects per app" + (" (raw)" if RAW else " (after-left excluded, valid holds excused)"))
for tier in ["opus", "haiku"]:
    for a in arms:
        v = [rows[d][0] for d in rows if d.startswith(f"board-{a}-{tier}-")]
        ok = [x for x in v if x is not None]
        if not ok: continue
        print(f"{tier:6} {a:9} mean {st.mean(ok):5.2f}  apps {' '.join(str(x) for x in v)}")
if "--detail" in sys.argv:
    for d, (n, kept, fz, fl) in rows.items(): print(d, n, f"fuzz {fz} limitfuzz {fl}", "|", "; ".join(kept))
