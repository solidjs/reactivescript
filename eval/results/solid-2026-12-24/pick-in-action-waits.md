Title: A pick made in an action shows nothing until its answer lands, if the detail has an isPending (regression from #5739)

Nothing is picked. An action picks a card, and the detail that opens has a button disabled by `isPending(card)`. The card is asked for, and until it answers the page stays on "nothing picked". A `<Loading>` in the same detail doesn't show its fallback either, so the click looks dead.

Expected: the detail opens at once, with the button disabled. `isPending` says the card is still coming; it shouldn't make the pick wait for it.

The test fails on main 2bed5c68c. It is a regression that has not been released: it passes on 2.0.6 and on 29208e76c, and starts failing with the next commit, 08490a96c (#5739).

What matters:

- the action: the same pick made by a plain setter opens the detail at once
- the `isPending`: without it the detail opens at once

In JSX it takes a real `<Show>` component around the detail (dev builds, and the `.rx` compiler). With `<Show>` compiled to a ternary the variants I tried pass.

#5781 has a similar symptom (closing a panel in an action waits for an `isPending`), but it is older: it was reported on 2cc2fd998, before #5739.

Found by an eval app (desk, Opus 6): the first issue you pick shows no loading state.

## Reproduction

`packages/signals/tests/`:

```ts
import { expect, test } from "vitest";
import { action, createMemo, createRenderEffect, createRoot, createSignal, flush, isPending } from "../src/index.js";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); flush(); } };

for (const how of ["a setter", "an action"])
  test(`a pick made in ${how} opens its detail at once`, async () => {
    let pick!: (id: number) => void; const seen: any = {};
    createRoot(() => {
      const [selected, setSelected] = createSignal(0);
      const card = createMemo<any>(() => (selected() ? new Promise(() => {}) : null)); // never answers here
      pick = how === "a setter" ? id => { setSelected(id); } : action(function* (id: number) { setSelected(id); });
      const detail = createMemo(() => {
        if (!selected()) return "nothing picked";
        createRenderEffect(() => isPending(card), v => { seen.busy = v; }); // <button disabled={isPending(card)}>
        return "detail";
      });
      createRenderEffect(detail, v => { seen.detail = v; });
    });
    await tick();
    expect(seen).toEqual({ detail: "nothing picked" });
    pick(1); await tick();
    expect(seen).toEqual({ detail: "detail", busy: true }); // fails for the action: still "nothing picked"
  });
```
