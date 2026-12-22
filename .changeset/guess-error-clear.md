---
"@reactivescript/compiler": patch
---

Changed: the guide's action clears its error with a plain write at the start and, to hide the old one at once,
`guess saveError := ""` instead of `onFlush`; the catch writes the error once (07 decision 18, `guide/async.md` §3).
