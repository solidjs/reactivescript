# An element whose attribute effect is pending is inserted with default attributes

**Solid:** main 4f080eccc (includes #5500).

An element can mount while the value one of its attributes reads is being re-asked. If that attribute's effect is pending at that moment, it doesn't run, but the element is still inserted into the DOM, with its default attributes. The screen then shows a button enabled next to a sibling button that reads the same value and stays disabled, because the sibling's effect ran before the re-ask and keeps its held value. Expected: the new element is either held with its row, or not inserted until its attributes are applied.

The usual way to get there is a ternary in a component prop, `n={countAns() == null ? -1 : countAns()!.length}`. The compiler turns the condition into a memo that the getter creates on each read. A memo created during the re-ask has no previous value, so it is pending, and the attribute effect waits. I logged the reads: the new button's `disabled` never computes. With the same expression as a `createMemo` made before the re-ask, or as `countAns()?.length ?? -1`, the test passes, because both return the held value.

```tsx
const Btn = (props: { n: number }) => <button disabled={props.n >= 3}>right</button>;

const [listAns] = createSignal(() => ask("list"), { loadingValue: null });
const [countAns] = createSignal(() => ask("count"), { loadingValue: null });
const [list, setList] = createOptimisticStore(() => listAns() ?? [], [], { key: "id" });

const bump = action(function* () { yield ask("bump"); refresh(countAns); });
const add = action(function* (title) {
  setList(rs => [...rs, { id: -1, title }]);
  const r = yield ask("add");
  setList(rs => rs.map(x => (x.id === -1 ? r : x)));
  refresh(listAns);
});

<For each={list}>{c => (
  <li>{c.title}
    <Show when={c.id > 0}><Btn n={countAns() == null ? -1 : countAns()!.length} /></Show>
  </li>
)}</For>
```

Steps:
1. Answer `list` with `[{1, spec}]` and `count` with 3 items. Row 1's button is disabled.
2. Call `bump()` and `add("alpha")`.
3. Answer `bump`. This re-asks `count`.
4. Answer `add` with `{10, alpha}`. The row gets its id, so its button mounts.

Expected: both buttons are disabled. Actual: "alpha"'s button is enabled.

Full test (jsdom, `packages/web/test`): `ternary-prop-attribute-lost-on-mount.spec.tsx`.

Found by fuzzing a board app in which a To do card's "move right" stayed enabled while Doing was full. Two apps were affected, and moving the ternary into a named memo fixed both.
