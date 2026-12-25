---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: a page hung on a whole write (`rows := rs => [...rs, row]`, or `rows := [...]`) to a source with a question that
is also guessed and written or guessed by path, while something read `pending? rows` (#158 regression, on Solid 2.0.6).
Such a source is a store holding its answer one level down; a whole write now lands inside that answer, by key when the
source is keyed and slot by slot otherwise, as a `:=` store's write does, instead of replacing it (ST-5a). A whole write
to a source with a question that is written by path but never guessed no longer fails with "a root write to a derived
store is not lowered yet".
