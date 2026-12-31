import { expect, test } from "vitest";
import { For, Show, action, createMemo, createOptimisticStore, createSignal, flush, refresh } from "solid-js";
import { render } from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

test("a card moved by a guess keeps its own title beside a list", async () => {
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
    const [items] = createSignal<any>(() => ask("items"), { loadingValue: [] });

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
          <For each={items()}>{item => <p>{item}</p>}</For>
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
  await land("items", ["outline"]);
  expect(title()).toBe("Write");

  reask();
  await tick();
  await land("todo", cards()); // the items are still on their way
  move();
  await tick();
  expect(title()).toBe("Write"); // shows "Review", another card
  dispose();
});
