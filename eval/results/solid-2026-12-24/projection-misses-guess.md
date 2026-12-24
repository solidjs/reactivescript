Filed as solidjs/solid#5636.

A projection over an optimistic value misses a guess that every memo beside it shows. A list and its count come apart: the heading says 2, one row is on screen.

`rows` is a keyed projection of `list`, an optimistic value over a memo that follows an async answer. Three actions guess on the list. The first was accepted and its re-ask has just landed, the second is still out, and the third adds an item. `list` shows the new item and `rows` doesn't.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createMemo, createOptimistic, createProjection, createRenderEffect, createRoot, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a projection shows a guess on the optimistic value it reads", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let edit: any; const seen: any = {};
  createRoot(() => {
    const answer = createMemo<number[]>(() => ask("list"));
    const truth = createMemo(() => answer());
    const [list, setList] = createOptimistic(() => truth());
    const rows = createProjection(() => list().map(id => ({ id })), [] as { id: number }[], { key: "id" });
    createRenderEffect(() => list().join(), v => { seen.list = v; });
    createRenderEffect(() => rows.map(r => r.id).join(), v => { seen.rows = v; });
    edit = action(function* (name: string, f: (l: number[]) => number[]) { setList(f); yield ask(name); refresh(answer); });
  });
  await tick(); await land("list", [3, 4]);
  edit("move", (l: number[]) => [l[1], l[0]]); await tick(); await land("move"); // accepted: the list is re-asked
  edit("remove", (l: number[]) => l.filter(id => id !== 3)); await tick();
  await land("list", [4, 3]);                                                    // the re-ask lands
  expect(seen).toEqual({ list: "4", rows: "4" });
  edit("add", (l: number[]) => [...l, 2]); await tick();
  expect(seen).toEqual({ list: "4,2", rows: "4,2" });                            // fails: rows is "4"
  await land("remove"); await land("list", [4]);
  await land("add"); await land("list", [4, 2]);
  expect(seen).toEqual({ list: "4,2", rows: "4,2" });
});
```

## Expected

`rows` is `4,2` as soon as the guess is made, like `list` (F-1, F-11).

## Actual

| | `list` | `rows` |
| --- | --- | --- |
| `move` accepted, `remove` out, the re-ask lands | `4` | `4` |
| `add` | `4,2` | **`4`** |

It stays that way until the answers that follow land.

What matters:

- the memo between the answer and the optimistic value: `createOptimistic(() => answer())` passes
- the projection: a memo with the same body passes. `createStore(fn)` fails like the projection, with or without `key`
- `remove`'s guess before the re-ask lands. The first action's guess can change nothing (`l => l`)

On main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it.
