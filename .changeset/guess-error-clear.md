---
"@reactivescript/compiler": patch
---

Changed: the guide clears an action's old error with a guess instead of `onFlush`: `guess saveError := ""` first,
`saveError := ""` after the `await`, `saveError := e.message` in the catch (07 decision 18, `guide/async.md` §3).
