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
