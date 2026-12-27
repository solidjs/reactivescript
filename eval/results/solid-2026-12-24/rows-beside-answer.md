Title: Rows read right after the async answer they come from miss a guess

`rows` is a keyed projection of `list`, an optimistic value over an async answer. While the answer is asked again, an action guesses on the list. A reader of `list` shows the guess. A reader of `answer() && rows` doesn't: it keeps the removed row.

Expected: both show the guess.

What matters:

- the order of the reads: `[rows, answer()]` shows the guess, `answer() && rows` doesn't
- the projection: a memo with the same body shows the guess
- the error boundary around the reader: without one it shows the guess

The test fails on main da97ee490. It is not new: it fails the same way on 80303fe5 (December 18). #5636 was also a projection that missed a guess. Its test passes.

In one of our eval apps a card moved from Doing to Done shows in both columns, under a "has it loaded" check on the answer.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createErrorBoundary, createMemo, createOptimistic, createProjection, createRenderEffect, createRoot, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("rows read beside the answer show a guess while the answer is asked again", async () => {
  let settle: any, again: any, remove: any; const seen: any = {};
  createRoot(() => {
    const answer = createMemo<number[]>(() => new Promise<number[]>(resolve => { settle = resolve; }));
    const [list, setList] = createOptimistic<number[]>(() => answer());
    const rows = createProjection(() => list().map(id => ({ id })), [] as { id: number }[], { key: "id" });
    again = () => refresh(answer);
    remove = action(function* () { setList(l => l.filter(id => id !== 4)); yield new Promise(() => {}); });
    createRenderEffect(createErrorBoundary(() => list().join(), () => "failed") as any, v => { seen.list = v; });
    createRenderEffect(createErrorBoundary(() => answer() && rows.map(r => r.id).join(), () => "failed") as any, v => { seen.rows = v; });
  });
  await tick(); settle([3, 4]); await tick();
  again(); await tick(); // asked again, no answer yet
  remove(); await tick();
  expect(seen).toEqual({ list: "3", rows: "3" }); // fails: rows is "3,4"
});
```
