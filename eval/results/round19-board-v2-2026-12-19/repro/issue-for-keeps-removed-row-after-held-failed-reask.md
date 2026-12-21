# For keeps a row its keyed optimistic store removed, while an earlier action holds a failed re-ask

**Solid:** main 12369f247; also with #5500 applied.

An action guesses a row's title, then re-asks the list and one other answer. The list re-ask fails while the other answer is still out, so the action (and its failure) is held. That is expected.

A second action then guesses a row away. Now the screen disagrees with itself:
- `cards.length` says 1.
- `<For each={cards}>` over the same store still shows both rows.

Once everything settles, the screen is right again. The tear lasts while the first action holds.

```tsx
const [cardsAns] = createSignal(() => ask("cards"), { loadingValue: null });
const [cards, setCards] = createOptimisticStore(() => cardsAns() ?? [], [], { key: "id" });
const [other] = createSignal(() => ask("other"), { loadingValue: null });

const rename = action(function* (id, title) {
  setCards(rs => rs.map(c => (c.id === id ? { ...c, title } : c)));
  try { yield ask("rename"); } catch {}
  refresh(cardsAns);
  refresh(other);
});
const remove = action(function* (id) {
  setCards(rs => rs.filter(c => c.id !== id));
  try { yield ask("remove"); } catch {}
  refresh(cardsAns);
});

<Errored fallback={<p>error</p>}>
  <h2 id="count">{cards.length}</h2>
  <Show when={cardsAns() != null}>
    <For each={cards}>{c => <span class="card">{c.title}</span>}</For>
  </Show>
  <p>{other()}</p>
</Errored>
```

Steps:
1. Answer `other` and `cards` with `[{1, spec}, {2, login}]`.
2. `rename(1, "SPEC")`, then answer `rename`. This re-asks `cards` and `other`.
3. Fail the `cards` re-ask. `other` is still out. The screen shows 2 / "SPEC,login".
4. `remove(2)`.

Expected: count 1, rows "SPEC". Actual: count 1, rows "SPEC,login".

Without the rename's guess, the failure shows at once in the Errored fallback, and there is no tear.

Full test: `packages/web/test` (jsdom), attached as `for-keeps-removed-row-after-held-failed-reask.spec.tsx`.

Found by fuzzing an app with three keyed optimistic column stores, where each column's heading reads `length` and its rows render with `For`.
