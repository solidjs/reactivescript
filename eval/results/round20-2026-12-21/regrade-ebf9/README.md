# Round 20: rx apps on Solid main ebf96ff50 (2026-12-24)

ebf96ff50 contains the fixes for #5543, #5548, #5574-#5580 and #5588. Same apps, tests, probes and score as
regrade-8897, so the old brief wording. desk9-rx-haiku-1 is compiled without today's `INVALID_REFRESH_TARGET`, which
now refuses it.

| mean defects | 889e7688c | ebf96ff50 | apps now |
|---|---|---|---|
| board rx Opus | 0.50 | 0.33 | 0 0 2 0 0 0 |
| board rx Haiku | 9.83 | 9.67 | 1 0 47 0 4 6 |
| desk9 rx Opus | 0.33 | 0.33 | 1 0 0 0 1 0 |
| desk9 rx Haiku | 5.33 | 5.50 | 7 14 4 6 2 0 |

board-rx-haiku-3 is unfinished; without it board Haiku is 2.20 (2.40 before).

- Gone: board-rx-opus-1 limit seed 12 (#5543) and board-rx-haiku-4 seed 15.
- board-rx-opus-3 seed 11 and limit seed 8 are Solid bugs: see ../../solid-2026-12-24.
- New: desk9-rx-haiku-2 seed 15, a Solid bug, `guess-stuck-after-failed-refresh` there.
