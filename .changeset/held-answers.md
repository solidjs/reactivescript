---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: an action that asked two questions together and awaited them one after the other (`let a = ask("A"); let b =
ask("B"); let x = await a catch …; let y = await b catch …`) raised a global `unhandledrejection` when B failed while
the body waited on A, though `await b catch …` caught it. An action now owns the answers it holds (AC-1i): a binding
used only by `await` is observed as it is bound, so its rejection reaches only the `await` that consumes it, and one
the body never consumes (it returned or threw first) is reported with `reportError` instead of disappearing (#126).
