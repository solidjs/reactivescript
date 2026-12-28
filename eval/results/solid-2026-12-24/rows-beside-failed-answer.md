Title: Rows read beside an answer miss a guess when that answer's re-ask failed and the failure is held

What is left of #5723. Two lists are asked again together. One fails, and the page keeps its old rows, because the other is still out. An action then guesses on the failed list. A reader of the list shows the guess. A reader of `answer() && rows`, where `rows` is a keyed projection of the list, keeps the removed row.

Expected: both show the guess, as they do since #5730 while the answer is still being asked.

What matters:

- the failure: with no answer yet, or a good one, the rows show the guess
- the order of the reads: `[rows, answer()]` shows it
- the projection: a memo with the same body shows it

The test fails on main 8ec25a73b. #5723's own test passes there. It is not a regression: it fails the same way on 0f7af14ff.

#5730 lets a reader follow the guess when it waits only on re-asks. Here the reader's answer has failed, so that condition may not hold. I haven't checked further.

In the eval app behind #5723 a card moved from Doing to Done still shows in both columns.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createErrorBoundary, createMemo, createOptimistic, createProjection, createRenderEffect, createRoot, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("rows read beside an answer show a guess while the answer's failure is held", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>((resolve, reject) => { waits[k] = { resolve, reject }; });
  let again: any, remove: any; const seen: any = {};
  createRoot(() => {
    const answer = createMemo<number[]>(() => ask("doing"));
    const done = createMemo<number[]>(() => ask("done"));
    const [doing, setDoing] = createOptimistic<number[]>(() => answer());
    const rows = createProjection(() => doing().map(id => ({ id })), [] as { id: number }[], { key: "id" });
    again = () => { refresh(answer); refresh(done); };
    remove = action(function* () { setDoing(l => l.filter(id => id !== 4)); yield new Promise(() => {}); });
    const show = (name: string, read: () => unknown) => createRenderEffect(createErrorBoundary(read, () => "failed") as any, v => { seen[name] = v; });
    show("list", () => doing().join());
    show("rows", () => answer() && rows.map(r => r.id).join());
    show("done", () => done().join());
  });
  await tick(); waits.doing.resolve([3, 4]); waits.done.resolve([5]); await tick();
  again(); await tick();
  waits.doing.reject(new Error("no")); await tick(); // held: done is still out
  expect(seen).toEqual({ list: "3,4", rows: "3,4", done: "5" });
  remove(); await tick();
  expect(seen).toEqual({ list: "3", rows: "3", done: "5" }); // fails: rows is "3,4"
});
```
