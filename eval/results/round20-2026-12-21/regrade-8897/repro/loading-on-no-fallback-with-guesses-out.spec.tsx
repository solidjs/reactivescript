/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Loading, Show, action, createOptimisticStore, createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";

type Card = { id: number; title: string };
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("Loading on(key) shows the previous key's list instead of its fallback, with guesses out", async () => {
  const waits = new Map<string, (v: any) => void>();
  const ask = (key: string) => new Promise<any>(res => waits.set(key, res));
  const land = async (key: string, v: any) => { waits.get(key)!(v); waits.delete(key); await tick(); };

  let api: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [todo, setTodo] = createOptimisticStore(() => ask("todo"), [] as Card[], { key: "id" } as any);
    const [doing, setDoing] = createOptimisticStore(() => ask("doing"), [] as Card[], { key: "id" } as any);
    const [sel, setSel] = createSignal(0);
    const [items, setItems] = createOptimisticStore(() => sel() === 0 ? [] : ask("list:" + sel()), [] as { id: number; done: boolean }[], { key: "id" } as any);
    const swap = action(function* () { setDoing((rs: Card[]) => [rs[1], rs[0]]); yield ask("swap"); });
    const toggle = action(function* () {
      setItems((xs: any) => { xs[0].done = true; });
      setDoing((rs: Card[]) => rs.map(r => ({ ...r })));
      yield ask("toggle");
    });
    const move = action(function* () {
      setDoing((rs: Card[]) => rs.filter(r => r.id !== 3));
      setTodo((rs: Card[]) => [...rs, { id: 3, title: "Review PR" }]);
      yield ask("move");
    });
    api = { swap, toggle, move, setSel };
    const card = () => todo.find(c => c.id === sel()) ?? doing.find(c => c.id === sel()) ?? null;
    return (
      <section id="detail">
        <Show when={sel()} fallback={<p>select a card</p>}>
          <Show when={card() !== null} fallback={<p>none</p>}>
            <h2>#{card()?.id} {card()?.title}</h2>
            <Loading on={sel()} fallback={<p>loading list</p>}><p>{items.length} items</p></Loading>
          </Show>
        </Show>
      </section>
    );
  }, el);
  const detail = () => el.querySelector("#detail")!.textContent;
  await tick();
  await land("todo", [{ id: 1, title: "Write spec" }, { id: 2, title: "Fix login" }]);
  await land("doing", [{ id: 3, title: "Review PR" }, { id: 4, title: "Deploy" }]);
  // three actions that stay out; each guesses on Doing, the second on the list too, the third on To do too
  api.swap(); await tick();
  api.setSel(4); await tick(); await land("list:4", [{ id: 41, done: false }]);
  api.toggle(); await tick();
  api.move(); await tick();
  expect(detail()).toBe("#4 Deploy1 items");
  api.setSel(0); await tick();                      // clear the selection
  expect(detail()).toBe("select a card");
  api.setSel(2); await tick();                      // select #2: its list is asked and has not answered
  expect(detail()).toBe("#2 Fix loginloading list");   // fails: "#2 Fix login0 items"
});
