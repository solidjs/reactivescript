# Solid main 0f7af14ff, with the fixes for #5633-#5639, #5651 and #5652

- Repros of all of them pass. Signals suite passes (7931). Web: 3 failures in this setup only; Solid's own CI is green.
- References: 0 defects.
- Round 20 .rx apps (`grades/`): every result is the same as on the combined branch. Mean defects: board Opus 0.00, board Haiku 9.67, desk9 Opus 0.33, desk9 Haiku 5.33.
- 36 extra apps (`extra/`): the g-board-rx-opus-3 crash (#5652) is gone.
- Still failing because of Solid: g-board-rx-opus-6 seed 7, limit seeds 4 and 17. Cause: `../held-detail-in-errored.md`, filed as solidjs/solid#5682.
- g-desk9-rx-opus-5 seed 7 (tab count): a Solid bug, `../removed-rows-return-blank.md`. The count is right; the list has a row with no text, which the fuzzer doesn't see. Starts with 4a36957fc (#5541).
- g-desk9-rx-opus-1 seed 8 (row title): not a Solid bug. #1 is renamed while the closed list on screen doesn't have it, so there is no row to guess on. An answer from before the rename then brings #1 in with its old title, beside a heading that shows the new one. The next list answer has the new title, but it waits for the newly selected issue, which is a consistent hold. A replay of the same steps gives the same screens on 889e7688c and 0f7af14ff.
- Correction (2026-12-27): five more seeds still failed here that had been put down to bugs fixed in this build: g-board-rx-opus-4 seed 11 and limit seed 8, g-board-rx-haiku-1 seed 15, g-board-rx-haiku-2 limit seed 12, h-board-rx-haiku-6 limit seed 5. See `../main-da97ee490/README.md`.
