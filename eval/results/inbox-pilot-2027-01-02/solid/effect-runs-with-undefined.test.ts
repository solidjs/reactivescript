import { action, affects, createEffect, createErrorBoundary, createLoadingBoundary, createMemo, createRenderEffect, createRoot, flush, isPending, refresh } from "../src/index.js";
import { expect, it } from "vitest";

const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); flush(); };

it("a retry after two failures doesn't run a user effect with undefined", async () => {
  const listAsks: { no(e: Error): void }[] = [], countAsks: { ok(v: number): void }[] = [], seen: unknown[] = [];
  let list!: () => string, count!: () => number;
  createRoot(() => {
    list = createMemo(() => new Promise<string>((_, no) => listAsks.push({ no })));
    count = createMemo(() => new Promise<number>(ok => countAsks.push({ ok })));
    createEffect(list, { effect: v => { seen.push(v); }, error: () => { seen.push("error"); } });
    createRenderEffect(createErrorBoundary(list, () => (isPending(list) ? "asking" : "failed")), () => {});
    createRenderEffect(count, () => {});
  });
  const update = action(function* () { refresh(list); refresh(count); });
  const retry = action(function* () { affects(list); refresh(list); });

  flush();
  countAsks[0].ok(1); await settle();
  listAsks[0].no(new Error("offline")); await settle();
  update(); await settle();
  listAsks[1].no(new Error("offline")); await settle();
  retry(); await settle();
  countAsks[1].ok(2); await settle();

  // no answer has ever come
  expect(seen).not.toContain(undefined);
});
