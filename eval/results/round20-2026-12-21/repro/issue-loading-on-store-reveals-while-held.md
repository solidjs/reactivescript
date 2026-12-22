# Loading on(key) over a keyed optimistic store reveals its content while the key switch is held (#5519 follow-up)

This is the #5519 repro with one change: the checklist is a keyed `createOptimisticStore(async () => ...)` instead of an async `createSignal`. That is the shape a checklist takes once its items accept guesses.

**Behaviour.**
- The signal version now passes on main.
- The store version still fails.
- When #5 is selected while the move's re-asks are out, the detail shows "#1 Write spec0 items".
- That is #1's held heading over the store's empty seed. Neither #1's nor #5's list has answered yet.

**Expected.** The held frame: "#1 Write specloading checklist".

**Builds.** It fails on main ec9719273 and on 3ac4e7b61, so it predates the #5519 fix.

Found in eval round 20, board-rx-haiku-5 limit seed 4. It showed blank text on 3ac4e7b61 and shows "#1 … 0/0 done" on ec9719273.
