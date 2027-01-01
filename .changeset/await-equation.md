---
"@reactivescript/compiler": minor
"@reactivescript/runtime": minor
---

Changed: an action or handler can use `await published` to follow a named equation until it has an answer. Reactive reads already propagate pending, so the compiler reports `REDUNDANT_AWAIT` for the extra await there.
