---
"@reactivescript/runtime": patch
---

Fixed: on Solid 2.0.5 and later the browser runtime no longer recognised a store, because Solid stopped answering
`store[$TARGET]`. A row did not equal the object it was made from (`filter(rows, r => r != row)` removed nothing),
`latest rows` handed back the live store instead of a snapshot, and an effect on a store received the store itself.
