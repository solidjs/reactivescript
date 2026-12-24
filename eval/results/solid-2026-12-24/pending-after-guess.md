Filed as solidjs/solid#5621.

`isPending(memo)` turns `false` when a guess re-runs the memo, while the memo's new question is still in flight. So a "loading…" sign beside held content disappears before the new content is there.

`shown` is a memo over an async memo (`issues`) and an optimistic signal (`closed`). Changing `filter` re-asks `issues`: the old list stays and `isPending(shown)` is `true`. Then an action guesses on `closed`. `shown` re-runs with the guess, and `isPending(shown)` becomes `false`, although the request for the new filter is still out. `isPending(issues)` stays `true`.

## Reproduction

```ts
import { test, expect } from "vitest";
import { action, createMemo, createOptimistic, createRenderEffect, createRoot, createSignal, flush, isPending } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("isPending of a memo stays true when a guess re-runs it", async () => {
  const waits: any = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let setFilter: any, close: any; const seen: any = {};
  createRoot(() => {
    const [filter, set] = createSignal("open"); setFilter = set;
    const [closed, setClosed] = createOptimistic(0);
    const issues = createMemo(() => ask(filter()));
    const shown = createMemo(() => issues().filter((id: number) => id !== closed()));
    createRenderEffect(() => shown().join(" "), v => { seen.list = v; });
    createRenderEffect(() => isPending(shown), v => { seen.shown = v; });
    createRenderEffect(() => isPending(issues), v => { seen.issues = v; });
    close = action(function* (id: number) { setClosed(id); yield ask("close"); });
  });
  await tick(); waits.open([1, 3, 4]); await tick();
  setFilter("closed"); await tick();
  expect(seen).toEqual({ list: "1 3 4", shown: true, issues: true });
  close(3); await tick();
  expect(seen).toEqual({ list: "1 4", shown: true, issues: true }); // fails: shown is false
});
```

## Expected

`isPending(shown)` stays `true` until the answer for `"closed"` shows. D-23: true "while `x`'s own flight for a new question is up", and "a guess is verdict-inert".

## Actual

| | list | `isPending(shown)` | `isPending(issues)` |
| --- | --- | --- | --- |
| `setFilter("closed")` | `1 3 4` | `true` | `true` |
| `close(3)`, both requests out | `1 4` | **`false`** | `true` |

The held screen itself is right. Probing the same expression without the memo, `isPending(() => issues().filter(…closed()…))`, stays `true`. A second memo or a keyed derived store over `shown` turns `false` too.

On main `ebf96ff50`. Related: #5255 (the guess was already there when the question changed; here the question changes first).
