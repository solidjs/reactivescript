Filed as solidjs/solid#5682.

Title: Selecting another row through an action still shows the old detail in both lists when each detail has its own `<Errored>`

What is left of #5651 on main 0f7af14ff. The setup is the same: a guessed move is accepted, the action re-asks both lists, then the user selects card 5, which is in the second list. The page shows "#1 in todo & #1 in done".

It takes two more things than #5651's test. Each detail sits in its own `<Errored>`, and the selection is written inside an `action`. With either one removed, the test passes.

The test passes on 9f98d758a, before the fix for #5634 (#5645). It fails on current main, also with `<Show>` lowered. A real app from our evals shows the same thing.

Correction to #5651: it says that its test failed on main 9f98d758a and on 889e7688c. That was wrong, the test had run against another build. It failed only with the fix for #5634. Main had the same bug when the second list's answer landed first, as the test in #5654 shows.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createMemo, createOptimistic, createSignal, Errored, flush, For, refresh, Show } from "solid-js";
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

const Pane = (p: any) => {
  const open = createMemo(() => p.rows.some((r: any) => r.id === p.id));
  return (
    <Show when={open()}>
      <p>
        #{p.id} in {p.column}
      </p>
    </Show>
  );
};

test("a held card detail in its own Errored doesn't open in the list of the newly picked card", async () => {
  let move!: () => void, select!: (id: number) => void;
  function App() {
    const [todoAnswer] = createSignal<any>(() => ask("todo"));
    const [done] = createSignal<any>(() => ask("done"), { loadingValue: [] } as any);
    const [todo, setTodo] = createOptimistic<any[]>(() => todoAnswer());
    const [selected, setSelected] = createSignal<number | null>(null);
    select = action(function* (id: number) {
      setSelected(id);
    });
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
              <Errored fallback="todo failed">
                <Pane id={selected()} rows={todo()} column="todo" />
              </Errored>
              <Errored fallback="done failed">
                <Pane id={selected()} rows={done()} column="done" />
              </Errored>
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
