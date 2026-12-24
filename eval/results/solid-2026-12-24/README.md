# What was left after Solid `ebf96ff50` (2026-12-24)

The step lists of `../error-advice-2026-12-22/trace-2026-12-23/steps` that still failed on Solid main `ebf96ff50`, each
replayed, cut down, and rewritten in plain Solid.

| steps | cause |
| --- | --- |
| board-rx-opus-6 12 | Solid: `second-guess-held-selection` (solidjs/solid#5622) |
| board-rx-opus-4 11, limit 8 | Solid: `opened-content-old-answer` |
| board-rx-haiku-1 limit 15 | Solid: `projection-misses-guess` |
| board-rx-haiku-2 limit 12 | Solid: `guess-over-failed-value` |
| desk9-rx-haiku-4 1 | Solid: `effect-misses-guess` |
| board-rx-haiku-6 17, limit 5 | Solid: `placeholder-beside-answer` |
| board-rx-haiku-6 15, limit 15 | the app: it guesses into a checklist that hasn't loaded, from a button outside that checklist's `loading`. The compiler should have refused it (`nested-loading-cover.patch`) |
| desk9-rx-haiku-3 13, 15 | the app: Related sits in a `loading` without `on(title)`, so a guessed title waits for its search |
| desk9-rx-opus-4 3, 18 | the app: a write log kept by hand |
| r20 board-rx-opus-3 11 | Solid: `opened-content-old-answer`, here under a `<Loading on>` and an `<Errored>`. In plain Solid this shape fails with the production `solid-js` build and passes with the dev build |
| r20 board-rx-opus-3 limit 8 | Solid: `condition-misses-guess` |
| r20 desk9-rx-haiku-2 15 | Solid: `guess-stuck-after-failed-refresh` |
| board-rx-opus-4 13, limit 5 | the app: it reads the failed To do column before the card's own |

`pending-after-guess` (solidjs/solid#5621) came from checking the new briefs. Each `.md` is an issue draft and each test
beside it fails on `ebf96ff50`, and on solidjs/solid#5619 (`8f646976d`).
