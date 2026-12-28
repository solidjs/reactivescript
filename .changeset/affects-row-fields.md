---
"@reactivescript/runtime": patch
---

Fixed: `affects items` on a list or record source written with `:=` didn't reach its rows' fields in compiled apps, so
`for r in items { pending? r.t }` stayed false while the action was out. `affects` now pends the source's fields too
(AC-5; found by the compiler-vs-interpreter fuzzer).
