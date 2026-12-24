# What the briefs may ask of the user's experience

Reviewer notes, never shown to agents. Approved by Ryan on 2026-12-24, and in both briefs since then. From Ryan: the benchmark doesn't need to be UX-neutral, it needs to
be implementation-neutral. A brief may hold a UX opinion if we can defend it without naming a framework. It may not
prescribe one way of showing it when another way serves the user as well.

## The principles

| | Principle | Why a user cares |
| --- | --- | --- |
| U1 | Useful content on screen doesn't disappear unnecessarily. | They lose their place, and what they were reading. |
| U2 | Old data is never mistaken for what was just asked for. | They act on the wrong record. |
| U3 | Every interaction gets immediate feedback. | Without it they click again, or think the app is broken. |
| U4 | Independent parts stay usable. | One slow or failed request shouldn't stop other work. |
| U5 | Failures are visible and recoverable. | They need to know a change didn't stick, and how to try again. |

A requirement stays in a brief if it follows from one of these. Where they allow several designs, the brief names the
outcome and the tests accept each design.

## What stays

- **Search continuity** (desk9, help page): results stay until new ones replace them (U1), the line names the query they
  answer (U2), and `searching…` shows meanwhile (U3).
- Writes show straight away (U3), and a declined one goes back with its message (U5).
- `loading` the first time something loads, when there is no earlier content to keep (U3).
- A failed column, list or panel leaves the others working (U4).

## What changed

### 1. When an old error goes away

Clearing it at the click and keeping it until the next answer are both defensible. Losing it, or leaving it up after a
success, is not (U5).

- Before: "A move error is cleared when the next move starts."
- Since 2026-12-24: "**Once a later move is accepted, an earlier move's error is gone. If the later move is declined, its error
  shows instead.** Until the later move is answered, the old error may stay or go."

The same words for every other write: add, rename and item errors on board; assignment, rename, close, post, label, row
and settings-save errors on desk9. "Cleared when another card (issue) is selected" stays: the old card's error beside
the new card would be mistaken for the new one's (U2).

### 2. Selecting something else, or switching a filter

Replacing the content with `loading …` and keeping the old content until the new is ready are both defensible. Mixing
them (U2) and showing nothing at all after the click (U3) are not.

- Before: "While it loads: `loading checklist`."
- Since 2026-12-24: "**The first time, while it loads: `loading checklist`. When another card is selected, either show that at once,
  or keep the previous card's whole detail (its heading, column and checklist together) until the new one is ready, with
  the word `loading` somewhere in `detail` meanwhile.**"

On desk9, the same for the issue list when the filter changes, for the detail with its comments, labels and related help
when another issue is selected, and for the help pane when another hit is selected (where the `> ` mark moves with the
pane, or the pane says `loading…`).

### 3. Retrying after a failure

- Before (board): `loading` replaces the error at once.
- Since 2026-12-24: "**After `retry-<column>` is clicked, the column shows `loading`. The error may stay beside it until the new
  answer.**" The heading keeps no count until the column has loaded.

The same for `retry`, `retry-item` and `retry-load` on desk9.

On desk9 this is a new requirement. Its brief asked for a retry but said nothing about what shows meanwhile, and no test
looked. The `.rx` reference showed the old failure with no sign of the retry, which breaks U3, so it was fixed too.

## How the tests check it

- `tasks/desk/switch.mjs` and `tasks/board/switch.mjs` hold the shared checks. After a switch, a test takes either the
  new content's loading text or the previous content whole with `loading` beside it. It then answers what the app asked
  and expects the new content.
- An error test starts the next write, accepts it, answers what the app asks again, and only then requires the error gone.
- The tests of desk9's earlier steps (tracker, rename, close, comments, labels, search, settings, related, rows) are
  shared, so they accept more than those tasks' own briefs, which haven't changed.
- The fuzzers accept a kept detail with a loading sign (B7, A6). They used to excuse a silent one too, because they
  looked for requests in the air after the click, when the click's own request was already there. They now look before it.

## Effect on the arms

- Every change but two adds an accepted design. The two that ask for more are desk9's loading text after a retry
  (three tests) and the fuzzers' silent-hold fix. Both apply to every arm.
- An app that holds the old content silently still fails, `.rx` included. A plain Solid hold with no sign that
  something is loading breaks U3.
- Scores from a round with the new wording can't be compared directly with round 20.
