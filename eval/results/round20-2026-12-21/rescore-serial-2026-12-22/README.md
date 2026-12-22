# Round 20: queued writes excused (2026-12-22)

Ryan, 2026-12-22: a serial write queue is not a defect, in any arm. Lost writes and tears still count.

- `tasks/{board,desk9}/probe-serial.mjs` makes two writes and checks whether the second is sent before the first
  answers. All 168 apps were probed (probes-serial/); 17 queue at least one pair. No rx app queues.
- Those 17 were graded again (grades/, grades-srv/). A test marked `[serial]` failed because the app held a write the
  test wanted out, and is excused. Every excused test matches a queue its app was shown to have. The fuzz oracle ran
  with `--serial`, which counts a write from the click.
- The other apps keep their scores. Before: score-before.txt. After: score-after.txt.

| mean defects | before | after | apps after |
|---|---|---|---|
| board Exact 2 Haiku | 20.00 | 14.33 | 18 13 7 16 13 19 |
| board Effect UI Haiku | 8.33 | 5.33 | 4 8 5 5 6 4 |
| desk9 Exact 2 Haiku | 11.50 | 6.50 | 20 1 8 1 2 7 |
| desk9 Exact 3 Haiku | 29.17 | 12.83 | 10 5 5 46 6 5 |

Every other arm and tier is unchanged. The serial probe timed out on board-exact3-haiku-4, which is unfinished.
