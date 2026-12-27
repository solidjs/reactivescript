Filed as solidjs/solid#5701. Fixed by solidjs/solid#5702, with another end state than this draft expects: the rows are never blank, but they come back with their text when the actions end, until the list answers. A `refresh` in `onSettled` runs after the action's hold has ended, so it can't keep the guess. In the action itself it does. The test below therefore still fails there, by design.

Title: Optimistically removed rows come back blank when another row is removed

Two rows are removed optimistically. Both writes are accepted, and each action asks for the list again in `onSettled`. While that answer is out, the user removes a third row. The two removed rows come back into the `<For>`, with no text in them, and stay until the list has been answered and the third write has settled.

Expected: only "row 4" is on screen. Got: "row ", "row ", "row 4".

It needs `onSettled`: with `refresh(answer)` called directly in the action, the test passes. It happens with `createOptimistic` and `createOptimisticStore`, keyed or not, and also when a write is declined.

Fails on main a32408845 and on 0f7af14ff, also with production `solid-js`. The blank rows start with 4a36957fc (#5541). Before that, the removed rows came back earlier, when the writes were answered, but with their text.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createOptimistic, createSignal, flush, For, onSettled, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

for (const order of [[1, 2], [2, 1]])
  test(`closed rows stay out of the list when another one is closed (answers: ${order})`, async () => {
    const waits: Record<string, (v?: any) => void> = {};
    const ask = (key: string) => new Promise<any>(r => (waits[key] = r));
    const land = (key: string, value?: any) => (waits[key](value), tick());
    let close!: (id: number) => void;
    function App() {
      const [answer] = createSignal<any>(() => ask("list"));
      const [rows, setRows] = createOptimistic<{ id: number }[]>(() => answer());
      close = action(function* (id: number) {
        setRows(list => list.filter(r => r.id !== id));
        yield ask("close " + id);
        onSettled(() => {
          refresh(answer);
        });
      });
      return <For each={rows()}>{row => <p>row {row.id}</p>}</For>;
    }
    const el = document.createElement("div");
    render(() => <App />, el);
    const shown = () => [...el.querySelectorAll("p")].map(p => p.textContent || "(blank)");

    await tick();
    await land("list", [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    close(1);
    await tick();
    close(2);
    await tick();
    expect(shown()).toEqual(["row 3", "row 4"]);
    for (const id of order) await land("close " + id); // both accepted, the list is asked for again
    expect(shown()).toEqual(["row 3", "row 4"]);
    close(3);
    await tick();
    expect(shown()).toEqual(["row 4"]);
  });
```
