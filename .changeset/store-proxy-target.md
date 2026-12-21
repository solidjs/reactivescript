---
"@reactivescript/runtime": patch
"@reactivescript/compiler": patch
---

Fixed: on Solid 2.0.6 a store proxy answers `$TARGET` with `undefined` (solidjs/solid#4906), which the runtime used to
tell a store from a plain value and to compare through one. An effect over a store halted on mount (S-effect-store-1),
a field's cleanup no longer removed its row (S-region-7), and `latest` of a store kept a stale value (S-store-7). The
runtime now tells a store by `v[$PROXY] === v` and compares rows as the proxies they are (solidjs/solid#5512). A row
read from a store is not `==` to the record that was written in, so find a row you passed in by its key (06 ST-2d).
The reference now runs on Solid 2.0.6, where `pending?` under a new question under a guess reads `true` (DV-22 retired)
(#129).
