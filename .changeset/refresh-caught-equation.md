---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: `refresh a` did nothing when `a` ends in `await … catch` (`a = await fetch("A") catch (e) => e.message`):
the runtime handed Solid the catch boundary's accessor instead of the equation's question, which a production build
skips silently and a development build refuses. `refresh a` now re-asks the question, after an answer or a caught
failure, keeping the last value on screen while it waits, and `affects a` marks it (AC-4, AC-5, #133).
