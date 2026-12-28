# Effect UI shop reference

`effect/ui` in effect 4.2.1. The cart is the `GetCart` query entry; every change is a `Command.Service` that lays its
guess over it (`optimistic`) and stores its answer, the whole cart (`writes`).

- A Command ends with the instance that issued it, so every cart change is issued by `CartProvider`, a headless
  provider hosted on the root (`Component.provide`). Pages read it (`reads`) and send it clicks (`$.send`). It keeps
  what the entry can't: the changes still out and their errors. The reorder's error carries a token for the page
  opening and selection that asked, so it never shows beside another order.
- Cancels are issued by the orders page, not the detail, so selecting another order doesn't stop one.
- The query cache doesn't store an answer that lands under another run's live patch: the entry is asked again once
  the patches are gone, and an earlier-issued answer that lands after a later one isn't stored either. So the totals
  read `updating` while the cart entry is `waiting` too, not only while a change is out (fuzz seeds 5-17 without it).
- `ApplyPromo` patches the code alone (only the server knows its worth); after it is accepted the patch is held
  until the entry settles, so an accepted promo shows while another change's answer is out.

Grades (2026-12-28, Solid not involved): visible 22/22, hidden 40/40, fuzz 0/20 (steps 40 and default), check ok.
