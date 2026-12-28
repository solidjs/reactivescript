Title: A row filtered out by a guess comes back in a keyed projection when the list is answered

Rows 1, 3 and 4 are open. Closing a row guesses `closing: true` on it, and the page shows a keyed projection of the rows that aren't closing. Row 3 is closed and saved, so the rows are asked again. Row 4 is closed while that request is out. When the answer lands (rows 1 and 4), row 4 is back in the projection, although its own close is still being saved. In this test it comes back as a blank row.

Expected: row 4 stays out until its close is answered. The filter itself still leaves it out, so the page also disagrees with itself.

The test fails on main 2bed5c68c. It is not a regression: it fails the same way on 2.0.6 and on 80303fe5 (December 18).

What matters:

- the projection: a memo with the same body is right
- the guessed field isn't in the server's rows: if the answer has `closing: false`, the test passes
- the list is an optimistic store over a separate answer: with the request directly in the store, it passes

Found by an eval app (desk, Opus 6). There the row comes back with its text.

## Reproduction

`packages/signals/tests/`:

```ts
import { expect, test } from "vitest";
import { action, createOptimisticStore, createProjection, createRenderEffect, createRoot, createSignal, flush, refresh } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); flush(); } };

test("a row filtered out by a guess stays out of a keyed projection until its save is answered", async () => {
  type Row = { id: number; closing?: boolean };
  const waits: Record<string, (v?: any) => void> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  let close!: (id: number) => void; const seen: any = {};
  createRoot(() => {
    const [answer] = createSignal<Row[]>(() => ask("rows"));
    const [rows, setRows] = createOptimisticStore<Row[]>(() => answer(), [], { key: "id" });
    close = action(function* (id: number) {
      setRows(l => { l.find(r => r.id === id)!.closing = true; });
      yield ask("close" + id); refresh(answer);
    });
    const open = () => rows.filter(r => !r.closing);
    const list = createProjection<Row[]>(() => open(), [], { key: "id" });
    createRenderEffect(() => open().map(r => r.id).join(), v => { seen.open = v; });
    createRenderEffect(() => list.map(r => r.id).join(), v => { seen.list = v; });
  });
  await tick(); waits.rows([{ id: 1 }, { id: 3 }, { id: 4 }]); await tick();
  close(3); await tick(); waits.close3(); await tick(); // saved: the rows are asked again
  close(4); await tick();
  expect(seen).toEqual({ open: "1", list: "1" });
  waits.rows([{ id: 1 }, { id: 4 }]); await tick(); // the answer to closing 3; closing 4 is still being saved
  expect(seen).toEqual({ open: "1", list: "1" }); // fails: list is "1,"
});
```
