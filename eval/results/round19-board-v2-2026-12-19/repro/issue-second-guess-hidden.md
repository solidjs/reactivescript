# Second guess on a keyed optimistic store not shown after an earlier action's re-asks

Solid main abf70a4db (also on ef4b5ae2a). jsdom repro: `second-guess-hidden-after-reask.spec.tsx` (drop it in `packages/web/test`).

Setup:
- three async answers (`todo`, `doing`, `done`), each feeding a keyed `createOptimisticStore`
- one action that guesses, awaits its ask, then `refresh`es all three answers
- a column component that, for each row, renders a button whose `disabled` reads a prop. On the `todo` column that prop is `doingAns() === undefined ? -1 : doing.length` (the compiler wraps the condition in `memo`)
- a memo over all three stores' lengths, under `<Show when={selected() == null}>`

Steps:
1. Answer `doing` with [3, 4]. Run the action with the guess "swap the rows" (screen 4,3), then answer that action. This re-asks todo, doing and done; none of those re-asks are answered.
2. Answer `done` with []. Select a card, so the memo under Show mounts.
3. Run the action with the guess "add 5 at the top". The screen shows 5,4,3, and its ask stays out.
4. Answer the first `todo` ask with [1] (todo rows mount, and their buttons read `doing.length`).
5. Run the action with the guess "remove 5".

Expected: the screen shows 4,3, as the store does.
Actual: the store reads 4,3, but the screen stays at 5,4,3. Waiting longer doesn't change it.

The failure needs every one of these: the `disabled` reader inside the todo rows (and a todo answer so they mount), the selected memo reading all three stores, and step 1's re-asks being out.

Found from board v2 round r19, app rx-opus-4 limit seed 11. That is the last step of the case behind #5487, which still fails after #5488: card 5 moves back from Doing to Done, and the Doing heading keeps the old count.
