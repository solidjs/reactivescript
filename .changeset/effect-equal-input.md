---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: when an effect's input re-ran to an equal value (`effect (n > 0)` as `n` went from 1 to 2), compiled apps ran the
effect's cleanup but not its body, so a resource the body had set up was torn down while the effect still held. An
input that re-runs to an equal value now does nothing, the cleanup included (EF-2); after a failed input the next value
still fires (EF-2a), and the cleanup still runs once when the effect's region ends (#161).
