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
