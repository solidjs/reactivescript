# Loading on(key) shows the previous key's value after a guess moves the selected row (regression from #5521)

**Setup.** There are two columns, each a keyed `createOptimisticStore` over an async `createSignal`. There is a `selected` signal and a list `createSignal(() => ask("list:" + selected()))`. The detail is `Show(selected)`. Inside it are a memo of `selected`, the card found in either column, `Show(card)`, and `Loading on={selected()}` around `{list().length} items`.

**Steps.**
1. An action is accepted, and both columns are re-asked.
2. While those re-asks are out, select #5. The switch is held, which is fine.
3. Move #5 from Done to Doing with a guess.

**Bug.** The detail shows "#5 Kickoff0 items". The `0` is the list's value from before any card was selected; #5's list has not answered yet. It should stay held, or show "loading list". It keeps showing "0 items" until the re-asks land.

**Builds.**
- Fails on main ec9719273 in both the dev and the prod build.
- Passes on 3ac4e7b61.
- Bisected to b61eb1887 (#5521, the #5514 fix).

**Conditions.** The repro needs all of the following:
- the earlier action's re-asks of both columns are still out;
- the selection is held;
- the card is looked up in the column it is guessed out of (Done) as well as the one it is guessed into.

Found in eval round 20, board-rx-opus-3 fuzz seed 11, which shows "#5 Kickoff in Doing / 0/0 done".
