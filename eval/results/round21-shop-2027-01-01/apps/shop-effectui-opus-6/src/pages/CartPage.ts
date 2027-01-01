import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { Cart, CartRequest } from "../Cart.ts"
import { usd } from "../domain.ts"

/** The cart page. Everything it shows belongs to `Cart`, so it is as it was when it opens again. */
export const CartPage = Html.component({
  name: "CartPage",
  model: Schema.Null,
  message: CartRequest,
  reads: { cart: Cart }
}).make({
  init: () => null,
  update: ($, message) => $.send(Cart, message),
  view: (h) => {
    const { cart, editable, loadError, orderError, placed, placing, promoError, promoInput } = h.reads.cart
    const button = (testid: string, label = testid) =>
      h.button.attrs({ type: "button", "data-testid": testid, "aria-label": label })
    const page = h.section.attr("aria-label", "Cart")

    if (loadError !== null) {
      return page.children(
        h.p.attr("role", "alert").children(`cart error: ${loadError}`),
        button("retry-cart", "retry").on("click", CartRequest.ClickedRetryCart()).children("retry")
      )
    }
    if (cart === null) return page.children(h.p("loading cart"))

    const { amounts, applying, lines, promo } = cart
    const amount = (name: "subtotal" | "discount" | "delivery" | "total") =>
      h.p.key(name).attr("data-testid", name).children(
        amounts === null
          ? `${name} updating…`
          : `${name} ${name === "discount" ? "-" : ""}${usd(amounts[name])}`
      )

    return page.children(
      lines.length === 0
        ? h.p.key("empty").attr("data-testid", "empty").children("your cart is empty")
        : h.ul.key("lines").children(lines.map((line) =>
          h.li.key(line.sku).children(
            h.span.attr("data-testid", "line").children(
              `${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`
            ),
            button("minus", `one less ${line.name}`).disabled(!editable)
              .on("click", CartRequest.ClickedMinus({ sku: line.sku })).children("−"),
            button("plus", `one more ${line.name}`).disabled(!editable)
              .on("click", CartRequest.ClickedPlus({ sku: line.sku })).children("+"),
            button("remove", `remove ${line.name}`).disabled(!editable)
              .on("click", CartRequest.ClickedRemove({ sku: line.sku })).children("remove")
          )
        )),
      h.form.key("promo").on("submit", CartRequest.SubmittedPromo()).children(
        h.input.attrs({ type: "text", "data-testid": "promo-input", "aria-label": "Promo code", autocomplete: "off" })
          .value(promoInput)
          .on("input", ({ value }) => CartRequest.UpdatedPromoInput({ value })),
        h.button.attrs({ type: "submit", "data-testid": "apply" }).disabled(!editable).children("apply")
      ),
      h.div.key("promo-state").children(
        h.span.attrs({ "data-testid": "promo", role: "status" }).children(
          applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"
        ),
        applying === null && promo !== null &&
          button("remove-promo", "remove promo").disabled(!editable)
            .on("click", CartRequest.ClickedRemovePromo()).children("remove promo")
      ),
      promoError !== null &&
        h.p.key("promo-error").attrs({ "data-testid": "promo-error", role: "alert" })
          .children(`promo error: ${promoError}`),
      amount("subtotal"),
      promo !== null && amount("discount"),
      amount("delivery"),
      amount("total"),
      button("place-order", "place order")
        .disabled(!editable || lines.length === 0 || amounts === null)
        .on("click", CartRequest.ClickedPlaceOrder()).children("place order"),
      h.p.key("order-status").attrs({ "data-testid": "order-status", role: "status" }).children(
        placing ? "placing order…" : placed !== null ? `order #${placed.id} placed · ${usd(placed.total)}` : ""
      ),
      orderError !== null &&
        h.p.key("order-error").attrs({ "data-testid": "order-error", role: "alert" })
          .children(`order error: ${orderError}`)
    )
  }
})
