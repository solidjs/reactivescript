# Regrade on Solid main 80303fe5 (2026-12-18)

Solid main 80303fe5 has every signals fix we filed (#5136, #5201, #5202, #5192), not yet on npm (2.0.5). The eval's
`@solidjs/signals`, `solid-js` and `@solidjs/web` were packed from that commit. Every .rx app still in the repo was
regraded: round 15's 24 rx apps and the 9 board probe apps (`board-probe-2026-11-17`, probes 1 to 3). The rerun
(2026-11-23) and r17 apps were never committed and were lost with the old container.

Grader: round 15's board tests (`tasks/board` at b16ceaa, before board v2), `fuzz-board.mjs --r15` (B5, B6), the six
board hold probes and the two desk9 ones; round 15's compiler (b071e45). `one.sh` per app, `python3 score.py` ->
[`score.txt`](score.txt). Defects = failing tests (after-left family and probe-clean holds out) + fuzz seeds with a hole.

- **References:** board rx (rx-regions, board v2 tests): visible 26/26, hidden 45/45, overlap 26/26, limit 3/3, fuzz
  0/20, limit fuzz 0/20. desk9 rx: 77/77, 38/38, fuzz 0/20.
- **Round 15 rx apps:** every app scores as on Solid main 30e7805eb (rescore-2026-12-05) except board haiku-3 and
  haiku-5, one more each: haiku-3 because the 12-05 decline re-ask probe wasn't rerun here; haiku-5 seed 6 is the app's
  own blank detail (`hits = placed… catch => []`, one failed column empties it), as its seeds 8 and 13 were.
- **New Solid crash (regression):** probe 3 opus-3 seeds 3 and 15, `TypeError: Cannot read properties of undefined`
  in `creatorPass` from `actualInsertIntoHeap` <- `enqueueSub` <- `dissolveLane` <- `supersede` <- `laneCorrections`.
  Bisected to e06838d35 (#5421, "re-enqueue held staged derivations on lane correction"): its new
  `else if (l._held && hadStaged) enqueueSub(n)` also reaches a plain signal in the lane (here a keyed
  `createOptimisticStore`'s signal holding a failed re-ask's staged error), whose `_parent` is undefined.
  [`guard-5421.diff`](guard-5421.diff) (enqueue only computeds) clears both seeds; #5412's test still passes.
- **Still open on main:** round 15 board opus-4 seed 20, `RangeError: Invalid array length` in `actualInsertIntoHeap`
  (from `laneSeams`, and `adjustHeight` in `runHeap`): the #4972 family, also there on 30e7805eb.

## Rerun on main d01c7bb98 (2026-12-19, `main-d01c7bb98/`)

With #5467 (fe5fdb7f8) and #5468 (d01c7bb98) merged: both crashes are gone (probe 3 opus-3 seeds 3 and 15, round 15
board opus-4 seed 20), and probe 2 opus-2 seed 13's heading tear went too. Nothing else changed; no new holes. The one
page error left is round 15 board opus-6's NotReadyError, the app's own (a click handler reads a column not loaded yet).
References still 0 (board with limit tests and limit fuzz, desk9).
