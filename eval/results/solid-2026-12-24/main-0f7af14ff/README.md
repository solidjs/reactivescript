# Solid main 0f7af14ff, with the fixes for #5633-#5639, #5651 and #5652

- Repros of all of them pass. Signals suite passes (7931). Web: 3 failures in this setup only; Solid's own CI is green.
- References: 0 defects.
- Round 20 .rx apps (`grades/`): every result is the same as on the combined branch. Mean defects: board Opus 0.00, board Haiku 9.67, desk9 Opus 0.33, desk9 Haiku 5.33.
- 36 extra apps (`extra/`): the g-board-rx-opus-3 crash (#5652) is gone.
- Still failing because of Solid: g-board-rx-opus-6 seed 7, limit seeds 4 and 17. Cause: `../held-detail-in-errored.md`, filed as solidjs/solid#5682.
- Not traced: g-desk9-rx-opus-1 seed 8, g-desk9-rx-opus-5 seed 7.
