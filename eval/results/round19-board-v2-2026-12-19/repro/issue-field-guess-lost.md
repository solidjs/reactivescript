# Field guess on a keyed optimistic store row is lost when a later list guess moves the row

Solid main 278e2f94a. jsdom repro: `field-guess-lost-after-list-guess.spec.tsx` (drop it in `packages/web/test`).

Setup: one keyed `createOptimisticStore` over an async answer. Every write is an action that guesses and then waits for the server; none of the writes is answered.

1. The answer is [2 "Fix", 10 "Bravo"].
2. Guess: move row 10 to index 0, as a new row object `{ id: 10, title: "Bravo" }` (the app builds the moved row from its fields). The screen shows 10, 2.
3. Guess: `s[0].title = "Alpha"`. The screen shows "10 Alpha | 2 Fix".
4. Guess: move row 2 to index 0, again as a new object. The setter gets `rs` and returns `[{ id: 2, ... }, ...rs without 2]`.

Expected: "2 Fix | 10 Alpha".
Actual: "2 Fix | 10 Bravo". The rename guess on row 10 is gone, although its action is still out.

The failure needs both moves. If step 2 moves the existing row (`rs.find(x => x.id == 10)`) instead of a new object, it passes. If step 4 returns `[...rs]` (no move), it passes too.

Found from board v2 round r19, app rx-opus-2 limit seed 19 step 25. There, an "up" on another card dropped card 10's rename and its total +1 guess (the card showed 0/0 while its checklist showed 0/1).
