// The cart page. It holds no state of its own: the cart provider keeps the
// cart, the promo code and the order, so they survive leaving the page.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartProvider } from "./cart"
import { usd } from "./money"

const CartPageMessage = UiSchema.TaggedEnum({
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  RetriedCart: {},
  UpdatedPromoInput: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {}
})

export const CartPage = Html.component({
  name: "CartPage",
  model: Schema.Null,
  message: CartPageMessage,
  reads: { cart: CartProvider }
}).make({
  init: () => null,
  update: ($, message) => $.send(CartProvider, message),
  view: (h) => {
    const cart = h.reads.cart
    const totals = cart.amounts
    if (totals === null) {
      return cart.loadError === null
        ? h.p("loading cart")
        : h.div(
          h.p(`cart error: ${cart.loadError}`),
          h.button.attr("data-testid", "retry-cart").on("click", CartPageMessage.RetriedCart()).children("retry")
        )
    }
    const shown = (amount: number) => (cart.updating ? "updating…" : usd(amount))
    return h.div(
      cart.lines.length === 0
        ? h.p.attr("data-testid", "empty").children("your cart is empty")
        : h.ul(
          cart.lines.map((line) =>
            h.li.key(line.sku).children(
              h.span.attr("data-testid", "line").children(`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`),
              h.button
                .attr("data-testid", "minus")
                .disabled(cart.blocked)
                .on("click", CartPageMessage.ClickedMinus({ sku: line.sku }))
                .children("−"),
              h.button
                .attr("data-testid", "plus")
                .disabled(cart.blocked)
                .on("click", CartPageMessage.ClickedPlus({ sku: line.sku }))
                .children("+"),
              h.button
                .attr("data-testid", "remove")
                .disabled(cart.blocked)
                .on("click", CartPageMessage.ClickedRemove({ sku: line.sku }))
                .children("remove")
            )
          )
        ),
      cart.changeError !== null &&
        h.p.attr("data-testid", "change-error").attr("role", "alert").children(
          `change error: ${cart.changeError.reason}`
        ),
      h.p.attr("data-testid", "subtotal").children(`subtotal ${shown(totals.subtotal)}`),
      cart.promo !== null &&
        h.p.attr("data-testid", "discount").children(`discount ${cart.updating ? "updating…" : `-${usd(totals.discount)}`}`),
      h.p.attr("data-testid", "delivery").children(`delivery ${shown(totals.delivery)}`),
      h.p.attr("data-testid", "total").children(`total ${shown(totals.total)}`),
      h.p.attr("data-testid", "promo").children(
        cart.applying ? `applying ${cart.promo}…` : cart.promo !== null ? `promo ${cart.promo}` : "no promo"
      ),
      cart.promo !== null && !cart.applying &&
        h.button
          .attr("data-testid", "remove-promo")
          .disabled(cart.blocked)
          .on("click", CartPageMessage.ClickedRemovePromo())
          .children("remove promo"),
      h.div(
        h.input
          .attr("data-testid", "promo-input")
          .attr("aria-label", "Promo code")
          .value(cart.promoInput)
          .on("input", ({ value }) => CartPageMessage.UpdatedPromoInput({ code: value })),
        h.button
          .attr("data-testid", "apply")
          .disabled(cart.blocked)
          .on("click", CartPageMessage.ClickedApplyPromo())
          .children("apply")
      ),
      cart.promoError !== null &&
        h.p.attr("data-testid", "promo-error").attr("role", "alert").children(`promo error: ${cart.promoError}`),
      h.button
        .attr("data-testid", "place-order")
        .disabled(cart.blocked || cart.updating || cart.lines.length === 0)
        .on("click", CartPageMessage.ClickedPlaceOrder())
        .children("place order"),
      (cart.placing || cart.placed !== null) &&
        h.p.attr("data-testid", "order-status").children(
          cart.placing
            ? "placing order…"
            : `order #${cart.placed?.id} placed · ${usd(cart.placed?.total ?? 0)}`
        ),
      cart.orderError !== null &&
        h.p.attr("data-testid", "order-error").attr("role", "alert").children(`order error: ${cart.orderError}`)
    )
  }
})
