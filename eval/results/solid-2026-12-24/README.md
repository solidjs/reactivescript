# What was left after Solid `ebf96ff50` (2026-12-24)

The step lists of `../error-advice-2026-12-22/trace-2026-12-23/steps` that still failed on Solid main `ebf96ff50`, each
replayed, cut down, and rewritten in plain Solid.

| steps | cause |
| --- | --- |
| board-rx-opus-6 12 | Solid: `second-guess-held-selection` (solidjs/solid#5622) |
| board-rx-opus-4 11, limit 8 | Solid: `opened-content-old-answer` (solidjs/solid#5635), then `opened-detail-old-items` (solidjs/solid#5721), then `old-items-new-card` (solidjs/solid#5759) for limit 8 |
| board-rx-haiku-1 limit 15 | Solid: `projection-misses-guess` (solidjs/solid#5636), then `rows-beside-answer` (solidjs/solid#5723), then `rows-beside-failed-answer` (solidjs/solid#5758) for seed 15 |
| board-rx-haiku-2 limit 12 | Solid: `guess-over-failed-value` (solidjs/solid#5639), then `failed-list-asked-again` (solidjs/solid#5722) |
| desk9-rx-haiku-4 1 | Solid: `effect-misses-guess` (solidjs/solid#5637) |
| board-rx-haiku-6 17, limit 5 | Solid: `placeholder-beside-answer` (solidjs/solid#5638), then `old-id-new-title` (solidjs/solid#5724) for limit 5 |
| board-rx-haiku-6 15, limit 15 | the app: it guesses into a checklist that hasn't loaded, from a button outside that checklist's `loading`. The compiler should have refused it (`nested-loading-cover.patch`) |
| desk9-rx-haiku-3 13, 15 | the app: Related sits in a `loading` without `on(title)`, so a guessed title waits for its search |
| desk9-rx-opus-4 3, 18 | the app: a write log kept by hand |
| r20 board-rx-opus-3 11 | Solid: `opened-content-old-answer` (solidjs/solid#5635), here under a `<Loading on>` and an `<Errored>`. In plain Solid this shape fails with the production `solid-js` build and passes with the dev build |
| r20 board-rx-opus-3 limit 8 | Solid: `condition-misses-guess` (solidjs/solid#5634) |
| r20 desk9-rx-haiku-2 15 | Solid: `guess-stuck-after-failed-refresh` (solidjs/solid#5633) |
| board-rx-opus-4 13, limit 5 | the app: it reads the failed To do column before the card's own |

`pending-after-guess` (solidjs/solid#5621) came from checking the new briefs. Each `.md` is an issue draft and each test
beside it fails on `ebf96ff50`. #5633-#5639 also fail on `a362d58b8`, where #5621 and #5622 are fixed, and on solidjs/solid#5619 (`e760ab546`).

Found later, on main `a32408845`, both from board-rx-opus-6:

| run | cause |
|---|---|
| board-rx-opus-6 15 | Solid: `held-answer-under-guess` (solidjs/solid#5703), since solidjs/solid#5596 |
| board-rx-opus-6 12 | Solid: `moved-card-stays-in-list` (solidjs/solid#5704), also on `889e7688c` |

Found on main `2bed5c68c`, both from desk9-rx-opus-6 12:

| cause | |
|---|---|
| `pick-in-action-waits` (solidjs/solid#5789) | since solidjs/solid#5739 |
| `closed-row-comes-back` (solidjs/solid#5790) | also on 2.0.6 |

Both are fixed on main `5b21d70ac` (`main-5b21d70ac/`). Found there, all three unreleased regressions:

| cause | |
|---|---|
| `guess-never-ends` (solidjs/solid#5844) | since solidjs/solid#5824; 13 runs |
| `moved-row-wrong-title` (solidjs/solid#5845) | since solidjs/solid#5778; 5 runs |
| `edits-never-go-away` (solidjs/solid#5846) | since solidjs/solid#5731; from a random tester |

The fix for these, solidjs/solid#5848, is on main `ff0c2cf15`. All three tests pass and so do the 13 runs of `guess-never-ends`. The 5 runs put down to `moved-row-wrong-title` still fail:

| runs | cause |
|---|---|
| board-rx-opus-2, -3 and -4 10; g-board-rx-opus-4 10 | the rest of solidjs/solid#5845: `moved-row-beside-list.spec.tsx`, the same test with a list in the detail in place of a text. They pass with the source change of solidjs/solid#5847 on `cece03431` |
| g-board-rx-haiku-1 limit 15 | `limit-misses-second-guess` (solidjs/solid#5861), also since solidjs/solid#5778 |

Newly failing there: g-board-rx-haiku-6 14, g-board-rx-opus-6 limit 17, desk9-rx-opus-5 14 and desk9-rx-haiku-1 14, all `toggle-while-switching` (solidjs/solid#5860), since solidjs/solid#5841. All nine fail the same way on `cece03431`. Results: `main-ff0c2cf15/`.

The rest of `moved-row-wrong-title`, `limit-misses-second-guess` and `toggle-while-switching` are fixed on main `0ae98a423`. All nine runs pass, and nothing newly fails in the 62 apps against `2bed5c68c`. Results: `main-0ae98a423/`.
