---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: a write by path could land on the wrong row. In `issues.list[indexOf(issues.list, i => i.id == id)].who := owner`
after an `await`, the index was found on the list as the run read it, while the write landed on the list as another
action held it, so a move held meanwhile sent the owner to another issue. A key that reads the source it writes is now
found at the write, on the setter's draft, as Solid does when the lookup is inside `setStore` (W-7). An index found
earlier and kept in a local, or found by a `fn` that reads the list, then used for a write after an `await`, is now
`STALE_INDEX` (AC-1k). Reported by Dev
Agrawal (Clots).
