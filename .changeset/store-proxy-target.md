---
"@reactivescript/runtime": patch
"@reactivescript/compiler": patch
---

Fixed: on Solid 2.0.6 a store proxy answers `$TARGET` with `undefined` (solidjs/solid#4906), which the runtime used to
tell a store from a plain value and to compare through one. An effect over a store halted on mount (S-effect-store-1),
a field's cleanup no longer removed its row (S-region-7), and `latest` of a store kept a stale value (S-store-7). The
runtime now tells a store by `$PROXY` and compares through one by `snapshot()`. One case is still open on Solid's side:
`==` against a row whose fields the store has since changed (05 DV-24, solidjs/solid#5512): remove such rows by key.
The reference now runs on Solid 2.0.6, where `pending?` under a new question under a guess reads `true` (DV-22 retired)
(#129).
