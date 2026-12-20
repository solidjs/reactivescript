#!/bin/sh
S=/tmp/claude-0/-home-user/b0c1a8f0-5828-5b86-a816-75e9c36897f9/scratchpad; cd $S/rx/eval; d=$1
[ -s $S/dr/out/$d.decline.txt ] && exit 0
RXC=$S/rxc-r15/release/rxc timeout 1500 node harness/test.mjs /tmp/claude-0/runs/r15/$d results/round15-2026-11-16/rescore-2026-12-05/holds-decline-reask.mjs > $S/dr/out/$d.tmp 2>&1; mv $S/dr/out/$d.tmp $S/dr/out/$d.decline.txt
