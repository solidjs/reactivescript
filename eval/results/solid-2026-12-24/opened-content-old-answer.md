Filed as solidjs/solid#5635.

Content that opens while two lists are being asked again shows the previous key's answer: "0 items" for a card with two items, although its own answer has already landed.

An accepted action re-asks two lists, `todo` and `doing`, and its guess on `doing` still stands. The user selects card 3, whose items arrive. The detail's condition reads both lists, so the selection is held. When the first list lands, the detail opens, with card 3 selected but with the items from before anything was selected (`[]`). It corrects itself when the second list lands.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Show, action, createMemo, createOptimistic, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("content opened while two lists are re-asked never shows the previous key's answer", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let save: any, select: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [selected, setSelected] = createSignal<number | null>(null); select = setSelected;
    const todo = createMemo(() => ask("todo"));
    const [doing, setDoing] = createOptimistic<number[]>(() => ask("doing"));
    const items = createMemo<string[]>(() => (selected() == null ? [] : ask("items" + selected())));
    save = action(function* () { setDoing(l => [...l].reverse()); yield ask("save"); refresh(todo); refresh(doing); });
    const Detail = () => {
      const id = createMemo(() => selected());
      return <Show when={todo().includes(id()) || doing().includes(id()!)}><p>{items().length} items</p></Show>;
    };
    return <main><Show when={selected() != null} fallback="nothing selected"><Detail /></Show></main>;
  }, el);
  await tick(); await land("todo", [1, 2]); await land("doing", [3, 4]);
  save(); await tick(); await land("save");      // accepted: both lists are re-asked, the guess still stands
  select(3); await tick(); await land("items3", ["a", "b"]);
  expect(el.textContent).toBe("nothing selected");
  await land("todo", [1, 2]);
  expect(el.textContent).not.toBe("0 items");    // fails: the answer from before anything was selected
  await land("doing", [4, 3]);
  expect(el.textContent).toBe("2 items");
});
```

## Expected

Either nothing changes until both lists have landed, or the detail opens with `2 items`. `selected` and what derives from it show together (F-1).

## Actual

| | screen |
| --- | --- |
| `select(3)`, then its items land | `nothing selected` |
| `todo` lands | **`0 items`** |
| `doing` lands | `2 items` |

If the selection had an earlier value, that key's items show in the opened content.

Each of these is needed. Removing any one makes the test pass:

- the guess on `doing`
- the refresh of both lists, and a condition that reads `todo` first, then `doing`
- `id` as a memo inside the opened content
- `todo` landing before `doing`
- an element around the outer `<Show>`

On main `a362d58b8`. PR #5619 (for #5618, also an opened panel with empty content beside a guess) doesn't fix it: this test fails there too, at `e760ab546`.
