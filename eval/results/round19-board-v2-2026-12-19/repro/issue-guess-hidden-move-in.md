# A guess that moves a row from one optimistic store into another doesn't reach the screen (after #5486)

**Solid main ef4b5ae2a**, which includes #5486. jsdom.

This is the #5484 symptom again with a different trigger: the store holds the guess, but a text reading `store.length` keeps the old count. Here's the setup:
- Two keyed `createOptimisticStore`s ("Doing" and "Done"), each over an async answer.
- A panel finds the selected card in either store, under `<Show when={selected()}>` and an inner `<Show when={found() == null} fallback={...}>`.

Steps:
1. Doing is answered as `[3, 4]`. Card 4 is selected.
2. A reorder of card 3 is guessed and stays out. Its action re-asks Done when it ends.
3. Card 4 is archived (guessed, still out), and an `onFlush` clears the selection.
4. Done is answered as `[5]`. The reorder is answered, so Done is re-asked.
5. Card 5 is selected and moved into Doing. The guess takes Done's row (`doneS.find(...)`) and appends it to Doing.

At the end, Doing's store is `[3, 5]`, but the heading reading `doingS.length` still shows `1`.

Each of the following is needed. Without any one of them, the heading shows 2:
- the moved row is the other store's row (appending a fresh `{ id: 5 }` passes);
- the `onFlush` that clears the selection;
- the inner `Show` with a fallback (a ternary in text passes);
- the reorder's `refresh` of Done.

The `refresh` after the move itself is not needed.

Found in a board app, where a card then showed in Doing and Done at once (rx-opus-4 fuzz seed 11, still failing on ef4b5ae2a after #5486 fixed the reduced repro in #5484).

Repro (put in `packages/web/test/`, run with `npx vitest run`):

```tsx
/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Show, action, createOptimisticStore, createSignal, flush, onFlush, refresh } from "solid-js";
import { render } from "@solidjs/web";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };
type Card = { id: number };

test("a column's count shows its store's guess after a move in", async () => {
  // a fake server: each ask waits until the test answers its key; one answer settles every ask of the key
  const waits: Record<string, ((v: any) => void)[]> = {};
  const ask = (key: string) => new Promise<any>(res => { (waits[key] ??= []).push(res); });
  const land = async (key: string, v: any) => { const rs = waits[key] ?? []; if (!rs.length) throw new Error("not asked: " + key); waits[key] = []; for (const r of rs) r(structuredClone(v)); await tick(); };

  let doing: Card[] = [], done: Card[] = [], ops: any;
  const c = document.body.appendChild(document.createElement("div"));
  render(() => {
    // two columns: keyed optimistic stores over async answers
    const [doingAns] = createSignal(() => ask("fetch doing"), { loadingValue: null } as any);
    const [doneAns] = createSignal(() => ask("fetch done"), { loadingValue: null } as any);
    const [doingS, setDoing] = createOptimisticStore(() => doingAns() ?? [], [] as Card[], { key: "id" } as any);
    const [doneS, setDone] = createOptimisticStore(() => doneAns() ?? [], [] as Card[], { key: "id" } as any);
    doing = doingS; done = doneS;
    const [selected, setSelected] = createSignal<number | null>(null);
    // writes: guess, then wait for the server (a reorder then re-asks Done)
    const reorder = action(function* (id: number, j: number) {
      setDoing((rs: Card[]) => { const c = rs.find(r => r.id == id)!; const rest = rs.filter(r => r.id != id); return [...rest.slice(0, j), c, ...rest.slice(j)]; });
      yield ask("reorder " + id);
      refresh(doneAns);
    });
    const archive = action(function* (id: number) { setDoing((rs: Card[]) => rs.filter(r => r.id != id)); yield ask("archive " + id); });
    // moving a card from Done into Doing: the guess puts Done's row into Doing
    const moveIn = action(function* (id: number) {
      const c = doneS.find((r: Card) => r.id == id)!;
      setDone((rs: Card[]) => rs.filter(r => r.id != id));
      setDoing((rs: Card[]) => [...rs, c]);
      yield ask("move in " + id);
    });
    ops = { reorder, archive, moveIn, setSelected };
    // the selected card's panel: finds the card in either column
    const found = () => doingS.find((x: Card) => x.id == selected()) ?? doneS.find((x: Card) => x.id == selected());
    return <>
      <h2 id="doing">{doingS.length}</h2>
      <Show when={selected()}>
        <Show when={found() == null} fallback={<b>card</b>}><p>not found</p></Show>
      </Show>
    </>;
  }, c);
  const head = () => c.querySelector("#doing")!.textContent;

  await tick();
  await land("fetch doing", [{ id: 3 }, { id: 4 }]);
  ops.setSelected(4); await tick();
  ops.reorder(3, 1); await tick();                                              // still out
  { onFlush(() => ops.setSelected(null)); ops.archive(4); } await tick();      // still out
  await land("fetch done", [{ id: 5 }]);
  await land("reorder 3", {});                                                     // Done is re-asked
  ops.setSelected(5); await tick();
  ops.moveIn(5); await tick();
  expect(doing.map(x => x.id)).toEqual([3, 5]);
  expect(head()).toBe("2");                                                      // fails: "1"
});
```
