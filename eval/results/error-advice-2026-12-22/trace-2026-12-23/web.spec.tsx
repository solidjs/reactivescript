/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { For, Show, Errored, Loading, action, createMemo, createOptimistic, createOptimisticStore, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };
const server = () => {
  const waits: Record<string, any[]> = {};
  return {
    ask: (k: string) => new Promise<any>((r, j) => { (waits[k] ??= []).push([r, j]); }),
    land: async (k: string, v?: any) => { for (const [r] of waits[k].splice(0)) r(v); await tick(); },
    fail: async (k: string) => { for (const [, j] of waits[k].splice(0)) j(new Error("declined")); await tick(); },
    out: () => Object.values(waits).flat().length
  };
};
const mount = (view: () => any) => { const el = document.body.appendChild(document.createElement("div")); render(view, el); return el; };

test("the next key's content shows the previous key's list while a guess on that list is out", async () => {
  const s = server(); let add: any, select: any;
  const el = mount(() => {
    const [sel, setSel] = createSignal(1); select = setSel;
    const [items, setItems] = createOptimistic<string[]>(() => s.ask("items" + sel()));
    add = action(function* () { setItems((d: string[]) => [...d, "new"]); yield s.ask("add"); });
    return <><b>{sel()}</b><i><Show when={sel()} keyed>{(id: any) => <>#{id} {items().join()}</>}</Show></i></>;
  });
  await tick(); await s.land("items1", ["a"]); add(); await tick();
  expect(el.textContent).toBe("1#1 a,new");
  select(2); await tick();
  expect(el.textContent).toBe("1#1 a,new"); // S-44: held with the guess. Shows "1#2 a,new"
});

test("a card is in two lists: a second guess on a list never shows while a selection is held", async () => {
  const s = server(); let add: any, move: any, select: any;
  const el = mount(() => {
    const [todo, setTodo] = createOptimisticStore<any[]>(() => [{ id: 1 }, { id: 2 }], [], { key: "id" } as any);
    const [doing, setDoing] = createOptimisticStore<any[]>(() => [{ id: 3 }], [], { key: "id" } as any);
    const [sel, setSel] = createSignal(2); select = setSel;
    const info = createMemo(() => s.ask("info" + sel()));
    add = action(function* () { setTodo((d: any) => [...d, { id: 9 }]); yield s.ask("add"); });
    move = action(function* () { setTodo((d: any) => d.filter((x: any) => x.id !== 1)); setDoing((d: any) => [...d, { id: 1 }]); yield s.ask("move"); });
    const List = (p: any) => <ul>{p.rows.map((x: any) => x.id).join()}</ul>;
    const Detail = (p: any) => <>#{p.id} {todo.find(x => x.id === p.id) ? "in todo" : ""} {info()}</>;
    return <Loading fallback="wait"><List rows={todo} /><List rows={doing} /><i><Detail id={sel()} /></i></Loading>;
  });
  const lists = () => [...el.querySelectorAll("ul")].map(x => x.textContent);
  await tick(); await s.land("info2", "two"); add(); await tick(); select(3); await tick();
  expect(lists()).toEqual(["1,2,9", "3"]);
  move(); await tick();
  expect(lists()).toEqual(["2,9", "3,1"]); // shows ["1,2,9", "3,1"]
});

test("a section stays on its error after the re-ask succeeded, with nothing in flight", async () => {
  const s = server(); let save: any;
  const el = mount(() => {
    const col = (k: string) => { const [ans] = createSignal<any>(() => s.ask(k), { loadingValue: null } as any); const [rows, set] = createOptimisticStore<any[]>(() => ans() ?? [], [], { key: "id" } as any); return { ans, rows, set }; };
    const list = col("list"), other = col("other");
    save = action(function* (k: string) { other.set((d: any) => [...d, { id: k }]); yield s.ask(k); refresh(other.ans); refresh(list.ans); });
    return <><b>{other.rows.length}</b><i><Errored fallback="error"><Show when={list.ans() !== null} fallback="loading"><For each={list.rows}>{(r: any) => <>#{r.id}</>}</For></Show></Errored></i></>;
  });
  const shown = () => el.querySelector("i")!.textContent;
  await tick(); await s.land("list", [{ id: 1 }]); await s.land("other", []); save("a"); await tick(); save("b"); await tick();
  await s.land("b"); await s.land("other", []); await s.fail("list"); expect(shown()).toBe("#1");
  await s.land("a"); await s.land("other", []); await s.land("list", [{ id: 1 }]);
  expect(s.out()).toBe(0);
  expect(shown()).toBe("#1"); // shows "error", for good
});

test("a list's rows miss a guess its count takes, after a held re-ask failed", async () => {
  const s = server(); let move: any;
  const el = mount(() => {
    const col = (k: string) => { const [ans] = createSignal<any>(() => s.ask(k), { loadingValue: null } as any); const [rows, set] = createOptimistic<any[]>(() => ans() ?? []); return { ans, rows, set }; };
    const c: any = { todo: col("todo"), doing: col("doing"), done: col("done") };
    move = action(function* (id: number, to: string) {
      c.doing.set((d: any) => d.filter((x: any) => x.id !== id)); c[to].set((d: any) => [...d, { id }]);
      try { yield s.ask("move" + id); } catch {}
      refresh(c.todo.ans); refresh(c.doing.ans); refresh(c.done.ans);
    });
    const Col = (p: any) => <section><Errored fallback="error"><h2>{p.rows.length}</h2><Show when={p.ans !== null} fallback="loading"><For each={p.rows}>{(r: any) => <i>#{r.id}</i>}</For></Show></Errored></section>;
    return <><Col ans={c.todo.ans()} rows={c.todo.rows()} /><Col ans={c.doing.ans()} rows={c.doing.rows()} /><Col ans={c.done.ans()} rows={c.done.rows()} /></>;
  });
  const doing = () => el.querySelectorAll("section")[1].textContent;
  await tick(); await s.land("doing", [{ id: 3 }, { id: 4 }]); move(3, "todo"); await tick(); await s.land("done", [{ id: 5 }]);
  await s.fail("move3"); await s.land("todo", [{ id: 1 }]); await s.fail("doing"); expect(doing()).toBe("1#4");
  move(4, "done"); await tick();
  expect(doing()).toBe("0"); // shows "0#4"
});
