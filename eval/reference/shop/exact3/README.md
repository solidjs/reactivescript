# shop in Exact 3

The shop reference for the `exact3` arm (harness/exact3.mjs): Exact main 2feae0a7, as the board reference. Same shape
as reference/board/exact3 (Exact 3 has no `overlay` hook):

- Every cart change (quantity, promo, remove promo, reorder) is one `parallel` mutation, `changed`, so its replies
  refresh one outcomes read, `cartDone` (Exact holds a resource's refresh while another pending mutation also
  refreshes it).
- `writes` (Contract state) keeps every write by send number; app.ts keeps each outcome, the whole cart answered.
  `shownCart` (pure) takes the newest answer, from the cart read or a change, and lays the changes still out over it.
- Placing the order refreshes the cart; the order is "placing" until that answer is in.
- The promo input empties when the code it holds is accepted (`promoField`), unless it was typed in since.

Grade (2026-12-28): visible 22/22, hidden 40/40, fuzz 0/20 (steps 40 and default), check pass. Build: `cargo install
--locked --path cli --root .inst` in the Exact checkout, plus the TypeScript tools (docs/site/pages/start.md).
