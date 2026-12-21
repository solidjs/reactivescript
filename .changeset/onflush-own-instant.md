---
"@reactivescript/compiler": patch
---

Fixed: two `onFlush` callbacks registered in one step ran as one instant in the reference interpreter, while Solid,
and so the compiled app, flushes each on its own. EF-8 now follows Solid: callbacks keep their call order, and each is
its own run and instant, so `onFlush(() => { x := 2 }); onFlush(() => { y := 1 })` shows `y` at once even when `x`
joins an action's hold. Put writes that must land together in one callback (S-flush-2, #121).
