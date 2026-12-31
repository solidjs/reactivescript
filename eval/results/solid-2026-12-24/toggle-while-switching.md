Title: [main] An optimistic update to items on screen doesn't show while the next selection loads, inside a `<Loading>` (regression from #5841)

The items of card 1 are on screen. Another card is selected and its items are still loading, so card 1's items stay. An action then ticks one of them, and also counts it on card 1. The card shows the new count, but the items inside the `<Loading>` don't change, so the click looks dead and the two parts of the page disagree.

Expected: both show "1 done". Actual: the card shows "1 done", the items still "0 done".

The test fails on main cece03431. It has not been released: it passes on 2.0.6 and on b4fc08825, and starts failing with the next commit, 96857450f (#5841).

What matters: the `<Loading>`. The same page without one passes, which is the first of the two tests.

#5841 holds a filter that would show beside the old rows (#5798). Here the write changes only the rows that are on screen, and nothing of the new selection shows either way.

Found by four eval apps: a checklist item ticked, or a title renamed, while the next card or issue is loading.

## Reproduction

`packages/signals/tests/`:

```ts
import { expect, test } from "vitest";
import {
  action,
  createLoadingBoundary,
  createOptimisticStore,
  createRenderEffect,
  createRoot,
  createSignal,
  flush
} from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

for (const where of ["outside a <Loading>", "inside a <Loading>"])
  test(`an item toggled while the next selection loads shows at once, ${where}`, async () => {
    let answer!: (items: { id: number; done: boolean }[]) => void;
    let select!: (id: number) => void;
    let toggle!: () => Promise<void>;
    let progress = "";
    let card = "";

    createRoot(() => {
      const [selected, setSelected] = createSignal(1);
      const [loaded] = createSignal<any>(() => (selected(), new Promise(r => (answer = r))));
      const [items, setItems] = createOptimisticStore<any[]>(() => loaded(), [], { key: "id" });
      const [cards, setCards] = createOptimisticStore<any[]>([{ id: 1, done: 0 }]);
      select = id => void setSelected(id);
      toggle = action(function* () {
        setItems(l => { l[0].done = true; });
        setCards(l => { l[0].done = 1; });
        yield new Promise(() => {});
      });
      createRenderEffect(() => `${cards[0].done} done`, v => void (card = v));
      const detail = () =>
        createRenderEffect(() => `${items.filter(i => i.done).length} done`, v => void (progress = v));
      if (where === "inside a <Loading>")
        createRenderEffect(createLoadingBoundary(detail as any, () => "loading") as any, () => {});
      else detail();
    });
    flush();
    await tick();
    answer([{ id: 11, done: false }, { id: 12, done: false }]);
    await tick();
    expect([card, progress]).toEqual(["0 done", "0 done"]);

    select(2); // its items are still on their way, so card 1's items stay on screen
    await tick();
    toggle();
    await tick();
    expect([card, progress]).toEqual(["1 done", "1 done"]);
  });
```
