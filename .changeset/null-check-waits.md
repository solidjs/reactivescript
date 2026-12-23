---
"@reactivescript/runtime": patch
---

Fixed: `rows == null` (or `!=`) on a list kept as a store never read the list, so it didn't count as loading: a button
with `disabled={rows == null}` inside `loading` was there, enabled, before the answer, and its handler threw
`NotReadyError`. The comparison now waits for the answer, and fails if the question fails (S-store-11).
