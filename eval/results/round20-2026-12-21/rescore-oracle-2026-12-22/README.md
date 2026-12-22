# Round 20 re-scored with the 2026-12-22 board fuzz oracle

Ryan OK'd (2026-12-22) fixing the board fuzz oracle (harness/fuzz-board.mjs, commit 8659277) and re-scoring every arm with it:
- B5b: a column whose fetch failed and then answered while other writes are still in the air may keep the detail's error frame until nothing is in the air.
- B5c: the every-card count check is skipped while writes are in the air, a column has failed, and the detail doesn't name the card it shows.

Same Solid build as regrade-ec97 (main ec9719273). Every board desk (72 apps + 6 refs) re-ran `fuzz` (20 seeds) and `fuzz limit` (20 seeds, --limit); outputs in fuzz/. grades/ = round grades (rx from regrade-ec97) with those two sections replaced; hidden/overlap/limit tests, probes and desk9 are unchanged. ref/ = the 6 board refs: all 0/20 and 0/20.

Board, mean defects per app (old = regrade-ec97 for rx, round grades otherwise):
| arm | Opus old → new | Haiku old → new |
|---|---|---|
| rx | 0.83 → 0.33 | 10.17 → 10.00 |
| React, Exact, XState, Effect UI, vanilla | unchanged | unchanged |

Seeds dropped (all rx): opus-1 s13 + L8 (count check against a held card behind the error fallback), opus-6 L15 (error frame kept while the failed column's answer is held), haiku-3 one seed. Still caught: opus-3 s11 (solidjs/solid#5531) and opus-3 L8 (real tear: #2's heading over #4's checklist after #2's checklist fetch failed; untraced). No non-rx seed changed in either direction.
