# A memo created while an action's re-asks are out misses a later guess on the stores it reads

**Draft, not filed.**

## Setup

Two keyed `createOptimisticStore`s ("columns") sit over async signals. An action guesses on both stores, then `refresh`es both answers.

1. An action reorders a row inside one store. Its answer lands, so its two re-asks are now out.
2. While those re-asks are out, a `Show` mounts a detail that reads the same stores through three memos: one per store (`inDoing`, `inDone`) and one over both (`where`).
3. A second action guesses the row out of the first store and into the second.

## What happens

- **Actual:** both `For` lists show the guess (`#4` | `#5 #3`), but `where` still says "Doing". The screen disagrees with itself until the action settles; at rest it says "Done".
- **Expected:** "in Done", as soon as the guess shows.

## What the bug needs

- **Fixed by:** a single memo over both stores, mounting the detail before the first action, or answering the re-asks before selecting.
- **Plain repro:** `memo-misses-guess-after-select-during-reask.spec.tsx`. Run it in `packages/web/test`. It fails on main 3ac4e7b61.

## Found by

Round 20 board, rx-opus-3 seed 11 (minimal fuzz trail in `rx-opus-3-seed11.trail`). The app's detail panel reads the three column stores with one `findIndex` memo per column. The same tear ("detail column") also shows in rx-opus-6 seeds 11 and 12, and in rx-opus-3 seed 12; those are not confirmed to be this bug yet.
