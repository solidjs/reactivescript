# Trace of the fuzz failures in the 36 error-advice `.rx` apps, 2026-12-23

Every shortened step list that still failed on Solid main was traced to a cause where one could be found.
The plain Solid tests here fail on Solid main `da4c99a1e` (which includes #5572) and on older builds.
Filed 2026-12-23 as solidjs/solid #5574 to #5580, in this order. None is #5117: all seven still fail with that issue's `holdWithDerive` branch turned off.

Run one test at a time (`-t`), since the first one halts reactivity for the rest of its file:
`signals.test.ts` goes in `packages/signals/tests`, `web.spec.tsx` in `packages/web/test`.

## Solid bugs

1. (#5574) **Two overlapping guesses on a nested field re-run their readers forever.** Two actions guess `view.issue.title` in a
   `createOptimisticStore(() => otherStore)`, then both writes land. Two render effects that read `view.issue` keep
   re-running each other inside one flush, so the page hangs until it runs out of memory.
   Expected: they settle on the second title. (`signals.test.ts`, first test; found in desk9-rx-opus-5)
2. (#5575) **An accepted write shows the old value while another action's guess on the list is out.** One action guesses a row's
   field, another guesses a row away, then the first is accepted and replaces its row. The row shows neither the guess
   nor the accepted value until the second action ends. Expected: the accepted value.
   (`signals.test.ts`, second test; desk9-rx-opus-5)
3. (#5576) **Content still on screen misses a guess while its replacement loads.** The heading outside shows the guess, a memo
   (or a nested `<Show>`) in the outgoing keyed content doesn't. Expected: both show it.
   (`signals.test.ts`, third test; board-rx-opus-1, board-rx-opus-6)
4. (#5577) **The next key's content shows the previous key's list.** With a guess on the list out, switching a `<Show keyed>` whose
   content is a fragment, in an element of its own, shows `#2` with `#1`'s rows, even after `#2`'s answer.
   With an element as the content it holds correctly. Expected: the switch holds with the guess (S-44).
   (`web.spec.tsx`, first test; board-rx-opus-1, board-rx-haiku-6)
5. (#5578) **A second guess on a list never shows while a selection is held.** If the held selection's content reads that list, a
   card moved to another list shows in both. Expected: it leaves the first one. (`web.spec.tsx`, second test; board-rx-opus-6)
6. (#5579) **A section stays on its error after the re-ask succeeded.** The refresh failure was held by other actions; when
   everything has landed and nothing is in flight, `<Errored>` still shows its fallback. Expected: the rows.
   (`web.spec.tsx`, third test; board-rx-opus-6)
7. (#5580) **A list's rows miss a guess that its count takes.** After a held re-ask failed, a guess removes a row: the count says 0
   and the row stays. Same symptom as #5505 (closed 2026-12-21), but with `createOptimistic` instead of a keyed store.
   Expected: no rows. (`web.spec.tsx`, fourth test; board-rx-haiku-1)

## Our bug

`x == null` on a list that compiles to a store never reads the store, so it doesn't count as loading. A button with
`disabled={labels == null}` is enabled while the labels load, and its handler throws `NotReadyError`.
`null-check.patch` reads the store in that check; with it, all three failing step lists of desk9-rx-opus-2 pass.

## The apps' own faults

board-rx-opus-4 seed 13 and limit seed 5: its card lookup reads the failed To do column before the card's own column.

## No cause found

- board-rx-opus-4 seed 11, limit seed 8: the checklist count is 0/0 after its answer landed.
- board-rx-haiku-1 limit seed 15: count and rows differ; probably bug 7, not proven.
- board-rx-haiku-2 limit seed 12: the detail names the old column.
- board-rx-haiku-6 seed 17, limit seed 5: a placeholder shows beside its added card (like #4874, closed; plain attempts pass).
- desk9-rx-haiku-3 seeds 13, 15: the detail title is old after a rename.
- desk9-rx-haiku-4 seed 1: the tab count differs from the rows.
- desk9-rx-opus-4 seeds 3, 18: wrong at rest; it keeps a write log by hand, so probably the app.

`steps/` has the shortened step lists, `tools/` the scripts that made and replay them (they belong in `eval/harness`).

## Also found: a Solid regression (solidjs/solid#5588)

`s39.spec.tsx` (Solid's own scenario S-39, row 2′): a branch mounts with a fresh `<Loading>` while an action holds
`s`, and its memo asks with `latest(s)`. When the answer lands, the section keeps its fallback until the action ends.
Expected: the content. It passes before #5523 (`cf25d1266`) and fails from it (`ec9719273`) to `da4c99a1e`.
Our scenario S-solid-39 fails for this reason on newer Solid.
