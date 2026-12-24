Filed as solidjs/solid#5637.

An effect that reads the rows of an optimistic list gets rows that no list ever had, while a memo with the same body, and the screen, are right. Here the effect gets `1-,3bob,` (a removed row, and a hole at the end) and the memo gets `3bob,4-`.

Two actions guess on one list: `close` removes row 1, `assign` edits row 3. `assign` is accepted, and its re-ask lands while `close` is still out. A user effect that reads the rows directly then runs again with the mix.

An effect that reports a list's count elsewhere on the page, such as a tab label, shows 3 beside 2 rows.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createEffect, createMemo, createOptimisticStore, createRoot, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("an effect that reads a list's rows sees the list the screen shows", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  const rows = () => [{ id: 1, who: "-" }, { id: 3, who: "-" }, { id: 4, who: "-" }];
  let edit: any; const seen: any = {};
  createRoot(() => {
    const [list, setList] = createOptimisticStore<any[]>(() => ask("list"), [], { key: "id" });
    const read = () => list.map(r => r.id + r.who).join();
    const memo = createMemo(read);
    createEffect(read, v => { seen.direct = v; });
    createEffect(memo, v => { seen.memo = v; });
    edit = action(function* (name: string, f: (l: any[]) => any[]) { setList(f); yield ask(name); refresh(list); });
  });
  await tick(); await land("list", rows());
  edit("close", (l: any[]) => l.filter(r => r.id !== 1)); await tick();
  edit("assign", (l: any[]) => l.map(r => (r.id === 3 ? { ...r, who: "bob" } : r))); await tick();
  expect(seen).toEqual({ direct: "3bob,4-", memo: "3bob,4-" });
  await land("assign");                       // accepted: the list is re-asked; "close" is still out
  await land("list", rows().map(r => (r.id === 3 ? { ...r, who: "bob" } : r)));
  expect(seen).toEqual({ direct: "3bob,4-", memo: "3bob,4-" });
});
```

## Expected

The effect sees `3bob,4-`, as the memo and a render effect do (F-1, F-11).

## Actual

| | effect reads the rows | effect reads a memo of the rows |
| --- | --- | --- |
| both guesses out | `3bob,4-` | `3bob,4-` |
| `assign`'s re-ask lands, `close` still out | **`1-,3bob,`** | `3bob,4-` |

What matters:

- `createEffect`: a `createRenderEffect` with the same body passes
- `createOptimisticStore`, keyed or not: `createOptimistic` passes
- the second action. With `assign` alone it passes

On main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it, and neither does turning off the per-key lane staging from #5117 (tried on `ebf96ff50`).
