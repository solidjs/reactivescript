---
"@reactivescript/compiler": patch
---

Track held promises by local binding. When two branches use the same variable name, each branch now observes early rejections until its own await or the end of the action.
