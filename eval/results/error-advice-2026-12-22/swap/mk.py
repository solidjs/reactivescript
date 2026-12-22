import re,sys,shutil,os,glob
mode,src,dst=sys.argv[1:]
shutil.copytree(src,dst,symlinks=True)
n=0
for f in glob.glob(dst+'/src/*.rx'):
    L=open(f).read().split('\n'); out=[]; i=0; inact=False
    while i<len(L):
        l=L[i]
        if re.search(r'\baction\b.*\{\s*$',l) or re.search(r'=>\s*\{\s*$',l) and 'onFlush' not in l: inact='action' in l
        if re.search(r'\bawait\b|\btry\b|catch',l): inact=False if 'try' not in l else inact
        if re.search(r'\bawait\b|catch',l): inact=False
        m=re.match(r'^(\s+)([\w.]*[eE]rr\w*(?:\[[^\]]*\])?) := (""|null|\{\})\s*(//.*)?$',l)
        if m and mode=='onflush' and i+1<len(L) and re.match(r'^\s+guess '+re.escape(m[2])+' :=',L[i+1]):
            out.append(f'{m[1]}onFlush(() => {{ {m[2]} := {m[3]} }})'); i+=2; n+=1; continue
        out.append(l)
        if m and mode=='guess' and inact and not(i+1<len(L) and 'guess '+m[2] in L[i+1]):
            out.append(f'{m[1]}guess {m[2]} := {m[3]}'); n+=1
        i+=1
    open(f,'w').write('\n'.join(out))
print(dst,n)
