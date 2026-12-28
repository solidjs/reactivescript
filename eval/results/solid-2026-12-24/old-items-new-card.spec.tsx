/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createMemo, createOptimisticStore, createSignal, Errored, flush, For, onFlush, refresh, Show } from "solid-js";
import { render } from "@solidjs/web";

// Fails with the production builds of solid-js and @solidjs/web (see the .md);
// passes with the dev builds, which keep the old screen until the answers are in.
test("a newly picked card never shows with the previous card's items", async () => {
  const waits: Record<string, ((v?: any) => void)[]> = {};
  const ask = (k: string) => new Promise<any>(r => { (waits[k] ??= []).push(r); });
  const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); flush(); } };
  const answer = (k: string, x?: any) => { for (const r of waits[k].splice(0)) r(structuredClone(x)); return tick(); };
  const has = (rows: any, id: any) => rows.findIndex((r: any) => r.id === id) >= 0;

  function App() {
    const [todoAnswer] = createSignal<any>(() => ask("todo"), { loadingValue: null } as any);
    const [doingAnswer] = createSignal<any>(() => ask("doing"));
    const [todo, setTodo] = createOptimisticStore<any>(() => todoAnswer() ?? [], [], { key: "id" }) as any;
    const [doing, setDoing] = createOptimisticStore<any>(() => doingAnswer() ?? [], [], { key: "id" }) as any;
    // Both are written together by every pick.
    const [selected, setSelected] = createSignal<any>(null);
    const [asked, setAsked] = createSignal<any>(null);
    const [itemsAnswer] = createSignal<any>(() => (asked() === null ? [] : ask("items" + asked().id)));
    const [items, setItems] = createOptimisticStore<any>(() => itemsAnswer(), [], { key: "id" }) as any;
    const pick = (id: number) => { setSelected({ id }); setAsked({ id }); };
    const toggle = action(function* () { setItems((l: any) => { l[0].done = true; }); yield ask("toggle"); refresh(itemsAnswer); });
    const move = action(function* (row: any) {
      setTodo((l: any) => { l.push(row); }); setDoing((l: any) => l.filter((r: any) => r.id !== row.id));
      yield ask("move"); refresh(doingAnswer);
    });
    const archive = action(function* (id: number) {
      setDoing((l: any) => l.filter((r: any) => r.id !== id));
      yield ask("archive"); refresh(todoAnswer); refresh(doingAnswer);
    });
    const Column = (p: any) => <section>{p.answer === null ? "loading" : <ul><For each={p.rows}>{(r: any) =>
      <li><button class={"pick" + r.id} onClick={() => pick(r.id)}>{r.id}</button><button class={"move" + r.id} onClick={() => move({ ...r })} /></li>}</For></ul>}</section>;
    const Detail = () => {
      const id = createMemo(() => selected()?.id);
      return <Show when={!has(todo, id()) && !has(doing, id())} fallback={<>
        <p class="detail">card {id()}: {items.filter((x: any) => x.done).length}/{items.length} done</p>
        <button class="archive" onClick={() => { onFlush(() => { setSelected(null); }); archive(id()); }} />
        <button class="toggle" onClick={() => toggle()} />
      </>}>none</Show>;
    };
    return <main><Column rows={todo} /><Column rows={doing} answer={doingAnswer()} />
      <Show when={selected() === null} fallback={<Errored><Detail /></Errored>}>select</Show></main>;
  }

  const el = document.body.appendChild(document.createElement("div"));
  render(() => <App />, el);
  const seen: string[] = [];
  const look = async (p: any) => { await p; seen.push(el.querySelector(".detail")?.textContent ?? "-"); };
  const click = (c: string) => { (el.querySelector("." + c) as any).click(); return tick(); };
  await tick();
  await look(answer("doing", [{ id: 3 }, { id: 4 }]));
  await look(click("pick4"));
  await look(answer("items4", [{ id: 41, done: false }]));
  await look(answer("todo", [{ id: 1 }, { id: 2 }]));
  await look(click("toggle")); // card 4 is 1/1 done
  await look(click("move3"));
  await look(answer("toggle")); // asks card 4's items again
  await look(click("archive")); // archives card 4
  await look(click("pick2"));
  await look(answer("move"));
  await look(answer("doing", [{ id: 4 }]));
  await look(answer("archive"));
  await look(answer("items2", [{ id: 21, done: false }])); // card 2 is 0/1 done
  await look(answer("todo", [{ id: 1 }, { id: 2 }, { id: 3 }]));
  if (waits.doing.length) await look(answer("doing", []));
  expect(seen).not.toContain("card 2: 1/1 done");
});
