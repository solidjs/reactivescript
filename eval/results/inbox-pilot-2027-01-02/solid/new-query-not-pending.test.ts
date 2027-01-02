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
