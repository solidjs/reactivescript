Title: [main] An optimistic update stays on screen for good after everything has answered (regression from #5824)

Two lists are optimistic stores, and every row of one list also reads a third value. An action adds a row to that list, everything is refreshed, and then two more actions add a row to the other list and remove the first one again. All refreshes and all actions answer. The guessed row stays on screen.

Expected: "1". Actual: "1,guess", for good.

The test fails on main 5b21d70ac. It has not been released: it passes on 2.0.6 and on 55ca5c881, and starts failing with the next commit, e04212f90 (#5824).

What matters: it passes without the read of the third value in the rows, without the refresh of that value, or without the last removal.

This is the more common of the regressions I found on this main: thirteen runs of nine eval apps (board) end with a "(adding…)" row that never goes away, or with a list that no longer matches the server.

## Reproduction

`packages/signals/tests/`:

```ts
import { expect, test } from "vitest";
import {
  action,
  createOptimisticStore,
  createRenderEffect,
  createRoot,
  createSignal,
  flush,
  mapArray,
  refresh
} from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

test("guesses end once every action and refresh has answered", async () => {
  const waits: Record<string, ((v?: any) => void)[]> = {};
  const ask = (k: string) => new Promise<any>(r => (waits[k] ??= []).push(r));
  const land = async (k: string, v?: any) => {
    for (const r of waits[k].splice(0)) r(v);
    await tick();
  };
  let shown = "";
  let start!: (k: string) => void;
  let refreshAll!: () => void;

  createRoot(() => {
    const [todoAnswer] = createSignal<any[]>(() => ask("todo"), { loadingValue: [] });
    const [doingAnswer] = createSignal<any[]>(() => ask("doing"), { loadingValue: [] });
    const [limit] = createSignal<any>(() => ask("limit"), { loadingValue: 0 });
    const [todo, setTodo] = createOptimisticStore<any[]>(() => todoAnswer(), [], { key: "id" });
    const [doing, setDoing] = createOptimisticStore<any[]>(() => doingAnswer(), [], { key: "id" });

    // Every row in doing also reads the limit.
    const rows = mapArray(
      () => doing,
      row => {
        createRenderEffect(limit, () => {});
        return row;
      }
    );
    createRenderEffect(() => rows().length, () => {});
    createRenderEffect(() => todo.map(r => r.id).join(), v => void (shown = v));

    const steps: Record<string, () => void> = {
      enter: () => setDoing(l => [...l, { id: 3 }]),
      add: () => setTodo(l => [...l, { id: "guess" }]),
      leave: () => setDoing(l => l.filter(r => r.id !== 3))
    };
    start = action(function* (k: string) {
      steps[k]();
      yield ask(k);
    });
    refreshAll = () => {
      refresh(todoAnswer);
      refresh(doingAnswer);
      refresh(limit);
    };
  });
  flush();
  await tick();
  await land("todo", [{ id: 1 }]);
  await land("doing", []);
  await land("limit", 3);

  for (const step of [() => start("enter"), refreshAll, () => start("add"), () => start("leave")]) {
    step();
    await tick();
  }
  expect(shown).toBe("1,guess");

  await land("todo", [{ id: 1 }]);
  await land("doing", []);
  await land("limit", 3);
  for (const k of ["enter", "add", "leave"]) await land(k);
  expect(shown).toBe("1"); // stays "1,guess" for good
});
```
