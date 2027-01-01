import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { usd } from "./domain.ts"
import { Store, StoreRequest } from "./store.ts"

// Everything here is the store's, so that a change, a promo code or an order still waiting for
// the server carries on while another page is open.
export const CartPage = Html.component({
  name: "CartPage",
  model: Schema.Null,
  message: StoreRequest,
  reads: { store: Store }
}).make({
  init: () => null,
  update: ($, message) => $.send(Store, message),
  view: (h) => {
    const { status, cart, totals, canChange, canPlace, promoInput, promoError, placing, placed, orderError } =
      h.reads.store

    if (status._tag === "Failed") {
      return h.section.attr("aria-label", "Cart").children(
        h.p.attr("role", "alert").children(`cart error: ${status.reason}`),
        h.button.attrs({ type: "button", "data-testid": "retry-cart" })
          .on("click", StoreRequest.ClickedRetryCart())
          .children("retry")
      )
    }
    if (cart === null) return h.section.attr("aria-label", "Cart").children(h.p("loading cart"))

    const button = (testId: string, text: string, label: string, message: typeof StoreRequest.Type) =>
      h.button.attrs({ type: "button", "data-testid": testId, "aria-label": label })
        .disabled(!canChange)
        .on("click", message)
        .children(text)

    const amount = (name: "subtotal" | "discount" | "delivery" | "total", sign = "") =>
      h.p.key(name).attr("data-testid", name).children(
        `${name} ${totals === null ? "updating…" : `${sign}${usd(totals[name])}`}`
      )

    return h.section.attr("aria-label", "Cart").children(
      cart.lines.length === 0
        ? h.p.attr("data-testid", "empty").children("your cart is empty")
        : h.ul(cart.lines.map(({ sku, name, price, qty }) =>
          h.li.key(sku).children(
            h.span.attr("data-testid", "line").children(`${name} × ${qty} · ${usd(price * qty)}`),
            " ",
            button("minus", "−", `one less ${name}`, StoreRequest.ClickedMinus({ sku })),
            button("plus", "+", `one more ${name}`, StoreRequest.ClickedPlus({ sku })),
            button("remove", "remove", `remove ${name}`, StoreRequest.ClickedRemove({ sku }))
          )
        )),
      h.div.attrs({ role: "group", "aria-label": "Totals" }).children(
        amount("subtotal"),
        cart.promo !== null && amount("discount", "-"),
        amount("delivery"),
        amount("total")
      ),
      h.div(
        h.span.attrs({ "data-testid": "promo", role: "status" }).children(
          cart.applying !== null
            ? `applying ${cart.applying}…`
            : cart.promo !== null
            ? `promo ${cart.promo}`
            : "no promo"
        ),
        " ",
        cart.applying === null && cart.promo !== null &&
          button("remove-promo", "remove", "remove promo", StoreRequest.ClickedRemovePromo())
      ),
      h.form.on("submit", StoreRequest.SubmittedPromoCode()).children(
        h.input.attrs({ "data-testid": "promo-input", "aria-label": "promo code", autocomplete: "off" })
          .value(promoInput)
          .on("input", ({ value }) => StoreRequest.UpdatedPromoInput({ value })),
        h.button.attrs({ type: "submit", "data-testid": "apply" }).disabled(!canChange).children("apply")
      ),
      promoError !== null &&
        h.p.attrs({ "data-testid": "promo-error", role: "alert" }).children(`promo error: ${promoError}`),
      h.button.attrs({ type: "button", "data-testid": "place-order" })
        .disabled(!canPlace)
        .on("click", StoreRequest.ClickedPlaceOrder())
        .children("place order"),
      (placing || placed !== null) &&
        h.p.attrs({ "data-testid": "order-status", role: "status" }).children(
          placed === null ? "placing order…" : `order #${placed.id} placed · ${usd(placed.total)}`
        ),
      orderError !== null &&
        h.p.attrs({ "data-testid": "order-error", role: "alert" }).children(`order error: ${orderError}`)
    )
  }
})
