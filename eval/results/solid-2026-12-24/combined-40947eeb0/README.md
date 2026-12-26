# Solid's seven fixes together (40947eeb0)

Tested before merge, against main 9f98d758a and the older builds the apps were first graded on.

- Repros of #5633-#5639: all pass, in dev and production builds.
- Solid's suites: signals 7838 pass. Web has 3 failures, the same 3 as main a362d58b8 (single-attribute-equal-write x2, spread-call-no-prev-4964).
- References (board rx-regions, desk9 rx): 0 defects.
- Round 20 .rx apps (`grades/`), mean defects, before -> now: board Opus 0.33 -> 0.00, board Haiku 9.67 -> 9.67, desk9 Opus 0.33 -> 0.33, desk9 Haiku 5.50 -> 5.33.
- 36 apps from the error-advice runs, fuzz only (`extra/`, compared with 889e7688c in `extra-vs-889e7688c.out`).

One regression: g-board-rx-opus-6 seed 7 and limit seeds 4 and 17 pass on main and fail here. Each fix was tested alone: only #5634's (5e4eef0f9) fails them. The other six merged without it pass. Steps for seed 7: land fetchCards:todo; up #2; select #1; land fetchCards:done; land moveCard:2,todo,0; select #5. Plain test: `../held-detail-in-new-list.md`. CORRECTED 2026-12-26: that test fails only with #5634's fix, not on main (see its note); main has the same tear only in another landing order.

Also on main, not from this branch:

- g-board-rx-opus-3 limit 15: crash, `../held-error-crash.md`.
- g-desk9-rx-opus-1 seed 8: row title "Login fails", server "Delta". Not traced.
- g-desk9-rx-opus-5 seed 7: tab says Issues (1), 0 open rows. Not traced. Steps: land fetchIssues:open; row-close 1; row-assign 0; row-close 0; land closeIssue:1; fail closeIssue:3; row-close 0.
- h-board-rx-haiku-5: 27 -> 28 failures against 889e7688c. Not looked at.
