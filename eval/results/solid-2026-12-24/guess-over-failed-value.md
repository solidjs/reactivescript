Filed as solidjs/solid#5639.

A guess on a value whose last answer failed shows to a reader that mounts later, while the readers already on screen keep showing the error. So one part of the page says the list failed and another shows its items.

`list` is a `createOptimistic` over an async answer. Its re-ask fails, and an action then guesses on it. The reader that was there keeps its error fallback. A reader mounted now shows the guess over the last good answer.

## Reproduction

`packages/signals/tests/`:

```ts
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
```

## Expected

Both readers show the same thing (F-1). S-59 row 5 says "a guess under the error waits behind it", for row guesses on a store, so probably both show the error.

## Actual

| | first reader | second reader |
| --- | --- | --- |
| the re-ask fails | `failed` | not mounted |
| the guess, then the second reader mounts | `failed` | **`3,4`** |

With `createOptimisticStore` in place of `createOptimistic`, both show the error.

On main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it.
