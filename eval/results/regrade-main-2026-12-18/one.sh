#!/bin/sh
# one.sh <name> <app src dir>: scaffold, pick a compiler that builds it, grade on round 15's tests + hold probes
S=/tmp/claude-0/-home-user/b0c1a8f0-5828-5b86-a816-75e9c36897f9/scratchpad; E=/home/user/reactivescript/eval; cd $E
n=$1; src=$2; D=/tmp/claude-0/runs/r18/$n; O=$S/r18/out/$n.txt
[ -s $O ] && exit 0
case $n in *board*) t=board;; *) t=desk9;; esac
rm -rf "${D:?}"; node harness/scaffold.mjs $t rx $D --brief plain >/dev/null 2>&1; cp $src/*.rx $D/src/
RXC=$S/rxc-r15/release/rxc
if ! $RXC compile $D/src/main.rx --out /tmp/claude-0/runs/r18/.c-$n >/dev/null 2>&1; then RXC=/home/user/reactivescript/compiler/target/release/rxc; fi
export RXC; R=results
{ echo "rxc $RXC"
  if [ $t = board ]; then
    echo "== hidden"; node harness/test.mjs $D tasks/board-r15/hidden.mjs 2>&1 | grep "^✗\|passed\|build failed"
    echo "== overlap"; node harness/test.mjs $D tasks/board-r15/hidden-overlap.mjs 2>&1 | grep "^✗\|passed\|build failed"
    echo "== fuzz"; node harness/fuzz-board.mjs $D --seeds 20 --r15 2>&1 | cut -c1-600
    for p in $R/round15-2026-11-16/trace/holds.mjs $R/board-probe-2026-11-17/trace/holds-probe3.mjs $R/board-probe-2026-11-17/trace/holds-noc.mjs $R/rerun-2026-11-23/trace/holds-board-reopen.mjs $R/rerun-2026-11-23/trace/holds-item-reload.mjs $R/rerun-2026-11-23/trace/holds-rename-decline.mjs; do
      echo "== probe $p"; node harness/test.mjs $D $p 2>&1 | grep "^✓\|^✗"; done
  else
    echo "== hidden"; node harness/test.mjs $D tasks/desk9/hidden.mjs 2>&1 | grep "^✗\|passed\|build failed"
    echo "== overlap"; node harness/test.mjs $D tasks/desk9/hidden-overlap.mjs 2>&1 | grep "^✗\|passed\|build failed"
    echo "== fuzz"; node harness/fuzz.mjs $D --seeds 20 --r15 2>&1 | cut -c1-600
    for p in $R/round15-2026-11-16/trace/holds9.mjs $R/board-probe-2026-11-17/trace/holds9-reopen.mjs; do
      echo "== probe $p"; node harness/test.mjs $D $p 2>&1 | grep "^✓\|^✗"; done
  fi; } > $O.tmp 2>&1; mv $O.tmp $O
