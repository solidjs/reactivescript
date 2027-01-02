# [2.0.3, 2.0.5, 2.0.6 / main] `isPending` misses a new query on a derived value while the old answer is being refetched (F-9)

`isPending(x)` is true while a new question has no answer yet (F-9). For a memo derived from an async memo that holds,
unless a quiet `refresh()` of the async memo is already in flight when its input changes. Then it stays `false`.

```ts
const answer = createMemo(() => fetchRows(query()));
const rows = createMemo(() => answer());

refresh(answer);      // the same question again: quiet
setQuery("budget");   // a new question
isPending(rows);      // false, expected true
```

On screen: results that are kept up to date in the background. Type a new query while an update is out, and the old rows
stay with nothing saying that a search is running. Without the `refresh` before it, `isPending(rows)` is true.
`isPending(answer)` is right in both cases.

Versions: fails on main (e20568cca) and at the 2.0.3, 2.0.5 and 2.0.6 release commits. Older ones not checked.

Failing test for `packages/signals/tests` (the first case passes, the second fails):

```ts
import { createMemo, createRenderEffect, createRoot, createSignal, flush, isPending, refresh } from "../src/index.js";
import { expect, it } from "vitest";

const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); flush(); };

for (const refreshed of [false, true])
  it(`a new query is pending for what derives from the answer${refreshed ? ", also while the old one is refetched" : ""}`, async () => {
    const asks: ((v: string[]) => void)[] = [];
    let searching = false, answer!: () => string[], setQuery!: (q: string) => void;
    createRoot(() => {
      const [query, set] = createSignal("a"); setQuery = set;
      answer = createMemo(() => { query(); return new Promise<string[]>(ok => asks.push(ok)); });
      const rows = createMemo(() => answer());
      createRenderEffect(() => isPending(rows), v => { searching = v; });
      createRenderEffect(rows, () => {});
    });
    flush(); asks[0](["ann"]); await settle();
    if (refreshed) { refresh(answer); await settle(); }

    setQuery("budget"); await settle();
    expect(asks.length).toBe(refreshed ? 3 : 2);
    expect(searching).toBe(true);
  });
```
