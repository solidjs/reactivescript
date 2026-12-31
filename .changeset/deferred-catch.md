---
"@reactivescript/compiler": patch
---

Fixed: `deferred x = await … catch (e) => …` compiles. The checker accepted it, but the compiler refused it.
