# A guess empties a detail inside `<Errored>` while a switch is held (regression from #5533)

**Setup.** Two columns, each a keyed `createOptimisticStore` over an async `createSignal`, and a `selected` signal. The detail is `Show(selected)`, then `For([selected()])`, then a `<div>` with `<Errored>` around `<Show when={card}>`. The card is looked up in both columns.

**Steps.**
1. #4 is selected. An action swaps the Doing cards with a guess and is accepted, so both columns are re-asked.
2. While those re-asks are out, select #3. The detail stays on "#4 Deploy": the switch is held, which is fine.
3. Swap the two To do cards with a guess. Neither #3 nor #4 is in To do.

**Bug.** The detail goes empty: the new row's `<div>` is on screen with nothing in it. It should stay on #4 or show #3. It fills in once everything has been answered.

**Builds.**
- Fails on main 3f719984f (also ca37537ce and 889e7688c), in both the dev and the prod build.
- Passes on ec9719273.
- On 889e7688c it passes again when the check #5533 added to `heldCreator` (`CONFIG_HELD && txOf(c) !== h && bornInto(...)`) is removed. Removing it brings #5531 back, so that is not a fix.

**Conditions.** It passes without the `<Errored>`, without the `<div>`, or without the outer `<Show>`.

Found while testing apps from an eval: board-rx-opus-1, limit fuzz seed 12, where the checklist shows with no heading above it.
