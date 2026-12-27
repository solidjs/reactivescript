Filed as solidjs/solid#5703.

Title: A guess on a list shows the held selection's answer beside the old selection

A detail pane says which list the selected card is in. Card 4 is selected and is in Doing. Doing and Done are asked for again, then the user selects card 5, which is in Done. That selection is held, because Doing's answer is still out, so the page keeps card 4. Now a drag guesses card 3 from Doing to Done. The page then says "4 is in Done". Card 4 was never in Done: the condition ran with the held selection (5), but its content shows the old one (4).

The test fails on main a32408845, in dev and with the production build. It passes with `LOWER_SHOW=1`. It started with 342eba0d3 (#5596, the fix for #5577); the commit before, e69263d99, passes.

It needs all of these: the detail inside its own `<Errored>`, mounted by a `<For>` over the selection, the re-ask in an `action`, and a guess that writes both lists. The condition must also read the id before it reads the rows. With `p.done.some(r => r.id === p.id)` written in the `when`, the test passes.

One of our eval apps shows the same thing (the old card's detail in two columns at once).

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createOptimistic, createOptimisticStore, createSignal, Errored, flush, For, refresh, Show } from "solid-js";
import { render } from "@solidjs/web";

const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); flush(); } };

test("a guess doesn't show the held selection's answer beside the old selection", async () => {
  const waits: Record<string, (v?: any) => void> = {};
  const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  const land = (k: string, x?: any) => (waits[k](x), settle());
  let reask!: () => void, move!: () => void, select!: (id: number) => void;

  const inDone = (rows: { id: number }[], id: number) => rows.some(r => r.id === id);
  const Detail = (p: { id: number; done: { id: number }[] }) => (
    <Errored fallback="failed">
      <Show when={inDone(p.done, p.id)}><b>{p.id} is in Done</b></Show>
    </Errored>
  );
  function App() {
    const [doing, setDoing] = createOptimistic<any>(() => ask("doing"));
    const [done, setDone] = createOptimisticStore<any>(() => ask("done"), []) as any;
    const [selected, setSelected] = createSignal<any>(null);
    select = setSelected;
    reask = action(function* () { refresh(doing); refresh(done); });
    move = action(function* () {
      setDoing((l: any) => l.filter((r: any) => r.id !== 3));
      setDone((l: any) => { l.push({ id: 3 }); });
      yield ask("move");
    });
    return (
      <main>
        <i>{doing().length}</i>
        <For each={selected() == null ? [] : [selected()]}>{() => <Detail id={selected()} done={done} />}</For>
      </main>
    );
  }
  const el = document.body.appendChild(document.createElement("div"));
  render(() => <App />, el);
  await settle();
  await land("doing", [{ id: 3 }, { id: 4 }]);
  await land("done", [{ id: 5 }]);
  select(4); await settle();
  expect(el.innerHTML).not.toContain("is in Done");
  reask(); await settle();
  select(5); await settle();               // waits: Doing is still being re-asked
  await land("done", [{ id: 5 }]);
  expect(el.innerHTML).not.toContain("is in Done");
  move(); await settle();                  // guesses card 3 from Doing to Done
  expect(el.innerHTML).not.toContain("4 is in Done");   // card 4 never was in Done
  await land("doing", [{ id: 3 }, { id: 4 }]);
  await land("move"); await settle();
  expect(el.innerHTML).toContain("5 is in Done");
});
```
