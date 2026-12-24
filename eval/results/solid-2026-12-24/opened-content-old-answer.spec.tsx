/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Show, action, createMemo, createOptimistic, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("content opened while two lists are re-asked never shows the previous key's answer", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let save: any, select: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [selected, setSelected] = createSignal<number | null>(null); select = setSelected;
    const todo = createMemo(() => ask("todo"));
    const [doing, setDoing] = createOptimistic<number[]>(() => ask("doing"));
    const items = createMemo<string[]>(() => (selected() == null ? [] : ask("items" + selected())));
    save = action(function* () { setDoing(l => [...l].reverse()); yield ask("save"); refresh(todo); refresh(doing); });
    const Detail = () => {
      const id = createMemo(() => selected());
      return <Show when={todo().includes(id()) || doing().includes(id()!)}><p>{items().length} items</p></Show>;
    };
    return <main><Show when={selected() != null} fallback="nothing selected"><Detail /></Show></main>;
  }, el);
  await tick(); await land("todo", [1, 2]); await land("doing", [3, 4]);
  save(); await tick(); await land("save");      // accepted: both lists are re-asked, the guess still stands
  select(3); await tick(); await land("items3", ["a", "b"]);
  expect(el.textContent).toBe("nothing selected");
  await land("todo", [1, 2]);
  expect(el.textContent).not.toBe("0 items");    // fails: the answer from before anything was selected
  await land("doing", [4, 3]);
  expect(el.textContent).toBe("2 items");
});
