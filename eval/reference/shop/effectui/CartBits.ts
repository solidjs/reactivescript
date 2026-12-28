// On every page: the badge and the cart's change error.
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { CartProvider } from "./cart.ts"
import { type Cart, GetCart } from "./server.ts"

/** the cart as shown (the server's, with the changes still out laid over it), once it has loaded */
export const cartOf = (r: AsyncResult.AsyncResult<Cart, string>): Cart | undefined => Option.getOrUndefined(AsyncResult.value(r))

export const CartCount = Html.component({
  name: "CartCount",
  model: Schema.Null,
  message: Schema.Never,
  queries: { cart: { query: GetCart, args: () => ({}) } }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const cart = cartOf(h.queries.cart)
    return h.span.attr("data-testid", "cart-count").children(
      cart === undefined ? "cart" : `cart (${cart.lines.reduce((n, l) => n + l.qty, 0)})`
    )
  }
})

export const ChangeError = Html.component({
  name: "ChangeError",
  model: Schema.Null,
  message: Schema.Never,
  reads: { cart: CartProvider }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.div(h.reads.cart.changeError !== "" && h.p.attr("data-testid", "change-error").children(`change error: ${h.reads.cart.changeError}`))
})
