# An element mounted while a prop's ternary condition is re-asked shows a stale attribute

**Solid:** main 4f080eccc (includes #5500).

A component prop written as a ternary over an async signal, `n={countAns() == null ? -1 : countAns()!.length}`, compiles to a getter that creates a memo for the condition on every read. Rows mount while `countAns` is re-asked. A row that mounted earlier keeps the held value (its `disabled` stays `true`). A row that mounts during the re-ask gets `disabled={false}`, so its button is enabled next to a disabled sibling that reads the same value.

The same expression as a `createMemo` outside the JSX passes, and so does `countAns()?.length ?? -1`. Only the ternary, with the compiler's memo inside the getter, fails.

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
