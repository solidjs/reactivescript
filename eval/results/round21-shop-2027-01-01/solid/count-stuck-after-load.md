# [2.0.5, 2.0.6 / main] A memo that first reads a projection in the update that fills it keeps the old value for good

Since 2.0.5, a memo that reads a projection for the first time during the very update that fills it gets the projection's
old contents, and it is never run again when the projection catches up.

```ts
const [state, setState] = createStore({ cart: null });
const lines = createMemo(() => (state.cart ? state.cart.lines : []));
const rows = createProjection(() => lines(), [], { key: "sku" });
const canOrder = createMemo(() => state.cart !== null && rows.length > 0);

setState(s => { s.cart = { lines: [{ sku: "apple" }] }; });
flush();

rows.length;  // 1
canOrder();   // false, expected true
```

`canOrder` doesn't read `rows` while the cart is missing, because `&&` stops first. Once the cart arrives it reads
`rows.length` for the first time, before `rows` has run with the new lines, and gets 0. `rows` then becomes one row long,
but `canOrder` stays `false`. On screen: a loaded cart with a line in it, and an order button that stays disabled.

What it depends on (all with the same write):

- It needs the store read in the condition and the memo between the store and the projection. With a signal instead of
  the store, without the `lines` memo, or with the `state.cart !== null` test in a memo of its own, the value is right.
- Reading `rows.length` before the condition (so it is already a dependency) also gives the right value.
- `createStore(() => lines(), [])` in place of `createProjection` fails the same way.

Versions: 2.0.0 to 2.0.4 are right; 2.0.5, 2.0.6 and main (df916827d) are wrong. The first wrong commit is 46e665b75
(#4906, stores on the thin engine).

Failing test for `packages/signals/tests`:

```ts
import { createEffect, createMemo, createProjection, createRoot, createStore, flush } from "../src/index.js";
import { expect, it } from "vitest";
it("a count first read in the update that fills a projection is the new count", () => {
  const shown: boolean[] = [];
  let setCart!: (fn: (s: any) => any) => void, canOrder!: () => boolean, rows!: any[];
  createRoot(() => {
    const [state, set] = createStore<any>({ cart: null });
    setCart = set;
    const lines = createMemo(() => (state.cart ? state.cart.lines : []));
    rows = createProjection(() => lines(), [] as any[], { key: "sku" });
    canOrder = createMemo(() => state.cart !== null && rows.length > 0);
    createEffect(canOrder, v => { shown.push(v); });
  });
  flush();
  setCart(s => { s.cart = { lines: [{ sku: "apple" }] }; });
  flush();
  expect(rows.length).toBe(1);
  expect(canOrder()).toBe(true);
  expect(shown).toEqual([false, true]);
});
```
