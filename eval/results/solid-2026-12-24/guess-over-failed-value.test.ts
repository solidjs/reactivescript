import { test, expect } from "vitest";
import { action, createErrorBoundary, createMemo, createOptimistic, createRenderEffect, createRoot, createSignal, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("two readers of a failed value agree while a guess on it is out", async () => {
  let settle: any, guess: any, again: any, open: any; const seen: any = {};
  createRoot(() => {
    const [list, setList] = createOptimistic<number[]>(() => new Promise<number[]>((resolve, reject) => { settle = { resolve, reject }; }));
    const [opened, setOpened] = createSignal(false); open = setOpened;
    again = () => refresh(list);
    guess = action(function* () { setList(l => l.filter(id => id !== 5)); yield new Promise(() => {}); });
    const read = () => createErrorBoundary(() => list().join(), () => "failed");
    const first = read();
    const second = createMemo(() => (opened() ? read() : () => "closed"));
    createRenderEffect(() => (first as any)(), v => { seen.first = v; });
    createRenderEffect(() => (second() as any)(), v => { seen.second = v; });
  });
  await tick(); settle.resolve([3, 4, 5]); await tick();
  again(); await tick(); settle.reject(new Error("no")); await tick();
  expect(seen).toEqual({ first: "failed", second: "closed" });
  guess(); await tick();
  open(true); await tick();
  expect(seen.second).toBe(seen.first); // fails: the first reader shows "failed", the second "3,4"
});
