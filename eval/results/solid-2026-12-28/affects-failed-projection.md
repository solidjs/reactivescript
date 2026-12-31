# `affects` on a projection whose fetch failed doesn't make it pending

**Version:** main 08490a9 (source and dev build) and 8ec25a73b (dev and prod builds).

A keyed list is a projection over a fetch: `rows = createProjection(() => src(), [], { key: "sku" })`, where `src` is
an async memo. The first fetch fails, and an error fallback shows a retry button. The retry is the usual declared
reload:

```ts
const retry = action(function* () {
  affects(rows);   // the store
  refresh(src);
});
```

`isPending(() => rows.length)` stays `false` until the second fetch answers, so the fallback can't show that the list
is loading again. It works in two nearby cases:

- when the first fetch succeeded, `affects(rows)` marks the list pending at once
- after a failure, `affects(src)` (the memo under the projection) marks it pending at once

So only the store form after a failure misses. My guess is that `affects(store)` marks the store's live nodes, and a
projection whose source failed has none for the mark to land on.

**Repro:** `affects-failed-projection.test.ts` (drop it into `packages/signals/tests`). The two controls pass, and the
third test fails: `expected false to be true`.

**Found by:** a ReactiveScript reference app (`products key sku = await fetchProducts(aisle)` with a retry under
`errored`): after the retry, the list kept showing its error instead of `loading`.
