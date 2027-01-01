# Shop task: reviewer notes (never shown to agents)

DRAFT 2026-12-28, for Ryan's review. Nothing under `tasks/shop/` has been shown to an agent. No runs until Ryan has
OK'd the brief and Solid has settled.

## Why this task

The guide and Solid were improved against board and desk9, and Opus `.rx` board apps are down to 0 defects. A third app
that the guide has never seen tells us whether that carries over. It shares no screens with either, and its hard parts
are shapes neither has:

1. **Writes that answer the whole aggregate.** Every cart call answers the whole cart. With two changes out on
   different lines, the first answer doesn't know about the second change. Writing the answer over the screen makes the
   second line flicker back, then forward again. Board and desk9 writes answer only the thing they changed.
2. **Numbers only the server can work out, from guessed inputs.** Subtotal, discount, delivery and total come from the
   server. While a change is out, no amount on screen may claim to be for the cart as shown (U2). The trap is the
   first answer landing while a second change is out: its totals are real server numbers, but for a different cart.
3. **A guard derived from that** (`place-order` enabled only when every amount is known). This is the WIP limit's
   cousin, but over an unknown, not a count.
4. **State that outlives pages.** On board and desk9 leaving a page discards everything. Here the cart lives with the
   app (Ryan's "data belongs with its lifetime"): a change started on the shop page lands while the cart page shows it,
   and the shop and orders pages still come and go.
5. **Absolute writes from repeated clicks.** `setQuantity(sku, qty)` with "the quantity as shown plus one". Three
   quick `add`s must ask 1, 2, 3; reading the server's quantity asks 1, 1, 1 (the second principle: a write must not
   read stale state).
6. **A write that can't be guessed** (`applyPromo`: only the server knows what a code is worth). It needs a pending
   sign, not a guess, and it makes the totals unknown while it is out.
7. **A guess built from another page's data** (`reorder` adds the selected order's lines to the app-wide cart).

Each requirement follows from the UX principles in `tasks/ux-principles.md`: writes show at once (U3), declines go back
with a message (U5), amounts never claim to be for a cart they aren't for (U2), the aisle switch keeps or replaces
content whole (U1/U2), a failed product list leaves the cart working (U4). The brief names outcomes only, no races.

## Choices taken by default (vetoable)

- **Totals while a change is out:** `updating…` in place of the amounts, or the old amounts with `updating` beside
  them. Both are accepted, as for the switch rule. Showing a real but outdated server amount with no sign fails.
- **`place-order` locks the cart while it is out.** Otherwise "the cart the server ordered" and "the cart on screen"
  can differ with no rule to say which is right. It is a product rule like the WIP limit, not a race named.
- **`plus` on the cart page is not disabled at stock**; the server's decline is enough. Disabling it would make
  the cart page fetch products or keep stock app-wide, which the brief would then be prescribing.
- **Out-of-order answers to one line:** the server's last answer wins at rest (Ryan 2026-11-14), as on board.
- **Answers arrive in the order the server handled the changes** (Ryan OK'd the sentence 2027-01-01). The tests and the
  fuzzer take a write when its answer lands, so the last answer is always the newest cart. The brief says so, because an
  app that ignored answers to earlier requests would otherwise be careful and still fail.
- **Queued writes are fine** (Ryan 2026-12-22): an app may send cart changes one at a time.

## Arms

Six, as decided after round 20: `.rx`, React (TanStack Query available), Exact 3, XState, Effect UI, vanilla. Every
arm's reference must be idiomatic and grade 0 before any run.

References (`reference/shop/<arm>`), graded on Solid main 8ec25a7 (rx since 6276fca, with solidjs/solid#5773 fixed) where it matters: visible 22/22, hidden 43/43
(2026-12-28, after review), fuzz 0/20 each. The .rx reference needs rx main at 874ad95 or later (#175: since #158, a whole guess on a keyed list made every row
new, and a declined cancel lost its error).

- `.rx`: the cart is a module (app lifetime): `cartAns` asked once, lines and promo derived from it, every change an
  action that guesses over it and writes the whole answer. `placing = pending? placed`; totals read `pending? cartAns`.
  The order detail is a row region per selection, so its cancel and reorder errors end with the selection. No
  hand-made loading or in-flight flags. One holdover: the promo input is a cart-module source, so the input can empty
  when an apply is accepted after the page was left.
- React: TanStack Query, mutation defaults under `["cart"]`, pending variables laid over the cart query.
- XState: a cart machine invoked by the app (`systemId: "cart"`), changes spawned per click.
- Effect UI: a headless cart provider hosted on the root issues every Command (a Command dies with its issuer). The
  query cache re-asks the cart when an answer lands under another change's patch, so totals also read `updating`
  while the entry is waiting.
- vanilla: one CartStore with subscribers.
- Exact 3: one `parallel` mutation for every cart change, `writes` in Contract state, app.ts lays the changes still out
  over the newest answer (Exact 3 has no `overlay`; see reference/board/exact3/README.md).

## Tests (sketch)

- **Visible (~20):** load, badge, aisles, add, plus/minus/remove, declines, promo accept/decline, place order, orders
  list, select, cancel, reorder.
- **Hidden (~55):** declines of every write; two lines changed, first answer lands first (no flicker on the second
  line, totals still `updating`, `place-order` still disabled); three quick `add`s ask 1, 2, 3; a change started on
  the shop page, answered while the cart page is open; a change declined after the page that started it was left;
  promo applied while a quantity change is out (either order of answers); `remove-promo` declined after a quantity
  change was accepted; `add` at stock while an add is out; reorder while a change to one of its lines is out; reorder declined after a
  later change was accepted; place order declined; cart load failure and retry with `add` disabled meanwhile; aisle
  switch while an add from the old aisle is out; orders answer landing after the page was left (doesn't show next
  visit).
- **Fuzz:** a shop session generator (adds, plus/minus, promo, reorder, page switches) over a model server that keeps
  the cart and answers each call with the whole cart. Oracles: the badge equals the lines' sum; every amount shown
  without `updating` equals the server's amount for the lines on screen; `place-order` never enabled while something
  is `updating`; at rest everything matches the server. A re-ask of `fetchCart()` after any change is answered like
  the server, as board v2's tests do.

## Does the task separate? (2026-12-28)

`mutants/shop/react-cache-optimistic.cart.ts` is the React reference with its cart changes written the way TanStack
Query's docs show optimistic updates "via the cache" (`onMutate` writes the guess into the query, snapshots the
previous cart, `onError` restores the snapshot, `onSuccess` writes the answer). It passes all 22 visible tests and fails
12 of 40 hidden ones: every overlap of two changes (an answer erases the other change's guess, a rollback restores a
snapshot that predates an accepted change), add at stock, and reorder beside a change. The React reference uses
TanStack's other documented pattern ("via the UI": pending mutations' variables laid over the query) and grades 0.
