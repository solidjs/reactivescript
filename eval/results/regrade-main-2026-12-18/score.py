import re,glob,os,sys
O=os.path.dirname(os.path.abspath(__file__))+"/out"
LEFT=re.compile(r"after (the|its)? ?(board|archive|issues page|page) was left|answers after the page was left")
for p in sorted(glob.glob(O+"/*.txt")):
    n=os.path.basename(p)[:-4]; t=open(p).read()
    sec=t.split("== probe")[0]
    fails=[f.strip() for f in re.findall(r"^✗ (.*?)\s*$",sec,re.M)]
    ok={m.group(1) for m in re.finditer(r"^✓ HOLD (.*?)\s*$",t,re.M)}
    m=re.search(r"(\d+)/20 seeds found a hole",t); seeds=int(m.group(1)) if m else None
    left=[f for f in fails if LEFT.search(f)]; held=[f for f in fails if f in ok and f not in left]
    kept=[f for f in fails if f not in left and f not in held]
    bf="build failed" in sec
    print(f"{n:28s} defects {len(kept)+(seeds or 0):3d}  tests {len(kept):2d} fuzz {seeds}  holds {len(held)}  left {len(left)}{'  BUILD FAILED' if bf else ''}")
    if "-v" in sys.argv:
        for f in kept: print("     ✗",f)
        for l in re.findall(r"^\s*seed \d+.*$",t,re.M)[:30]: print("    ",l[:200])
