Filed as solidjs/solid#5652.

Title: A guess beside a held memo that failed crashes when `equals` calls the error equal

A memo throws while its new value is held behind an unanswered question. An action then guesses on something the memo also reads. The flush throws `TypeError: Cannot read properties of undefined (reading '_x')`.

It needs an `equals` that calls the error equal to the old value. `Show`'s own `(a, b) => !a === !b` does, so a failing `Show` condition hits it.

When the staged value equals the old one, `scheduler.ts` drops `_pendingValue` but leaves `CONFIG_STAGED_ERROR` set. `laneDirty` then reads `_pendingValue.source._x`. Skipping that shortcut for a staged error (`!(n._config & CONFIG_STAGED_ERROR) &&`) fixes it, and the signals suite passes with it.

Fails on main 9f98d758a and on 40947eeb0. The other three tests in the file pass and are there as controls.

## Reproduction

`packages/signals/tests/`:

```tsx
import { expect, test } from "vitest";
import {
  action,
  createErrorBoundary,
  createMemo,
  createOptimistic,
  createRenderEffect,
  createRoot,
  createSignal,
  flush
} from "../src/index.js";

const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  flush();
};

function setup(equals?: (a: unknown, b: unknown) => boolean) {
  const [id, setId] = createSignal(1);
  const [n, setN] = createOptimistic(1);
  const land: Record<number, () => void> = {};
  let cond = "",
    detail = "";
  createRoot(() => {
    const answer = createMemo(() => {
      const i = id();
      return new Promise<string>(r => (land[i] = () => r("answer " + i)));
    });
    const open = createMemo(
      () => {
        n();
        if (id() === 2) throw new Error("boom");
        return true;
      },
      equals ? { equals } : undefined
    );
    createRenderEffect(answer, v => void (detail = v));
    const view = createErrorBoundary(
      () => (open() ? "open" : "closed"),
      e => "error: " + (e() as Error).message
    );
    createRenderEffect(view as () => string, v => void (cond = v));
  });
  flush();
  return { setId, setN, land, get: () => cond + " | " + detail };
}

for (const [name, equals] of [
  ["default equality", undefined],
  ["truthiness equality", (a: unknown, b: unknown) => !a === !b]
] as const) {
  test("a held memo's error shows when the hold lands: " + name, async () => {
    const s = setup(equals);
    s.land[1]();
    await tick();
    expect(s.get()).toBe("open | answer 1");
    s.setId(2);
    flush();
    expect(s.get()).toBe("open | answer 1");
    s.land[2]();
    await tick();
    expect(s.get()).toBe("error: boom | answer 2");
  });

  test("a guess beside it doesn't crash: " + name, async () => {
    const s = setup(equals);
    s.land[1]();
    await tick();
    s.setId(2);
    flush();
    let done!: () => void;
    const run = action(function* () {
      s.setN(5);
      yield new Promise<void>(r => (done = r));
    });
    const p = run();
    flush();
    done();
    await p;
    s.land[2]();
    await tick();
    expect(s.get()).toBe("error: boom | answer 2");
  });
}
```
