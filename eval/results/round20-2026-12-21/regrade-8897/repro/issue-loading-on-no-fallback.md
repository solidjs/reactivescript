# `Loading on(key)` shows the previous key's list instead of its fallback, with guesses out

**Setup.** Two columns and a list, each a keyed `createOptimisticStore`. The list is `sel() === 0 ? [] : ask("list:" + sel())`. The detail is `<Show when={sel()}>`, then `<Show when={card() !== null}>`, then `<Loading on={sel()}>` around `{items.length} items`.

**Steps.**
1. An action guesses a new order for the Doing column. It stays out.
2. Select #4; its list lands. A second action changes the list's item and Doing's rows with guesses. It stays out.
3. A third action moves a card from Doing to To do with guesses. It stays out.
4. Clear the selection, then select #2, whose list has not answered.

**Bug.** The detail shows "#2 Fix login" with "0 items", the value for no selection. It should show the `Loading` fallback.

**Builds.** Fails on main ffca28f3e, in both the dev and the prod build. It also fails on 3f719984f, 889e7688c, ec9719273 and 3ac4e7b61, so it isn't a recent regression.

**Conditions.** It passes without any one of the three actions, without clearing the selection first, or without the inner `<Show>`.

Found while testing apps from an eval: board-rx-opus-3, limit fuzz seed 8.
