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
