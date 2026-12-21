# A list mounted after a guess, while an earlier action's re-asks are out, shows the guessed-away row with empty text

**Draft, not filed.** It may share a root with solidjs/solid#5514, so recheck it after that fix.

## Setup

Two keyed `createOptimisticStore`s, To do and Doing, each over an async `createSignal`. A move action guesses on the stores, awaits, then refreshes both answers.

## Steps

1. A reorder inside Doing is answered, so both columns are re-asked.
2. While those re-asks are out, #4 is guessed out of Doing and into To do. Doing's re-ask then lands, still containing #4, because the server hasn't taken the move yet. The Doing column correctly shows only #3.
3. Select #4. The detail mounts a `For` over each store under an `Errored`, and each row is `<Show when={c.id === sel()}>`.

## Expected

The detail shows "#4 Deploy in To do".

## Actual

The detail shows "#4 Deploy in To do" and also "# in Doing": the Doing list gives the guessed-away #4 a row, with empty text.

## Notes

- The `Errored` around the detail is needed for it to show.
- Plain repro: `list-mounted-after-guess-shows-blank-row.spec.tsx`. It fails on main 3ac4e7b61.

## Found by

board-rx-opus-6, limit fuzz seed 5 (`rx-opus-6-limit5.min`). Seed 15 (`rx-opus-6-limit15.min`) looks like the same family. There, the detail remounts when Done answers after failing, and its Done list misses #4, which a guess had moved into Done.
