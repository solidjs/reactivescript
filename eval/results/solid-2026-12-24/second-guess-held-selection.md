Filed as solidjs/solid#5622.

A second guess on a list doesn't show while a selection is held. This is the symptom of #5578 (fixed in #5593), in a shape that fix doesn't cover.

`add` guesses a card and was accepted, and its refresh is still out. The selection then moves to card 3, whose items are still loading, so the old selection stays. `remove(1)` now guesses card 1 away, and the list keeps showing it.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { For, Show, action, createOptimistic, createOptimisticStore, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a second guess on a list never shows while a selection is held", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let add: any, remove: any, select: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [cards, setCards] = createOptimistic<number[]>(() => ask("cards"));
    const [selected, setSelected] = createSignal<number | null>(null); select = setSelected;
    const [items] = createOptimisticStore<any[]>(() => (selected() == null ? [] : ask("items" + selected())), [], { key: "id" });
    add = action(function* () { setCards(c => [...c, 9]); yield ask("add"); refresh(cards); });
    remove = action(function* (id: number) { setCards(c => c.filter(x => x !== id)); yield ask("remove"); });
    return <>
      <p>{cards().join()}</p>
      <For each={selected() == null ? [] : [selected()]}>{() =>
        <Show when={cards().includes(selected()!)}>
          <For each={items}>{it => <Show when={!it.hidden}><i>{it.id}</i></Show>}</For>
        </Show>}
      </For>
    </>;
  }, el);
  const shown = () => el.querySelector("p")!.textContent;
  await tick(); await land("cards", [1, 2, 3]);
  add(); await tick(); select(2); await tick();
  await land("add"); await land("items2", [{ id: 21 }]);
  select(3); await tick();
  expect(shown()).toBe("1,2,3,9");
  remove(1); await tick();
  expect(shown()).toBe("2,3,9"); // shows "1,2,3,9"
});
```

## Expected

`2,3,9` right after `remove(1)`. F-11: from its flush, a guess is the value of its slot for the screen for as long as its hold is open.

## Actual

`1,2,3,9`. If the action also guesses the card into another list, that list does show it, so the card is on screen twice.

Each of these is needed. Removing any one makes the test pass:

- the first guess (`add`)
- the `<Show>` that reads `cards()` around the items
- the unkeyed `<For>` over the selection (a `<Show keyed>` there passes)
- `items` as a keyed optimistic store (a plain async value passes)
- the inner `<Show>` that reads a field of an item

On main `ebf96ff50`, which includes #5593.
