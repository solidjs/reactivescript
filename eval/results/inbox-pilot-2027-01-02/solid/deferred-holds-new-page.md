# [2.0.3, 2.0.5, 2.0.6 / main] A page that reads a `createDeferred` value can't open while an action waits for its refetch

After its first answer a deferred memo's refetch "holds nothing: readers keep the last committed value until the new one
lands, and the rest of the screen moves on without it". But when an action has asked for the refetch and waits for it with
`until`, a memo created meanwhile that reads the deferred value is held, and so is the change that created it.

```ts
const rows = createMemo(() => fetchRows());
const list = createDeferred(() => rows());

action(function* () { refresh(rows); yield until(() => rows() === "new rows"); })();
setPage("list");   // opens content whose own memo reads list()
```

The page doesn't open until the refetch lands. Expected: it opens with the old rows.

On screen: save something, then click another tab while the saved list is being fetched again. The click does nothing until
the answer arrives. Opening the page is fine when its effect reads `list()` directly, with no memo between, and when the
action doesn't wait with `until`.

Versions: fails on main (e20568cca) and at the 2.0.5 and 2.0.6 release commits. At 2.0.3 the direct read fails too.

Failing test for `packages/signals/tests` (on main the first case passes, the second fails):

```ts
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
```
