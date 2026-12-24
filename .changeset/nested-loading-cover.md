---
"@reactivescript/compiler": patch
---

Fixed: `GUESS_WHILE_LOADING` and `UNGUARDED_SNAPSHOT` now catch a button that sits between two `loading` regions: a value read
only in the inner region is still loading while the button is on screen, so the outer region doesn't cover it. Same for
a nested `errored` region, for the failures it catches (R-8, AC-3a).
