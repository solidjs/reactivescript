Title: A newly picked card shows with the previous card's items (production build, `<Show>` kept as a component)

One click writes `selected` and `asked` together. The detail reads `selected` for the heading and a list fetched for `asked` for the items. A move and an archive of other rows are in flight, so the new pick is held. When the last list it waits for lands, the heading changes to the new card, but the items are still the previous card's: "card 2: 1/1 done", where card 2 has 0/1. It corrects itself when the next answer lands.

Expected: the heading and the items change together, since one write asked for both.

Where it fails (main 8ec25a73b):

- it needs the production builds of `solid-js` and `@solidjs/web`. With those, it fails with the dev or the production build of `@solidjs/signals`
- with the dev builds the pick stays held one answer longer, and then heading and items change together
- it needs `<Show>` as a component. A production compile turns a plain `<Show>` into a ternary, and then the test passes. The `.rx` compiler keeps the component, and so does JSX that uses `Show` through another name

It is not a regression: it also fails on 80303fe5 (December 18), where the wrong items stay up longer. The symptom is close to #5735, but that one starts with 4a36957fc, and this fails on the commit before it.

What matters, from cutting the test down: both guesses of the move, the guess of the archive, clearing `selected` in `onFlush`, `<Errored>` around the detail, and picks stored as `{ id }` and read through a memo. Without any one of them the test passes. I don't know the cause.

It comes from an eval app (board, Opus 4, one-answer-at-a-time run).

## Reproduction

`packages/web/test/`, run with this config after pointing the three paths at production builds:

```js
import { defineConfig } from "vitest/config";
import solidPlugin from "@solidjs/vite-plugin";
export default defineConfig({
  // dev: true only keeps <Show> from being compiled away
  plugins: [solidPlugin({ compiler: "native", hot: false, dev: true, solid: { dev: true, hydratable: false } })],
  test: { environment: "jsdom", globals: true, server: { deps: { inline: true } } },
  resolve: { alias: [
    { find: /^@solidjs\/signals$/, replacement: "<signals>/dist/prod/index.js" },
    { find: /^solid-js\/internal$/, replacement: "<solid>/dist/internal.js" },
    { find: /^solid-js$/, replacement: "<solid>/dist/solid.js" },
    { find: /^@solidjs\/web$/, replacement: "<web>/dist/web.js" } ] }
});
```

```tsx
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
```
