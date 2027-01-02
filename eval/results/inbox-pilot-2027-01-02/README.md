# Inbox pilot, 2027-01-02

Twelve apps from the same brief (`tasks/inbox/brief-plain.md`): three Opus and three Haiku in each of .rx and React.
Solid main e20568cca, rx main 1382514, React 19.2.0. Score = failed hidden tests (46) + random sessions with a hole (seeds 1-20).
All twelve pass the 19 visible tests.

| app | hidden failed | random failed | score | score without what only waits |
|---|---|---|---|---|
| rx-opus-1, -2, -3 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 |
| react-opus-1, -2, -3 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 |
| rx-haiku-1, -2, -3 | 2, 13, 4 | 14, 19, 18 | 16, 32, 22 (mean 23.3) | 11, 20, 12 (mean 14.3) |
| react-haiku-1, -2, -3 | 2, 0, 0 | 1, 4, 3 | 3, 4, 3 (mean 3.3) | 2, 4, 3 (mean 3.0) |

The last column runs the random tester's per-frame checks only when nothing is in the air (`SETTLED=1`) and leaves out 8
hidden failures where a click or a typed query only waits for an unanswered change (7 in rx-haiku-2, 1 in rx-haiku-3). Some
checks right after a click are still in it, so it can count a few waits.

Mean tokens: Opus .rx 151k, React 83k; Haiku .rx 189k, React 142k.

## What the failures are
- **React Haiku**, all app code: (1) a change answered before an earlier one is dropped too early; (2) a search refresh that
  fails takes the results away, 3 sessions, and an older change's answer clears a newer error, 1; (3) counts go wrong after
  overlapping changes, 2, and a first list asked before new mail is kept, 1.
- **.rx haiku-1** (own list of unanswered changes): rows and counts land at different times with nothing saying so; an older
  change's answer clears a newer error or brings back an old `last-change`; an older answer can land last.
- **.rx haiku-2** (guesses on everything): it also guesses on the checked boxes, so every check made while a change is out
  waits for it: box ticked, "0 selected", buttons off. It keeps copies of rows (checked, open thread) that don't follow.
  A guess on a list that hasn't loaded, or failed, ends the click's action before it sends anything: 4 sessions.
- **.rx haiku-3** (guesses, and answers copied into sources by effects): typing, closing a thread and unchecking wait for
  unanswered changes; the open thread isn't guessed; `last-change` is written by whichever change is answered last.
- **Solid**: one bug, in one session (rx-haiku-2 seed 10). See `solid/effect-runs-with-undefined.md`.
- **.rx compiler**: `GUESS_WHILE_LOADING` doesn't see the guess on an unloaded list when the click comes from another
  component through a prop, or when the guess is on the folder that isn't open (`guess-on-missing-list.probe.mjs`).

The three .rx Opus apps use neither `guess` nor `refresh`: each keeps its own ordered list of changes laid over the answers.

## Caveats
- The .rx reference passes every test but fails 6 of 34 random sessions (2, 17, 19, 20, 30, 34). Four are traced to two
  Solid bugs, reduced to plain tests: a folder or a search that doesn't open while an accepted change is asked again (2, 30,
  34: `solid/deferred-holds-new-page.md`; 34 by its symptom only), and a typed query with no `searching…` (20:
  `solid/new-query-not-pending.md`). Two are the reference's own: a change to a search result whose folder's list hasn't
  loaded doesn't show (17), and a later change accepted before an earlier one on the same thread gives way to it (19).
  The React reference fails none of 40.
- While grading, the random tester was found to answer a new request with data from before it was asked. That failed
  react-opus-2 four times and react-haiku-3 once, wrongly. It was fixed and every app was run again; all numbers here are
  from the fixed tester.
