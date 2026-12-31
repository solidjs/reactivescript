Title: [main] A row moved by an optimistic update shows another row's title in its open detail (regression from #5778)

A detail for card 1 finds the card with two memos: which column it is in, and its place in that column. The card list and the detail's items are refreshed. The list answers and the items are still on their way. An action then moves card 1 to the other column. The detail now shows the title of the row at card 1's **old** place in its **new** column, so another card's title.

Expected: "Write", card 1's own title. Actual: "Review", the title of card 3.

The column memo has moved on to the new column, but the place memo still has the old value, and the title is rendered from the two together.

The test fails on main 5b21d70ac (dev and production builds). It has not been released: it passes on 2.0.6 and on 6276fca9f, and starts failing with the next commit, dac71fcdc (#5778).

What matters: it passes if the card list isn't refreshed, if the detail isn't inside a `<Show>`, or if the list of the old column isn't rendered.

Found by five eval apps (board), one run each.

## Reproduction

`packages/web/test/`:

```tsx
import { expect, test } from "vitest";
import { For, Show, action, createMemo, createOptimisticStore, createSignal, flush, refresh } from "solid-js";
import { render } from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

test("a card moved by a guess keeps its own title in the open detail", async () => {
  const waits: Record<string, ((v: any) => void)[]> = {};
  const ask = (k: string) => new Promise<any>(r => (waits[k] ??= []).push(r));
  const land = async (k: string, v: any) => {
    for (const r of waits[k].splice(0)) r(v);
    await tick();
  };
  const cards = () => [{ id: 1, title: "Write" }, { id: 2, title: "Fix" }];
  let reask!: () => void;
  let move!: () => Promise<void>;

  const App = () => {
    const [answer] = createSignal<any[]>(() => ask("todo"), { loadingValue: [] });
    const [todo, setTodo] = createOptimisticStore<any[]>(() => answer(), [], { key: "id" });
    const [doing, setDoing] = createOptimisticStore<any[]>(() => [{ id: 3, title: "Review" }], [], { key: "id" });
    const [items] = createSignal<any>(() => ask("items"), { loadingValue: "" });

    // Where card 1 is now: its column, its place there, its title.
    const at = (rows: any[]) => rows.findIndex(r => r.id === 1);
    const column = createMemo(() => (at(todo) >= 0 ? todo : doing));
    const index = createMemo(() => at(column()));

    reask = () => {
      refresh(items);
      refresh(answer);
    };
    move = action(function* () {
      const row = { ...todo[0] };
      setTodo(l => l.filter(r => r.id !== 1));
      setDoing(l => [...l, row]);
      yield new Promise(() => {});
    });
    return (
      <>
        <ul><For each={todo}>{r => <li>{r.title}</li>}</For></ul>
        <Show when={index() >= 0}>
          <h2>{column()[index()]?.title}</h2>
          <p>{items()}</p>
        </Show>
      </>
    );
  };

  const root = document.createElement("div");
  const dispose = render(() => <App />, root);
  const title = () => root.querySelector("h2")?.textContent;
  flush();
  await tick();
  await land("todo", cards());
  await land("items", "1 of 2");
  expect(title()).toBe("Write");

  reask();
  await tick();
  await land("todo", cards()); // the items are still on their way
  move();
  await tick();
  expect(title()).toBe("Write"); // shows "Review", another card
  dispose();
});
```
