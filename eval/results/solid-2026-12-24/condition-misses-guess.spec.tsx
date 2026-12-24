/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Show, action, createMemo, createOptimistic, createSignal, flush, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a condition shows a guess when it turns to a list that is being re-asked", async () => {
  const waits: Record<string, any> = {};
  const ask = (k: string) => new Promise<any>(r => { waits[k] = r; });
  const land = async (k: string, v?: any) => { waits[k](v); await tick(); };
  let reload: any, remove: any, open: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const done = createMemo<number[]>(() => ask("done"));
    const [doing, setDoing] = createOptimistic<number[]>(() => ask("doing"));
    const [shown, setShown] = createSignal(false);
    open = () => setShown(true);
    reload = () => refresh(done);
    remove = action(function* (id: number) { setDoing(l => l.filter(x => x !== id)); yield ask("remove"); });
    const Detail = () => {
      const inDoing = createMemo(() => doing().includes(4)), inDone = createMemo(() => done().includes(4));
      return <Show when={inDoing() || inDone()} fallback="gone">here</Show>;
    };
    return <main><b>{doing().join()} </b><Show when={shown()}><Detail /></Show></main>;
  }, el);
  await tick(); await land("done", [5]); await land("doing", [3, 4]);
  reload(); await tick();                      // `done` is asked again and still shows [5]
  open(); await tick();
  expect(el.textContent).toBe("3,4 here");
  remove(4); await tick();
  expect(el.textContent).toBe("3 gone");       // fails: "3 here"
});
