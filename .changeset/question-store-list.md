---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: a `source x = await …` that is written, guessed or probed by path keeps a loaded list a list. Its store used to start as a record, so `x.map`, `x.length` and `for … in x` failed once the answer landed. The store now starts as `[]` when `x` is keyed, typed as a list, or used as one, and a refresh to a shorter list drops the rest.
