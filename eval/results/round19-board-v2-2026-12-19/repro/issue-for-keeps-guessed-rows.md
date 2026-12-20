# For keeps rows of guesses its keyed optimistic store no longer has

Solid main 12369f247. jsdom repro: `for-keeps-guessed-rows.spec.tsx` (drop it in `packages/web/test`).

Setup:
- two keyed `createOptimisticStore`s over async answers: a card list, and the selected card's checklist (items)
- the checklist renders under `<Show when={cards.find(c => c.id === selected())}>` and `<Loading>`, as `<For each={items}>` plus `{items.length}`
- the actions are a card swap, a card add, and an item add. The item add guesses an item row and `d[1].total += 1` on the card list in the same action, then refreshes the card list.

Steps:
1. Swap the cards, select card 1, then answer the swap (this re-asks the cards). Add a card; its answer stays out.
2. The checklist lands with [outline, draft]. Add two items (docs, ship), guessed. The screen shows 4 rows and a count of 4.
3. Answer the cards' re-ask. Answer "add docs" (this re-asks the cards), fail "add ship", answer "add card", then answer the last cards re-ask.

At the end nothing is in the air. The checklist was never re-asked, so its store is back to [outline, draft], and `{items.length}` shows 2.
Expected: the For shows outline, draft.
Actual: the For still shows outline, draft, docs, ship.

The failure needs all of these: the swap, the card add, the card-total guess in the item action, the second item add with its failure, and the `Show` over `cards.find(...)` (with `when={selected()}` it passes).

Found from board v2 round r19, app rx-opus-3 seed 16. There, the checklist rows kept two "(adding…)" placeholders at rest while the progress line under the same store said 0/3.
