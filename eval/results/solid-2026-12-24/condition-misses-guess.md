Filed as solidjs/solid#5634.

A guess shows in a list but not in a condition that reads the same list. The list drops card 4 while the panel beside it still says card 4 is there, until an unrelated re-ask lands.

`done` is being asked again and still shows its answer. A panel then opens whose condition is `inDoing() || inDone()`, two memos. It shows, because card 4 is in `doing`. A guess takes card 4 out of `doing`, so the condition turns to `inDone()`, which waits for the re-ask. The panel keeps the value from before the guess.

## Reproduction

`packages/web/test/`:

```tsx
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
```

## Expected

`3 gone` right after `remove(4)`. F-11: from its flush, a guess is the value of its slot for the screen for as long as its hold is open. `done` has an answer to show, `[5]`, and the same condition written without the memos uses it.

## Actual

| | screen |
| --- | --- |
| the panel opens | `3,4 here` |
| `remove(4)` | **`3 here`** |
| `done` lands | `3 gone` |

What matters:

- the refresh before the panel opens: without it, or with the panel open first, the test passes
- `inDone` as a memo: `inDoing() || done().includes(4)` passes, and so does one memo over both lists

A ternary in place of the `<Show>` fails the same way.

On main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it. #5608 is about a signal write waiting for an unrelated refresh through a memo. This is about a guess, and the two readers of it disagree on screen.
