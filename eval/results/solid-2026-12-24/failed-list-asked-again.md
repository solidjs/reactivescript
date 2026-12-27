Title: While a failed list is asked again after an action, a new reader shows its old items beside the error

The list's re-ask failed, so the page shows its error. An action then guesses on the list and is accepted, and the list is asked again. Until that answer arrives, a reader that mounts now shows the guess over the last good answer, while the reader already on screen keeps the error. One part of the page says the list failed and another shows its items.

Expected: both show the same thing, so the error, as #5639 settled for the same readers before the action is accepted. The `refresh` at the end of the action is what brings it back.

The test fails on main da97ee490. It is not new: it fails the same way on 80303fe5 (December 18). #5639's own test passes.

In one of our eval apps, a board whose Doing column shows its error opens a card's detail with the card's title in it twice, once from Done and once from the failed Doing list.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createErrorBoundary, createMemo, createOptimistic, createRenderEffect, createRoot, createSignal, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("two readers of a failed list agree while it is asked again after an action", async () => {
  let settle: any, accept: any, again: any, remove: any, open: any; const seen: any = {};
  createRoot(() => {
    const answer = createMemo<number[]>(() => new Promise<number[]>((resolve, reject) => { settle = { resolve, reject }; }));
    const [list, setList] = createOptimistic<number[]>(() => answer());
    const [opened, setOpened] = createSignal(false); open = setOpened;
    again = () => refresh(answer);
    remove = action(function* () { setList(l => l.filter(id => id !== 5)); yield new Promise<void>(r => { accept = r; }); refresh(answer); });
    const read = () => createErrorBoundary(() => list().join(), () => "failed");
    const first = read();
    const second = createMemo(() => (opened() ? read() : () => "closed"));
    createRenderEffect(() => (first as any)(), v => { seen.first = v; });
    createRenderEffect(() => (second() as any)(), v => { seen.second = v; });
  });
  await tick(); settle.resolve([3, 4, 5]); await tick();
  again(); await tick(); settle.reject(new Error("no")); await tick();
  expect(seen).toEqual({ first: "failed", second: "closed" });
  remove(); await tick(); accept(); await tick(); // accepted: the list is asked again, no answer yet
  open(true); await tick();
  expect(seen.second).toBe(seen.first); // fails: the first reader shows "failed", the second "3,4"
});
```
