---
"@reactivescript/compiler": patch
---

Fixed: the guide and spec now say what a saved list or record source holds, as compiled apps and Solid behave. Passing `selected` hands over the live store, so after `selected := [3]` a `batches[0].ids` saved from `submit(selected)` reads `[3]`; pass `[...selected]` to keep a copy (#154). The reference interpreter now agrees.
