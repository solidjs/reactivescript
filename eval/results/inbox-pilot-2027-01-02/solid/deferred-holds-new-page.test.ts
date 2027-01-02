import { action, createDeferred, createMemo, createRenderEffect, createRoot, createSignal, flush, refresh, until } from "../src/index.js";
import { expect, it } from "vitest";

const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); flush(); };

for (const newMemo of [false, true])
  it(`a page that reads a deferred value opens while an action waits for the refetch (${newMemo ? "through a new memo" : "directly"})`, async () => {
    const asks: ((v: string) => void)[] = [];
    let shown = "", rows!: () => string, setPage!: (p: string) => void;
    createRoot(() => {
      rows = createMemo(() => new Promise<string>(ok => asks.push(ok)));
      const list = createDeferred(() => rows());
      const [page, set] = createSignal("home"); setPage = set;
      const view = createMemo(() => (page() === "home" ? () => "home" : newMemo ? createMemo(() => list()) : list));
      createRenderEffect(() => view()(), v => { shown = v; });
    });
    flush(); asks[0]("old rows"); await settle();

    action(function* () { refresh(rows); yield until(() => rows() === "new rows"); })();
    await settle();
    setPage("list"); await settle();
    expect(shown).toBe("old rows");
    asks[1]("new rows"); await settle();
    expect(shown).toBe("new rows");
  });
