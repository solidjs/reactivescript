# Board v2 round (exploratory), 2026-12-19

Ryan, 2026-12-18: run on Solid main, and don't publish. He picked "board only, all six arms".

- **Task:** board v2 (`tasks/board`). The server enforces the Doing limit and a second user moves cards. Brief commit 053803c adds two sentences: the board is shared, and the server enforces the limit.
- **Builds:**
  - Solid main d01c7bb98 for the rx arm.
  - rxc at the repo HEAD.
  - Exact 8c742e6a (pinned as in round 15; current Exact has no `scripts/exact.mjs`).
  - Foldkit 0.170.0.
  - Stately docs 7ee0c60.
  - Every arm used `--inline-docs`, as in round 15.
- **Runs:** 6 arms × (6 Opus + 6 Haiku) = 72 runs, in seed-19 order (`order.txt`). Each run was a general-purpose subagent that read its desk's `.prompt`. All runs finished. No agent called a thread tool. board-foldkit-haiku-3 deleted its `arm` file; it was restored before grading.
- **References:** all six grade 0 on the v2 tests: visible 26, hidden 45, overlap 26, limit 3, fuzz 0/20, second-user fuzz 0/20.
- **Grading:**
  - `TASK=board FUZZ_ROUND=--r15 LIMIT=1 grade.sh` gives the hidden and overlap tests, 20 fuzz seeds, the limit tests and 20 second-user fuzz seeds (`grades/`).
  - Overlap was rerun with the 7e14571 test fix (`overlap2/`). An overlap test that answered only To do left an app that re-asks all three columns waiting forever.
  - Hold probes ran for every arm (`probes/`). A test the app passes as a consistent hold in a probe is not counted (Ryan, 2026-11-25).
  - The "after the page was left" family is excluded (Ryan, 2026-11-17).
- **Score:** `score.txt`, and `score-raw.txt` without those exclusions (`python3 score.py <r19 dir>`).

## Tracing so far (rx Opus)

- **Agent pattern, rx-opus-6 limit seed 6 and rx-opus-4 seed 10.** A move button's `disabled` reads a column's answer (`doingAns == null ? -1 : …`). While that answer is re-asked after a write, the button holds the old state, so a To do card's `right` stays enabled while Doing shows 3. Reading `latest doingAns` fixes both seeds.
- **Solid bug, rx-opus-4 seed 11 (a card shown in Doing and Done).** The store is right, but the screen reading it keeps the previous length after the last guess. The plain-Solid jsdom repro is `repro/guess-hidden-after-reasks-answered-together.spec.tsx`, with the draft issue in `repro/issue-guess-hidden.md`. Three things are all needed to trigger it:
  - a memo over all three stores under `Show` on the selection;
  - an `onFlush` that clears the selection;
  - one answer settling two re-asks of the same key.
- **Solid bug, rx-opus-4 limit seed 8 (card 2's heading over card 4's checklist).** The checklist is re-asked after a toggle while a move is still out. The selection then goes to `null` and to card 2. The checklist shows that it is loading card 2, and when that fetch fails it shows card 4's list again instead of the error. A plain-Solid browser copy of the app (`trace/sol3`, not kept) goes back the same way and says the card can't be found. The plain-Solid jsdom repro is `repro/failed-fetch-brings-back-previous-list.spec.tsx`, with the draft issue in `repro/issue-failed-fetch-previous-list.md`.
- **Not traced yet:**
  - rx-opus-2 limit seed 19 (count tear);
  - rx-opus-3 seed 16 (placeholders left at rest). The screen disagrees with itself at rest: the checklist rows still show "docs 5 (adding…)" and "ship 6 (adding…)", but the progress line under them, which reads the same store, says "0/3 done". The rows list stays stale while the store is right, the same family as the first bug. It is not reduced yet; recheck it once that bug is fixed.

  These will be rechecked once the bugs above are fixed.

## Regrade on Solid main ef4b5ae2a (2026-12-20)

#5484 and #5485 were fixed by #5486. The rx reference and the 12 rx apps were regraded on ef4b5ae2a, with hold probes: `regrade-ef4b/`. The other arms don't run on Solid.

| Tier | Before | After |
|---|---|---|
| Opus | 1.00 | 0.83 |
| Haiku | 4.17 | 3.50 |

The rx reference is still 0. The rx-opus-4 limit seed 8 hole and four failing tests in rx-haiku-4 are gone.

rx-opus-4 seed 11 still fails. The plain-Solid repro for it is `repro/guess-hidden-after-move-in-of-other-store-row.spec.tsx`, with the draft issue in `repro/issue-guess-hidden-move-in.md`. It's the same symptom as #5484: the store has the guess, but the count on screen is stale. This time the trigger is a guess that moves another store's row into the column.

Finding it needed one more step. The hand-written plain-Solid copies of the app didn't reproduce it, and I didn't pin down why. The compiled .rx output did reproduce it once it ran over a small plain-Solid stand-in for the runtime, in a browser and in jsdom. I cut that down to the repro.

## Regrade on Solid main abf70a4db (2026-12-20)

With the #5487 fix (#5488) in, `regrade-abf7/` holds the regrade. The #5487 and #5484 repros pass, and the rx reference still grades 0. Scores are unchanged (Opus 0.83, Haiku 3.50). rx-opus-4 seed 11 still fails one step later: card 5 moves back from Doing to Done, and the Doing heading keeps the old count. Reduced to `repro/second-guess-hidden-after-reask.spec.tsx` (plain Solid; it also fails on ef4b5ae2a). The issue draft is `repro/issue-second-guess-hidden.md` (not filed).

## Regrade on Solid main 278e2f94a (2026-12-20)

With the #5490 fix (#5491) in, `regrade-2789/` holds the regrade. The repros for #5490, #5487 and #5484 pass. #5485's repro now passes after its test was changed to accept a whole hold on card 4 (the toggle's re-asks are still out). The rx reference still grades 0. rx-opus-4 seed 11 is fixed, so Opus goes from 0.83 to 0.67 (apps 0 1 1 1 0 1). Haiku is unchanged at 3.50. Still failing: rx-opus-3 seed 16 (checklist rows stale against progress) and rx-opus-2 limit seed 19 (card count stale against progress). Both are untraced. rx-opus-4 seed 10 and rx-opus-6 limit seed 6 are the agent pattern described above.

## Regrade on Solid main 12369f247 (2026-12-20)

With the #5493 fix (#5497) in, `regrade-1236/` holds the regrade, and all five filed repros pass. rx-opus-2 limit seed 19 is fixed, so Opus is 0.50 (apps 0 0 1 1 0 1). Haiku is unchanged at 3.50, and the reference is 0. Of the rx Opus failures, only rx-opus-3 seed 16 (checklist rows stale against progress) is left untraced. The other two are the agent pattern where `disabled` reads the answer.
