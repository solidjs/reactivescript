import re,sys,shutil,glob
s,d=sys.argv[1:]; shutil.copytree(s,d,symlinks=True); n=0
E=r'[\w.]*[eE]rr\w*'
for f in glob.glob(d+'/src/*.rx'):
    t=open(f).read()
    for p in (rf'(?m)^(\s*)({E}) := (""|null)[^\n]*\n\s*guess \2 := \3[^\n]*$', rf'(?m)^(\s*)guess ({E}) := (""|null)[^\n]*\n\s*\2 := \3[^\n]*$'):
        t,k=re.subn(p,r'\1onFlush(() => { \2 := \3 })',t); n+=k
    print(f.split('/')[-1],'left',len(re.findall(rf'guess {E} :=',t))); open(f,'w').write(t)
print(d,n)
