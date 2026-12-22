# Does the new error advice make agents write more defects? (2026-12-22)

24 new `.rx` apps (board and desk9, 6 Opus + 6 Haiku each) with round 20's prompt, compiler, tests and Solid build
(889e7688c). Only the error advice in the docs differs (`err-advice.patch`): a plain `err := ""` at the action's start plus
an "optional" `guess err := ""`, in place of `onFlush(() => { err := "" })`.

| tests that the old error goes when a new try starts | round 20 | new advice |
| --- | --- | --- |
| Haiku apps with a failure (of 12) | 4 | 8 |
| Haiku failures | 17 | 37 |
| Opus failures (12 apps) | 0 | 0 |

- Cause: the 8 apps wrote the plain clear and left the guess out (one kept it for one error only). A plain clear lands when
  the action ends, so the old error stays up until the server answers; both briefs ask for it to go at the start.
  Three of round 20's four failing apps had made the same mistake (the fourth was unfinished).
- `swap/G-*`: the same apps with `guess err := ""` added after each clear and nothing else changed (not run on the
  unfinished board haiku-5). All of these failures go.
- No app had the opposite fault, a guess without the plain clear (the old error would come back after a save that worked).
- `swap/A-*`: board Opus 1, 4 and 6 have fuzz holes and use the guess. With `onFlush` clears instead the same seeds find
  the same holes, so the guess does not cause them.
- Not comparable on the totals: round 20's Opus runs were Opus 5.5, these are a newer Opus. Haiku is the same model.
- desk9 Opus 3 and 6 (7 defects each) and two tests of 5: the app says "loading" for the new list or issue until the write
  out ends (read from app 3's messages and the same code in 5 and 6). They clear with `onFlush`. A labelled hold, which the
  hold probes do not recognise.
- board haiku-5 ran out of test runs unfinished (84). Its first run had seen the project chat about this advice, so it was
  thrown away and rerun (`apps/tainted-board-rx-haiku-5`).
- Open: desk9 Opus 5 reported the page running out of memory on two overlapping renames before its last edit; desk9 Opus 2
  has page error NotReadyError on 3 fuzz seeds.

## The reworded advice (`reworded/`)

The guide no longer calls the guess optional: the plain clear waits, and the guess is what hides the old error when the new
try starts (`reworded/err-wording2.patch`, on top of `err-advice.patch`). 12 new Haiku apps, everything else as above.

| Haiku, 12 apps | round 20 (`onFlush`) | "optional" guess | reworded |
| --- | --- | --- | --- |
| apps where the old error stays up | 4 | 8 | 0 |
| failed old-error tests | 17 | 37 | 0 |
| mean defects, board / desk9 | 9.83 / 5.33 | 18.17 / 4.50 | 5.67 / 2.17 |

- All 12 apps use the guess for every action's error, with the plain clear beside it.
- The means are dominated by single apps (board: 47 of round 20's, 84 of the second set's, 28 of this one's), so only the
  old-error rows are a finding.
- Five apps have fuzz holes. With `onFlush` clears instead the same seeds find the same holes (`reworded/swap`).
- board haiku-5's 27 holes are one fault: a column's heading counts cards that are not shown yet.
- board haiku-1's search reached the hidden test files and printed three lines about buttons, none about errors. Kept.
