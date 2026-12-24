Filed as solidjs/solid#5638.

A placeholder for an added row shows beside the server's own row while another action's re-asks are still landing.

`save` starts, then `add` guesses a placeholder into `todo`. Both are accepted: `add` re-asks `todo`, and `save` re-asks `todo` and `done`. When `todo` lands with the server's new row, the list shows the placeholder and the new row, until `done` lands too.

## Reproduction

`packages/signals/tests/`:

```ts
import { test, expect } from "vitest";
import { action, createOptimisticStore, createRenderEffect, createRoot, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("an added row's placeholder never shows beside the server's row", async () => {
  const waits: Record<string, any[]> = {};
  const ask = (k: string) => new Promise<any>(r => { (waits[k] ??= []).push(r); });
  const land = async (k: string, v?: any) => { const rs = waits[k]; delete waits[k]; for (const r of rs) r(structuredClone(v)); await tick(); };
  let add: any, save: any; let seen = "";
  createRoot(() => {
    const [todo, setTodo] = createOptimisticStore<{ id: number }[]>(() => ask("todo"), [], { key: "id" });
    const [done] = createOptimisticStore<{ id: number }[]>(() => ask("done"), [], { key: "id" });
    createRenderEffect(() => todo.map(r => r.id).join(), v => { seen = v; });
    createRenderEffect(() => done.length, () => {});
    add = action(function* () { setTodo(l => [...l, { id: -1 }]); yield ask("add"); refresh(todo); });
    save = action(function* () { yield ask("save"); refresh(todo); refresh(done); });
  });
  await tick(); await land("todo", [{ id: 1 }]); await land("done", [{ id: 5 }]);
  save(); await tick(); add(); await tick();          // `save` starts first
  expect(seen).toBe("1,-1");
  await land("add");                                  // accepted: todo is re-asked
  await land("save");                                 // it re-asks todo and done
  await land("todo", [{ id: 1 }, { id: 10 }]);        // the server's row 10 is the placeholder's
  expect(["1,-1", "1,10"]).toContain(seen);           // fails: "1,-1,10"
  await land("done", [{ id: 5 }]);
  expect(seen).toBe("1,10");
});
```

## Expected

Either `1,-1` until `done` lands, or `1,10` at once. The answer that ends a guess and the guess it replaces never show together (F-1, D-34).

## Actual

| | `todo` |
| --- | --- |
| both accepted, both lists re-asked | `1,-1` |
| `todo` lands | **`1,-1,10`** |
| `done` lands | `1,10` |

What matters:

- `save` starts before `add`, and its re-ask of `todo` goes out after `add`'s
- a second list that is still being re-asked, with a reader on screen
- `createOptimisticStore`, keyed or not, with either setter form: `createOptimistic` passes

On main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it, and neither does turning off the per-key lane staging from #5117 (tried on `ebf96ff50`). #4874 had the same symptom from another cause.
