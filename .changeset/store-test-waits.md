---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: testing a list kept as a store as a whole, `!rows`, `rows ? … : …`, `rows && …`, `rows || …`, `rows ?? …` or
`if rows { … }`, never read it, so it showed before the answer (as if loaded) and did not fail when the question
failed. Each such test now reads a store, waiting for its answer and failing with its question, as `rows == null`
does since S-store-11; a handler's test still reads nothing (S-store-12).
