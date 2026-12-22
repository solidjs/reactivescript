# Round 20: Exact arm re-run on Exact 3 (2026-12-22)

Exact pinned to expo/exact main 2feae0a7 (the Exact 3 rewrite; r20 used 8c742e6a). Harness port: harness/exact3.mjs
(arm `exact3`, prompt with contract.md + typescript.md + web/DATA.md trusted browser sources inline). References
reference/{board,desk9}/exact3 grade 0 (refgrades/). 24 runs (6 Opus + 6 Haiku per task), same tests, fuzz oracle
(8659277) and empty-input fix (6870860) as rescore-tests-2026-12-22; desk9 hidden/overlap from grades-srv/.

Mean defects per app (score.txt; after-left excluded, probe holds excused):

| | Exact 2 (8c742e6a, rescored) | Exact 3 (2feae0a7) |
|---|---|---|
| board Opus | 3.83 | 1.33 (1 1 1 1 3 1) |
| board Haiku | 20.00 | 17.67 (25 7 8 46 5 15) |
| desk9 Opus | 1.33 | 5.00 (9 3 9 5 2 2) |
| desk9 Haiku | 11.50 | 29.17 (27 18 25 60 19 26) |

Traced:
- board Opus: the only common failure is "two adds show both" (6/6): an accepted add shows above an add still out, so
  the pending card jumps when it lands. The same test fails in most non-rx Opus apps of r20 (open question since r15).
- board-exact3-haiku-4 is unfinished (13/26 visible: no test ids on the move/toggle/restore buttons).
- desk9 Opus: pending post/label not shown after switching issues and back (5/6), pending writes dropped from a list
  that reloads (opus-1, opus-3).
- desk9 Haiku: all 6 apps send writes through a `queue` mutation, so a later write waits for an earlier answer (two of
  them only for writes of the same kind). The
  fuzz oracle sees the guess with no write at the server ("open row missing" 37x, row assignee/title) and overlap tests
  that expect two writes out at once fail. Ruled 2026-12-22: a queued write is not a defect. Re-scored
  in ../rescore-serial-2026-12-22: desk9 Haiku 12.83. The numbers above are from before that ruling.
