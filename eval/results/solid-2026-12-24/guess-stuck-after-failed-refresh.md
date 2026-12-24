Filed as solidjs/solid#5633.

Two guesses stay on screen for good after their actions have ended. Nothing is in flight, the title is "Old" again, and the screen still says "New".

A section shows a title and `latest(() => issues.length)`, the count of an optimistic store. `close` guesses the list empty and is accepted, so the list is asked again. `rename` guesses the title. The re-ask fails, then `rename` ends. The section should show its error. It keeps both guesses, `New 0`.

## Reproduction

`packages/web/test/`:

```tsx
/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Errored, action, createOptimistic, createOptimisticStore, flush, latest, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a guess leaves the screen when its action has ended and a list beside it failed", async () => {
  const waits: Record<string, [(v?: any) => void, (e: Error) => void]> = {};
  const ask = (k: string) => new Promise<any>((land, fail) => { waits[k] = [land, fail]; });
  const land = async (k: string, v?: any) => { waits[k][0](v); await tick(); };
  const fail = async (k: string) => { waits[k][1](new Error("no")); await tick(); };
  let rename: any, close: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [issues, setIssues] = createOptimisticStore<number[]>(() => ask("issues"), []);
    const [title, setTitle] = createOptimistic("Old");
    close = action(function* () { setIssues(() => []); yield ask("close"); refresh(issues); });
    rename = action(function* () { setTitle("New"); yield ask("rename"); });
    return <Errored fallback="error"><h2>{title()} </h2><i>{latest(() => issues.length)}</i></Errored>;
  }, el);
  await tick(); await land("issues", [1]);
  close(); await tick();
  rename(); await tick();
  await land("close");                    // the list is asked again
  await fail("issues");
  await land("rename");                   // nothing is in flight now, and the title is "Old" again
  expect(el.textContent).toBe("error");      // fails: "New 0"
});
```

## Expected

`error`: the list failed, and the section reads it. Whatever the count shows, `New` has no action left to stand for (F-11: a guess shows for as long as its hold is open).

## Actual

`New 0`, and it stays.

What matters:

- `latest()`: with a plain `issues.length` the section shows `error`
- the guess on the list: without it the section shows `error`
- the store: `createOptimistic` with an array shows `error`
- the element around the count: `{title()} {latest(() => issues.length)}` shows `error`

With the title outside the `Errored`, the title goes back to `Old`, but the count stays at the guessed `0`. So the count that never hears of the failure looks like the cause, and the title is stuck behind it.

Dev and production builds, on main `a362d58b8`. PR #5619 (at `e760ab546`) doesn't change it.
