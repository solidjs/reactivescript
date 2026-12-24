import { test, expect } from "vitest";
const S: any = await import(/* @vite-ignore */ process.env.DIST ?? "../src/index.js");
const { action, createMemo, createOptimistic, createRenderEffect, createRoot, createSignal, isPending } = S;
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); S.flush(); } };

test("isPending of a memo turns false when a guess re-runs it, while its new question is still out", async () => {
  const waits: any = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let setFilter: any, close: any; const seen: any = {};
  createRoot(() => {
    const [filter, set] = createSignal("open"); setFilter = set;
    const [closed, setClosed] = createOptimistic(0);
    const issues = createMemo(() => ask(filter()));
    const shown = createMemo(() => issues().filter((id: number) => id !== closed()));
    createRenderEffect(() => shown().join(" "), (v: string) => { seen.list = v; });
    createRenderEffect(() => isPending(shown), (v: boolean) => { seen.shown = v; });
    createRenderEffect(() => isPending(issues), (v: boolean) => { seen.issues = v; });
    close = action(function* (id: number) { setClosed(id); yield ask("close"); });
  });
  await tick(); waits.open([1, 3, 4]); await tick();
  setFilter("closed"); await tick();
  expect(seen).toEqual({ list: "1 3 4", shown: true, issues: true });
  close(3); await tick();
  expect(seen).toEqual({ list: "1 4", shown: true, issues: true });
});
