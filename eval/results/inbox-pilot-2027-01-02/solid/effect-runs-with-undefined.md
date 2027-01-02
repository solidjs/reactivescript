# [2.0.3, 2.0.5, 2.0.6 / main] A user effect runs with `undefined` when a load that failed twice is retried

A user effect over an async memo runs its `effect` function with `undefined`, although the memo has never had a value.
If the effect then reads the value (`v.length`), it throws, reactivity halts, and the page stays frozen.

It takes a memo whose first two answers fail, an error fallback that shows `isPending(memo)`, a retry that declares the
memo with `affects`, and another answer that lands while the retry is out:

1. The app loads `list` and `count`. `count` arrives, `list` fails. The effect's `error` function runs, as it should.
2. An update asks for both again. `list` fails again.
3. The user clicks retry, which asks for `list` once more.
4. `count` arrives. The effect runs with `undefined`. Nothing has answered `list`.

On screen: a list that fails to load twice, then a click on "retry" that freezes the page.

Without the `isPending` read in the fallback, or without a reader of `count`, the effect doesn't run.

Versions: fails on main (e20568cca) and at the 2.0.3, 2.0.5 and 2.0.6 release commits. Older ones not checked.

Failing test for `packages/signals/tests`:

```ts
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
```
