# Round 20: board v2 + desk9, 2026-12-21 (exploratory)

Ryan, 2026-12-21: "grab the latest and the latest solid and run the next round with both board and desk9". Not for publishing.

- **Tasks:** board v2 (`tasks/board`) and desk9.
- **Arms:** rx, React, Exact (`contract`), XState, Effect UI (`effectui`, new; it replaces Foldkit, which is dropped) and vanilla.
- **Runs:** 6 Opus + 6 Haiku runs per arm and task, 144 in all, in seed-20 order (`order.txt`). `--brief plain --inline-docs`. All finished. board-rx-haiku-3 ended unfinished, passing 12/26 of its visible tests; it is scored as is. Odd things agents reported are in `agent-notes.txt`.
- **Builds:**
  - Solid main 3ac4e7b61; rx main cf4b862 (#130) with rxc rebuilt.
  - effect 4.2.1; Exact 8c742e6a; Stately docs as round 19.
- **Vanilla prompts:** fixed before this round (51ff8bf). With `--inline-docs`, the vanilla arm read a prompt entry that did not exist, so the round 15 and round 19 vanilla prompts had unfilled placeholders.
- **References:** all 12 grade 0 (`ref/`). The Effect UI desk9 reference's two overlap failures are framework holds, and its probes excuse them.

## Grading

- **Board:** `TASK=board FUZZ_ROUND=--r15 LIMIT=1 grade.sh`, giving `grades/`.
- **Desk9:** `FUZZ_ROUND=--r15 grade.sh`, giving `grades/`. The hidden and overlap tests were then run again against a server that answers a decline's re-asks, giving `grades-srv/` (see below). The score uses that version.
- **Hold probes** (`probes/`) ran for every app:
  - board: the round 19 set;
  - desk9: holds9, holds9-reopen and holds9-effectui.

  A test the app passes as a consistent hold is not counted, nor is the "after the page was left" family.

### The desk9 decline fixture (new, taken by default)

The desk9 tests date from round 15, when the guide re-asked inside the `try`. They never answer the re-ask that follows a decline.

Since 2026-12-05 the guide re-asks after the `try`, accepted or declined, and a guess stays until that answer lands. So every rx desk9 app held its declined guess until the test timed out, failing 14 to 19 decline tests each:
- raw rx desk9 means: Opus 18.33, Haiku 16.50;
- rx desk9 reference: unaffected, because it still re-asks inside the `try`.

`tasks/desk9/server.mjs` does for desk9 what the board v2 fixtures have done since 2026-12-05. After a decline, it answers each re-ask the decline started with the server's last answer. In between, the screen must stay as before or already be settled.

Results with the new fixture:
- All six desk9 references: still 0.
- Other arms: practically unchanged.
- One Effect UI app's run collapsed partway (a flake). It was rerun, and the rerun matched its original grades.

## Score (defects per app; `score.txt`, raw in `score-raw.txt`, per app in `score-detail.txt`)

| Tier | Arm | board | desk9 |
|---|---|---|---|
| Opus | rx | 2.33 | 0.33 |
| Opus | React | 2.17 | 3.67 |
| Opus | Exact | 6.33 | 1.33 |
| Opus | XState | 4.67 | 2.33 |
| Opus | Effect UI | 1.83 | 2.17 |
| Opus | vanilla | 1.83 | 4.50 |
| Haiku | rx | 10.17 (2.60 without the unfinished haiku-3) | 5.33 |
| Haiku | React | 7.00 | 11.50 |
| Haiku | Exact | 21.33 | 11.50 |
| Haiku | XState | 6.67 | 16.33 |
| Haiku | Effect UI | 8.67 | 15.50 |
| Haiku | vanilla | 4.50 | 11.33 |

Not traced yet, so these are preliminary.

## Tracing so far

### Board rx Opus (14 defects, all fuzz seeds)

The four affected apps (opus-1/3/4/6) grade the same on the previous Solid main 27da372c4, so none of this is new with this build.

- **Solid bug, filed as solidjs/solid#5514: "detail column" (opus-3 s11).**
  - The detail panel mounts while an earlier action's re-asks are out. It reads the column stores through one memo per column.
  - A later move guess then shows in the columns but not in that memo. The screen disagrees with itself until the action settles.
  - Plain repro: `repro/memo-misses-guess-after-select-during-reask.spec.tsx`.
  - Likely the same family: opus-6 s11 (same 7-step trail), opus-3 s12 and opus-6 s12 (selection made while re-asks are out, then guesses). Trails were cut down but not checked separately; recheck after the fix.
- **"page error: declined" (opus-1 s16, opus-3 s16).**
  - Trail: Doing fails, a To do reorder is accepted, retry Doing, then click To do's `right` (`repro/rx-opus-1-seed16.trail`).
  - The click handler reads Doing's rows (`realCount(props.nextRows)`) while Doing's re-ask after its failure is out. The read throws the shown error, uncaught (a CDP pause on the uncaught exception shows `read → throwShown` from the handler).
  - The button's `disabled` guard reads Doing's answer and should have kept it off. Before the retry both `right` buttons are disabled; after it, only the reordered card's (#2) turns on, while #1's stays off.
  - So it looks like the element-mounted-during-a-re-ask family (#5509, #5514): #2's row was moved by the reorder guess.
  - Reduced to plain Solid: `repro/guard-turns-on-in-guessed-row-after-reask.spec.tsx`, with the draft issue in `repro/issue-guard-turns-on.md`.
- **"count" (opus-1 s13): probably an oracle false positive.**
  - Doing fails, so the detail shows its errored fallback ("can't be shown", B5), and a later select is held (B3).
  - The detail still shows card 4's checklist. The oracle can't tell which card is shown and checks the newly clicked card.
- **Limit-fuzz seeds:** each was cut down to 8 or 9 steps (`repro/rx-opus-*-limit*.trail`), and none needs the Doing limit or the second user.
  - Each one selects a card while an earlier action's re-asks or a failed fetch are out, and then checks the detail.
  - opus-6 L10 ("two views": the detail shows an empty title, "#", in Doing) has the #5514 shape.
  - opus-4 L12 and opus-1 L8 ("count") have the held-detail shape of opus-1 s13.
  - All are to be rechecked once #5514 is fixed. opus-6 L5 and L15 are not cut down yet.

### desk9 rx Opus

- **opus-1, "a failing list leaves the detail alone": agent code.** A detail button's `disabled={issuesAns == null}` reads the list answer inside the detail's `errored` region, so a list failure shows as a detail error.
- **opus-5:** one fuzz seed, not traced.

### Other arms and Haiku

Not traced yet (as in round 19).

The rx Haiku agent-reported "null-field path guess doesn't show" (desk9 opus-2/opus-6 notes) did not reproduce: desk9-rx-opus-1 guesses `issues[i].assignee` from null and passes the assign tests.
