import { Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartMessage, CartProvider, qtyFields } from "./cart.ts"
import { cartOf } from "./CartBits.ts"
import { GetCart, usd } from "./server.ts"

class RetryCart extends Command.Service<RetryCart>()("shop/RetryCart", {
  invalidates: () => [GetCart]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

const CartPageMessage = UiSchema.TaggedEnum({
  ClickedRetry: {},
  ClickedQty: qtyFields,
  TypedPromo: { value: Schema.String },
  ClickedApply: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {}
})

const CartPageNoDeps = Html.component({
  name: "CartPage",
  model: Schema.Null,
  message: CartPageMessage,
  reads: { cart: CartProvider },
  queries: { cart: { query: GetCart, args: () => ({}) } }
}).make({
  init: () => null,
  update: {
    ClickedRetry: ($) => $.run(RetryCart.make()),
    ClickedQty: ($, { sku, name, price, qty }) => $.send(CartProvider, CartMessage.ClickedQty({ sku, name, price, qty })),
    TypedPromo: ($, { value }) => $.send(CartProvider, CartMessage.TypedPromo({ value })),
    ClickedApply: ($) => $.send(CartProvider, CartMessage.ClickedApply()),
    ClickedRemovePromo: ($) => $.send(CartProvider, CartMessage.ClickedRemovePromo()),
    ClickedPlaceOrder: ($) => $.send(CartProvider, CartMessage.ClickedPlaceOrder())
  },
  view: (h) => {
    const r = h.queries.cart
    const cart = cartOf(r)
    const s = h.reads.cart
    if (cart === undefined) {
      return h.section(
        AsyncResult.isFailure(r) && !r.waiting
          ? h.p(`cart error: ${Option.getOrElse(AsyncResult.error(r), () => "failed")} `,
            h.button.attr("data-testid", "retry-cart").on("click", CartPageMessage.ClickedRetry()).children("retry"))
          : h.p("loading cart")
      )
    }
    const canChange = !s.placing
    // An answer that lands under another change's guess isn't stored: the cart is asked again once the guesses are
    // gone (the query cache's rule), and until it answers the amounts on screen are an older cart's.
    const updating = s.updating || r.waiting
    // the server's amounts are for the cart it answered: while a change is out, the cart on screen isn't that one
    const amount = (id: string, label: string, cents: number, sign = "") =>
      h.p.attr("data-testid", id).children(`${label} ${updating ? "updating…" : `${sign}${usd(cents)}`}`)
    const qty = (l: (typeof cart.lines)[number], n: number) =>
      CartPageMessage.ClickedQty({ sku: l.sku, name: l.name, price: l.price, qty: n })
    return h.section(
      cart.lines.length === 0 && h.p.attr("data-testid", "empty").children("your cart is empty"),
      h.ul(cart.lines.map((l) =>
        h.li.key(l.sku).children(
          h.span.attr("data-testid", "line").children(`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`),
          " ",
          h.button.attr("data-testid", "minus").disabled(!canChange).on("click", qty(l, l.qty - 1)).children("−"),
          " ",
          h.button.attr("data-testid", "plus").disabled(!canChange).on("click", qty(l, l.qty + 1)).children("+"),
          " ",
          h.button.attr("data-testid", "remove").disabled(!canChange).on("click", qty(l, 0)).children("remove")
        )
      )),
      amount("subtotal", "subtotal", cart.subtotal),
      cart.promo !== null && amount("discount", "discount", cart.discount, "-"),
      amount("delivery", "delivery", cart.delivery),
      amount("total", "total", cart.total),
      h.div(
        h.p.attr("data-testid", "promo").children(
          s.applying !== null ? `applying ${s.applying}…` : cart.promo !== null ? `promo ${cart.promo}` : "no promo"
        ),
        s.applying === null && cart.promo !== null &&
          h.button.attr("data-testid", "remove-promo").disabled(!canChange).on("click", CartPageMessage.ClickedRemovePromo()).children("remove promo"),
        h.input.attr("data-testid", "promo-input").attr("placeholder", "promo code").value(s.promoInput)
          .on("input", ({ value }) => CartPageMessage.TypedPromo({ value })),
        " ",
        h.button.attr("data-testid", "apply").disabled(!canChange).on("click", CartPageMessage.ClickedApply()).children("apply"),
        s.promoError !== "" && h.p.attr("data-testid", "promo-error").children(`promo error: ${s.promoError}`)
      ),
      h.button.attr("data-testid", "place-order").disabled(cart.lines.length === 0 || updating || s.placing)
        .on("click", CartPageMessage.ClickedPlaceOrder()).children("place order"),
      h.p.attr("data-testid", "order-status").children(
        s.placing ? "placing order…" : s.placed !== null ? `order #${s.placed.id} placed · ${usd(s.placed.total)}` : ""
      ),
      s.orderError !== "" && h.p.attr("data-testid", "order-error").children(`order error: ${s.orderError}`)
    )
  }
})

export const CartPage = CartPageNoDeps.pipe(Component.provide(Layer.mergeAll(RetryCart.layer)))
