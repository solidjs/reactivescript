---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: plain writes like `rows := [...rows, newRow]` reuse the source's committed rows even when an action guesses a field. Previously, later writes to those rows could silently fail.
