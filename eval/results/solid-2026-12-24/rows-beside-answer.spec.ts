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
