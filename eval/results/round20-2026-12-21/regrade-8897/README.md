# Round 20: rx apps on Solid main 889e7688c (2026-12-22)

889e7688c contains the fixes for #5531 and #5532. Same apps, tests, probes and score as rescore-tests-2026-12-22.

| mean defects | ec9719273 | 889e7688c | apps now |
|---|---|---|---|
| board rx Opus | 0.33 | 0.50 | 1 0 2 0 0 0 |
| board rx Haiku | 10.00 | 9.83 | 1 0 47 1 4 6 |
| desk9 rx Opus | 0.33 | 0.33 | 1 0 0 0 1 0 |
| desk9 rx Haiku | 5.33 | 5.33 | 7 13 4 6 2 0 |

References 0 / 0. board-rx-haiku-3 is unfinished; without it board Haiku is 2.40 (2.60 before).

- haiku-5 limit seed 4 (#5532) is gone.
- board-rx-opus-1 limit seed 12 is new: a regression from #5533, filed as solidjs/solid#5543.
- board-rx-opus-3 limit seed 8: plain Solid repro in repro/ (loading-on-no-fallback-with-guesses-out), filed as
  solidjs/solid#5548. An older bug,
  fails on 3ac4e7b61 too.
- board-rx-opus-3 seed 11 ("0/0 done" under #5) looks like the same family. Not reduced to plain Solid.
- board-rx-haiku-4 seed 15 is as before (needs a write into a column that has not loaded).
- The three board Opus seeds and haiku-4 seed 15 still fail on 3f719984f.
- 8 of the 12 defects in the finished board Haiku apps, and 7 of haiku-2's 13 on desk9, are an old error that stays up
  until the new write is answered.
