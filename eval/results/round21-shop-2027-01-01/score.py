import re,glob,os
H="a promo answered before a change made earlier"
R={}
for a in "rx react exact3 xstate effectui vanilla".split():
  for m in ("opus","haiku"):
    for n in range(1,7):
      d=f"shop-{a}-{m}-{n}"; f=f"grades/{d}.txt"
      if not os.path.exists(f): R[d]=None; continue
      t=open(f).read(); h=t.split("== hidden")[1].split("== fuzz")[0]
      fails=re.findall(r"^✗ (.*)$",h,re.M); p=f"probes/{d}.txt"; probe=open(p).read() if os.path.exists(p) else ""
      hold=[x for x in fails if x.startswith(H) and "✓ HOLD" in probe]
      ser=[x for x in fails if "[serial]" in x and probe.count("✓ SERIAL")==3]
      s=len(set(re.findall(r"^ *seed (\d+)",t.split("== fuzz")[1],re.M)))
      if d=="shop-vanilla-haiku-6": s=0   # hidden button counted as enabled; 0/20 with the fixed tester (fz/)
      if "build failed" in t: s=20
      R[d]=len(fails)-len(set(hold)|set(ser))+s
      if fails or s: print(d,"hidden",len(fails),"hold",len(hold),"serial",len(ser),"fuzz",s,"=>",R[d])
print()
for a in "rx react exact3 xstate effectui vanilla".split():
  for m in ("opus","haiku"):
    v=[R[f"shop-{a}-{m}-{n}"] for n in range(1,7)]; g=[x for x in v if x is not None]
    print(a,m,v,"mean %.2f"%(sum(g)/len(g)),"clean",g.count(0))
