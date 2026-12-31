Title: [main] A button stays enabled after a second optimistic update when its condition is an inline `&&` (regression from #5778)

A button is disabled by `full() && props.column === "todo"`, where `full` says that an optimistic list has three rows. The list is refreshed. An action removes a row, so the button is enabled, which is right. The list answers, and a second action adds a row. The list shows three rows again, but the button stays enabled.

Expected: `["4,2,8", true]`. Actual: `["4,2,8", false]`.

The test fails on main cece03431 (dev and production builds). It has not been released: it passes on 2.0.6 and on 6276fca9f, and starts failing with the next commit, dac71fcdc (#5778). The fix for #5845 doesn't change it, and neither does the change in #5847.

What matters: it passes with `disabled={full()}` (the `&&` is compiled to a memo of its own), without the refresh, or with `createOptimisticStore` in place of `createOptimistic`.

Found by an eval app (board): a card can be moved into a column that is already full.

## Reproduction

`packages/web/test/`:

```tsx
import { expect, test } from "vitest";
import { action, createMemo, createOptimistic, createSignal, flush, refresh } from "solid-js";
import { render } from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

test("a button in a row follows both guesses on another list", async () => {
  let land!: (v: number[]) => void;
  let refreshDoing!: () => void;
  let guess!: (change: (l: number[]) => number[]) => Promise<void>;

  const Move = (props: any) => <button disabled={props.blocked}>move to doing</button>;
  const App = () => {
    const [answer] = createSignal<number[]>(() => new Promise<number[]>(r => (land = r)), { loadingValue: [] });
    const [doing, setDoing] = createOptimistic<number[]>(() => answer());
    const full = createMemo(() => doing().length >= 3);
    const props = { column: "todo" };
    refreshDoing = () => void refresh(answer);
    guess = action(function* (change: (l: number[]) => number[]) {
      setDoing(change);
      yield new Promise(() => {});
    });
    return (
      <>
        <Move blocked={full() && props.column === "todo"} />
        <p>{doing().join()}</p>
      </>
    );
  };

  const root = document.createElement("div");
  const dispose = render(() => <App />, root);
  const shown = () => [root.querySelector("p")!.textContent, root.querySelector("button")!.disabled];
  flush();
  await tick();
  land([3, 4, 2]);
  await tick();
  expect(shown()).toEqual(["3,4,2", true]);

  refreshDoing();
  await tick();
  guess(l => l.filter(id => id !== 3));
  await tick();
  expect(shown()).toEqual(["4,2", false]);
  land([3, 4, 2]);
  await tick();
  guess(l => [...l, 8]);
  await tick();
  expect(shown()).toEqual(["4,2,8", true]); // the button stays enabled
  dispose();
});
```
