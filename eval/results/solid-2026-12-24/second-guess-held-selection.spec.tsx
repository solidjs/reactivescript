/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { For, Show, action, createOptimistic, createOptimisticStore, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a second guess on a list never shows while a selection is held", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let add: any, remove: any, select: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [cards, setCards] = createOptimistic<number[]>(() => ask("cards"));
    const [selected, setSelected] = createSignal<number | null>(null); select = setSelected;
    const [items] = createOptimisticStore<any[]>(() => (selected() == null ? [] : ask("items" + selected())), [], { key: "id" });
    add = action(function* () { setCards(c => [...c, 9]); yield ask("add"); refresh(cards); });
    remove = action(function* (id: number) { setCards(c => c.filter(x => x !== id)); yield ask("remove"); });
    return <>
      <p>{cards().join()}</p>
      <For each={selected() == null ? [] : [selected()]}>{() =>
        <Show when={cards().includes(selected()!)}>
          <For each={items}>{it => <Show when={!it.hidden}><i>{it.id}</i></Show>}</For>
        </Show>}
      </For>
    </>;
  }, el);
  const shown = () => el.querySelector("p")!.textContent;
  await tick(); await land("cards", [1, 2, 3]);
  add(); await tick(); select(2); await tick();
  await land("add"); await land("items2", [{ id: 21 }]);
  select(3); await tick();
  expect(shown()).toBe("1,2,3,9");
  remove(1); await tick();
  expect(shown()).toBe("2,3,9"); // shows "1,2,3,9"
});
