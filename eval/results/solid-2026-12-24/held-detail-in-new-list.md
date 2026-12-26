Filed as solidjs/solid#5651.

Title: Selecting another row while two lists are re-asked shows the old detail in both

A board shows the detail of the selected card through `<Show when={rows.some(r => r.id === id)}>`, once for each column. A move guessed on Todo is accepted, and the action re-asks both columns. The user then picks card 5, which is in Done.

The detail should stay on card 1 whole, or move to card 5 whole. Instead the page shows "#1 in todo & #1 in done": Done's `Show` opened for card 5, while the id inside it is still 1.

CORRECTED 2026-12-26: the filed text says this test fails on main 9f98d758a and 889e7688c. It doesn't: my web runs used the bundle built from 40947eeb0 for every commit. The test fails on 40947eeb0 (the seven fixes for #5633-#5639 together) and passes on 9f98d758a, 889e7688c and the six fixes without #5634's. The same tear does exist on 9f98d758a and 889e7688c when Done's re-ask lands first (6 of 24 cases of the test in #5654). Without the guess, or without re-asking Todo, a close variant of the test did not fail. The fix for #5634 lets one more of our apps reach this state.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createOptimistic, createSignal, flush, For, refresh, Show } from "solid-js";
import { render } from "@solidjs/web";

const waits: Record<string, (v?: any) => void> = {};
const ask = (key: string) => new Promise<any>(r => (waits[key] = r));
const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};
const land = (key: string, value?: any) => (waits[key](value), tick());

const Pane = (p: any) => (
  <Show when={p.rows.some((r: any) => r.id === p.id)}>
    <p>
      #{p.id} in {p.column}
    </p>
  </Show>
);

test("a held card detail doesn't open in the list of the newly picked card", async () => {
  let move!: () => void, select!: (id: number) => void;
  function App() {
    const [todoAnswer] = createSignal<any>(() => ask("todo"));
    const [done] = createSignal<any>(() => ask("done"), { loadingValue: [] } as any);
    const [todo, setTodo] = createOptimistic<any[]>(() => todoAnswer());
    const [selected, setSelected] = createSignal<number | null>(null);
    select = setSelected;
    move = action(function* () {
      setTodo(l => [l[1], l[0]]);
      yield ask("move");
      refresh(todoAnswer);
      refresh(done);
    });
    return (
      <main>
        <For each={selected() === null ? [] : [selected()]}>
          {() => (
            <>
              <Pane id={selected()} rows={todo()} column="todo" />
              <Pane id={selected()} rows={done()} column="done" />
            </>
          )}
        </For>
      </main>
    );
  }
  const el = document.createElement("div");
  render(() => <App />, el);
  const shown = () => [...el.querySelectorAll("p")].map(p => p.textContent).join(" & ");

  await tick();
  await land("todo", [{ id: 1 }, { id: 2 }]);
  move(); // the guess
  await tick();
  select(1);
  await tick();
  await land("done", [{ id: 5 }]);
  await land("move"); // both lists are asked for again
  expect(shown()).toBe("#1 in todo");
  select(5);
  await tick();
  expect(["#1 in todo", "#5 in done"]).toContain(shown());
  await land("todo", [{ id: 2 }, { id: 1 }]);
  await land("done", [{ id: 5 }]);
  expect(shown()).toBe("#5 in done");
});
```
