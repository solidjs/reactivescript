import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { type ShownCart, usd } from "./domain.ts"
import { ShopStore } from "./ShopStore.ts"

const CartPageMessage = UiSchema.TaggedEnum({
  ClickedRetryCart: {},
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {}
})

const CartPageDef = Html.component({
  name: "CartPage",
  model: Schema.Null,
  message: CartPageMessage,
  reads: { shop: ShopStore }
})

const linesView = CartPageDef.fragment((h, cart: ShownCart) =>
  cart.lines.length === 0
    ? h.p.attr("data-testid", "empty").children("your cart is empty")
    : h.ul(cart.lines.map(({ sku, name, price, qty }) => {
      const button = (testId: string, label: string, text: string, message: typeof CartPageMessage.Type) =>
        h.button.attrs({ type: "button", "data-testid": testId, "aria-label": label })
          .disabled(!h.reads.shop.canChange)
          .on("click", message)
          .children(text)
      return h.li.key(sku).children(
        h.span.attr("data-testid", "line").children(`${name} × ${qty} · ${usd(price * qty)}`),
        button("minus", `one less ${name}`, "−", CartPageMessage.ClickedMinus({ sku })),
        button("plus", `one more ${name}`, "+", CartPageMessage.ClickedPlus({ sku })),
        button("remove", `remove ${name}`, "remove", CartPageMessage.ClickedRemove({ sku }))
      )
    }))
)

const totalsView = CartPageDef.fragment((h, { amounts, promo }: ShownCart) => {
  const amount = (id: "subtotal" | "discount" | "delivery" | "total") =>
    h.p.key(id).attr("data-testid", id).children(
      `${id} ${amounts === null ? "updating…" : `${id === "discount" ? "-" : ""}${usd(amounts[id])}`}`
    )
  return h.div(amount("subtotal"), promo !== null && amount("discount"), amount("delivery"), amount("total"))
})

const promoView = CartPageDef.fragment((h, cart: ShownCart) => {
  const { canChange, promoError, promoInput } = h.reads.shop
  return h.div(
    h.form.attr("aria-label", "Promo code").on("submit", CartPageMessage.SubmittedPromo()).children(
      h.input.attrs({ type: "text", "data-testid": "promo-input", "aria-label": "promo code", autocomplete: "off" })
        .value(promoInput)
        .on("input", ({ value }) => CartPageMessage.UpdatedPromoInput({ value })),
      h.button.attrs({ type: "submit", "data-testid": "apply" }).disabled(!canChange).children("apply")
    ),
    h.span.attrs({ "data-testid": "promo", role: "status" }).children(
      cart.applying !== null
        ? `applying ${cart.applying}…`
        : cart.promo !== null
        ? `promo ${cart.promo}`
        : "no promo"
    ),
    cart.promo !== null && cart.applying === null &&
      h.button.attrs({ type: "button", "data-testid": "remove-promo" })
        .disabled(!canChange)
        .on("click", CartPageMessage.ClickedRemovePromo())
        .children("remove promo"),
    promoError !== null &&
      h.p.attrs({ "data-testid": "promo-error", role: "alert" }).children(`promo error: ${promoError}`)
  )
})

const orderView = CartPageDef.fragment((h) => {
  const { canPlace, orderError, placed, placing } = h.reads.shop
  return h.div(
    h.button.attrs({ type: "button", "data-testid": "place-order" })
      .disabled(!canPlace)
      .on("click", CartPageMessage.ClickedPlaceOrder())
      .children("place order"),
    (placing || placed !== null) &&
      h.p.attrs({ "data-testid": "order-status", role: "status" }).children(
        placed === null ? "placing order…" : `order #${placed.id} placed · ${usd(placed.total)}`
      ),
    orderError !== null &&
      h.p.attrs({ "data-testid": "order-error", role: "alert" }).children(`order error: ${orderError}`)
  )
})

// The cart belongs to the whole app, and so does what was typed on this page:
// the store holds it all, and a code accepted while another page is open still
// empties the input.
export const CartPage = CartPageDef.make({
  init: () => null,
  update: ($, message) => $.send(ShopStore, message),
  view: (h) => {
    const { cart, cartError } = h.reads.shop
    return h.section.attr("aria-label", "Cart").children(
      cart !== null
        ? h.div.key("cart").children(linesView(h, cart), totalsView(h, cart), promoView(h, cart), orderView(h))
        : cartError !== null
        ? h.div.key("error").children(
          h.p.attr("role", "alert").children(`cart error: ${cartError}`),
          h.button.attrs({ type: "button", "data-testid": "retry-cart" })
            .on("click", CartPageMessage.ClickedRetryCart())
            .children("retry")
        )
        : h.p.key("loading").children("loading cart")
    )
  }
})
