# A disabled guard over a failed answer turns on, after a second refresh, in the row a held guess moved

**Draft, not filed.**

## Setup

- **Columns:** two keyed `createOptimisticStore`s over async signals, "todo" and "doing". Doing's fetch fails.
- **Rows:** each To do row has a button with `disabled={doing.ans() == null}` inside an `Errored` whose fallback is a disabled button. While Doing has failed, both rows show the disabled fallback.

## Steps

1. An action reorders To do (it guesses the list, moving row #2 to the top), is accepted, and `refresh`es both answers. To do's re-ask keeps the guess held.
2. `refresh(doing.ans)` again (a retry button), while Doing's re-ask is still out.

## What happens

- **Actual:** row #2's button is enabled, while row #1's stays disabled. Doing has no answer, so a click on #2 reads Doing's rows and throws the shown error, uncaught.
- **Expected:** both buttons stay disabled (or both show the fallback) until Doing answers.

## What the bug needs

It passes:
- without the retry;
- or if the action re-asks only Doing (then the guess drops before the retry).

It fails on main 3ac4e7b61.

## Repro and source

- **Repro:** `guard-turns-on-in-guessed-row-after-reask.spec.tsx`.
- **Found by:** round 20 board, rx-opus-1 seed 16 and rx-opus-3 seed 16 ("page error: declined", trail in `rx-opus-1-seed16.trail`). A CDP pause on the uncaught exception shows the click handler's `realCount(props.nextRows)` reading the failed Doing store.
