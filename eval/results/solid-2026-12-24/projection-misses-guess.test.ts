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
