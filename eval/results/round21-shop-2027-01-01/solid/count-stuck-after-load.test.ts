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
