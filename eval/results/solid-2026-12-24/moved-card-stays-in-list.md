Filed as solidjs/solid#5704.

Title: A moved card stays in its old list while a selection is held, when the detail's rows contain a `<Show>`

A card is added to To do and the server accepts it, so To do is asked for again. While that answer is out, the user selects another card, whose items are being asked for, so the selection is held. Then the user moves card 1 from To do to Doing, which guesses both lists. Doing shows card 1 at once. To do still shows it too, so the card is on the page twice until the selection's items arrive.

What decides it is the detail of the card that was selected before. If its checklist rows contain a `<Show>`, the guess on To do doesn't show. If the rows are plain text, it does. The test runs both; nothing else differs between them.

The `<Show>` case fails on main a32408845, in dev, with the production build, and with `LOWER_SHOW=1`. It is not new: it also fails on 889e7688c, where the plain rows fail as well. #5622 was the same symptom from another setup.

One of our eval apps shows the same thing (one card in two columns).

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createOptimisticStore, createSignal, createStore, flush, For, Loading, refresh, Show } from "solid-js";
import { render } from "@solidjs/web";

const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); flush(); } };

// `toggles: false` renders the checklist rows without their inner <Show>; nothing else differs.
for (const toggles of [true, false]) test(`moving a card takes it out of its old list while a selection is held (${toggles ? "rows with a Show" : "plain rows"})`, async () => {
  const waits: Record<string, (v?: any) => void> = {};
  const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  const land = (k: string, x?: any) => (waits[k](x), settle());
  let add!: () => void, move!: () => void, select!: (id: number) => void;

  const Detail = (p: any) => (
    <>
      <Show when={p.todo.length}>
        <Loading fallback="loading">
          <For each={p.items}>{(it: any) => <span>{toggles ? <Show when={!it.adding}><button>toggle</button></Show> : it.text}</span>}</For>
        </Loading>
      </Show>
      <Show when={p.loaded && !p.todo.some((r: any) => r.id === p.id)}>not in To do</Show>
    </>
  );
  function App() {
    const [answer] = createSignal<any>(() => ask("todo"), { loadingValue: null } as any);
    const [todo, setTodo] = createOptimisticStore<any>(() => answer() ?? [], []) as any;
    const [doing, setDoing] = createOptimisticStore<any>(() => [{ id: 9 }], []) as any;
    const [selected, setSelected] = createSignal<any>(null);
    const [items] = createStore<any>(() => (selected() == null ? [] : ask("items" + selected())), []) as any;
    select = setSelected;
    add = action(function* () {
      setTodo((l: any) => [...l, { id: -1 }]);
      yield ask("add");
      refresh(answer);
    });
    move = action(function* () {
      setTodo((l: any) => l.filter((r: any) => r.id !== 1));
      setDoing((l: any) => [...l, { id: 1 }]);
      yield ask("move");
    });
    return (
      <main>
        <ul data-todo><For each={todo}>{(c: any) => <li>{c.id}</li>}</For></ul>
        <ul data-doing><For each={doing}>{(c: any) => <li>{c.id}</li>}</For></ul>
        <aside>
          <For each={selected() == null ? [] : [selected()]}>
            {() => <Detail id={selected()} todo={todo} items={items} loaded={answer() != null} />}
          </For>
        </aside>
      </main>
    );
  }
  const el = document.body.appendChild(document.createElement("div"));
  render(() => <App />, el);
  const col = (n: string) => [...el.querySelectorAll(`[data-${n}] li`)].map(p => p.textContent).join();
  await settle();
  await land("todo", [{ id: 1 }, { id: 2 }]);
  add(); await settle();                                   // guesses a new card
  select(2); await settle();
  await land("items2", [{ id: 21, text: "a" }]);
  await land("add");                                       // To do is asked again; the answer is out
  select(3); await settle();                               // held: its items are being asked
  expect(col("todo")).toBe("1,2,-1");
  move(); await settle();                                  // guesses card 1 from To do to Doing
  expect(col("doing")).toBe("9,1");
  expect(col("todo")).toBe("2,-1");
});
```
