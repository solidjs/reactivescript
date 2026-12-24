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
