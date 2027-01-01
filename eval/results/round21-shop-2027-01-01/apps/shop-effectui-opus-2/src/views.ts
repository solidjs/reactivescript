// The three pages, as functions of the app's Model.
import type { Html } from "effect/ui/html"
import { AISLES, type Line, quantityOf, type ShownCart, type ShownPromo, usd } from "./domain.ts"
import {
  type AppMessage as Message,
  AppMessage,
  type AppModel,
  canChangeCart,
  canPlaceOrder,
  isUpdating,
  selectedStatus,
  shownCart,
  statusOf
} from "./model.ts"

type H = Html.H<Message>

const button = (h: H, testId: string, message: Message, label: string = testId) =>
  h.button.attrs({ type: "button", "data-testid": testId }).on("click", message).children(label)

const errorLine = (h: H, testId: string, text: string) =>
  h.p.attrs({ "data-testid": testId, role: "alert" }).children(text)

// The shop page

const productList = (h: H, model: AppModel) => {
  const products = model.shop.products
  switch (products._tag) {
    case "Loading":
      return h.p("loading")
    case "Failed":
      return h.div(
        h.p.attr("role", "alert").children(`error: ${products.message}`),
        button(h, "retry", AppMessage.ClickedRetryProducts())
      )
    case "Ready": {
      const lines = shownCart(model)?.lines ?? []
      return h.ul(products.products.map((product) => {
        const qty = quantityOf(lines, product.sku)
        const row = `${product.name} · ${usd(product.price)} · ${product.stock} left`
        return h.li.key(product.sku).children(
          h.span.attr("data-testid", "product").children(qty > 0 ? `${row} · in cart: ${qty}` : row),
          button(h, "add", AppMessage.ClickedAdd({ product }))
            .attr("aria-label", `add ${product.name}`)
            .disabled(!canChangeCart(model) || qty >= product.stock)
        )
      }))
    }
  }
}

export const shopPage = (h: H, model: AppModel) =>
  h.section.key("shop").attr("aria-label", "Shop").children(
    h.div.attrs({ role: "group", "aria-label": "Aisles" }).children(
      AISLES.map((aisle) =>
        button(h, `aisle-${aisle}`, AppMessage.ClickedAisle({ aisle }), aisle)
          .key(aisle)
          .attr("aria-pressed", aisle === model.shop.aisle ? "true" : "false")
      )
    ),
    h.div.attr("data-testid", "products").children(productList(h, model))
  )

// The cart page

const cartLine = (h: H, line: Line, enabled: boolean) =>
  h.li.key(line.sku).children(
    h.span.attr("data-testid", "line").children(`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`),
    button(h, "minus", AppMessage.ClickedMinus({ sku: line.sku }), "−")
      .attr("aria-label", `one less ${line.name}`).disabled(!enabled),
    button(h, "plus", AppMessage.ClickedPlus({ sku: line.sku }), "+")
      .attr("aria-label", `one more ${line.name}`).disabled(!enabled),
    button(h, "remove", AppMessage.ClickedRemove({ sku: line.sku }))
      .attr("aria-label", `remove ${line.name}`).disabled(!enabled)
  )

const promoText = (promo: ShownPromo): string => {
  switch (promo._tag) {
    case "None":
      return "no promo"
    case "Applying":
      return `applying ${promo.code}…`
    case "Applied":
      return `promo ${promo.code}`
  }
}

const loadedCart = (h: H, model: AppModel, cart: ShownCart, amounts: {
  readonly subtotal: number
  readonly discount: number
  readonly delivery: number
  readonly total: number
}) => {
  const enabled = canChangeCart(model)
  const updating = isUpdating(model)
  const { checkout } = model
  const amount = (name: "subtotal" | "discount" | "delivery" | "total", sign = "") =>
    h.p.key(name).attr("data-testid", name).children(
      `${name} ${updating ? "updating…" : `${sign}${usd(amounts[name])}`}`
    )
  return h.div(
    cart.lines.length === 0
      ? h.p.key("empty").attr("data-testid", "empty").children("your cart is empty")
      : h.ul.key("lines").children(cart.lines.map((line) => cartLine(h, line, enabled))),
    h.div.key("totals").children(
      amount("subtotal"),
      cart.discounted && amount("discount", "-"),
      amount("delivery"),
      amount("total")
    ),
    h.div.key("promo").children(
      h.span.attrs({ "data-testid": "promo", role: "status" }).children(promoText(cart.promo)),
      cart.promo._tag === "Applied" &&
        button(h, "remove-promo", AppMessage.ClickedRemovePromo(), "remove promo").disabled(!enabled)
    ),
    h.form.key("promo-form").on("submit", AppMessage.SubmittedPromo()).children(
      h.input
        .attrs({ type: "text", "data-testid": "promo-input", "aria-label": "Promo code", autocomplete: "off" })
        .value(model.promoInput)
        .on("input", ({ value }) => AppMessage.UpdatedPromoInput({ value })),
      h.button.attrs({ type: "submit", "data-testid": "apply" }).disabled(!enabled).children("apply")
    ),
    model.promoError !== null && errorLine(h, "promo-error", `promo error: ${model.promoError.message}`),
    button(h, "place-order", AppMessage.ClickedPlaceOrder(), "place order").disabled(!canPlaceOrder(model)),
    (checkout._tag === "Placing" || checkout._tag === "Placed") &&
      h.p.attrs({ "data-testid": "order-status", role: "status" }).children(
        checkout._tag === "Placing"
          ? "placing order…"
          : `order #${checkout.id} placed · ${usd(checkout.total)}`
      ),
    checkout._tag === "Declined" && errorLine(h, "order-error", `order error: ${checkout.message}`)
  )
}

const cartContent = (h: H, model: AppModel) => {
  const shown = shownCart(model)
  if (model.cart._tag === "Ready" && shown !== null) return loadedCart(h, model, shown, model.cart.confirmed)
  return model.cart._tag === "Failed"
    ? h.div(
      h.p.attr("role", "alert").children(`cart error: ${model.cart.message}`),
      button(h, "retry-cart", AppMessage.ClickedRetryCart(), "retry")
    )
    : h.p("loading cart")
}

export const cartPage = (h: H, model: AppModel) =>
  h.section.key("cart").attr("aria-label", "Cart").children(cartContent(h, model))

// The orders page

const orderList = (h: H, model: AppModel) => {
  const { list, selected } = model.orders
  switch (list._tag) {
    case "Loading":
      return h.p("loading orders")
    case "Failed":
      return h.p.attr("role", "alert").children(`orders error: ${list.message}`)
    case "Ready":
      return h.ul(list.orders.map((order) =>
        h.li.key(`${order.id}`).children(
          button(
            h,
            "order",
            AppMessage.ClickedOrder({ id: order.id }),
            `#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(model, order)}`
          ).attr("aria-pressed", order.id === selected?.id ? "true" : "false")
        )
      ))
  }
}

const orderDetail = (h: H, model: AppModel) => {
  const { selected, cancelError, reorderError } = model.orders
  if (selected === null) return h.p("select an order")
  const { id, detail } = selected
  const status = selectedStatus(model)
  return h.div.key(`${id}`).children(
    h.p(status === null ? `order #${id}` : `order #${id} · ${status}`),
    detail._tag === "Loading" && h.p("loading order"),
    detail._tag === "Failed" && h.p.attr("role", "alert").children(`order error: ${detail.message}`),
    detail._tag === "Ready" &&
      h.ul(detail.lines.map((line) =>
        h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
      )),
    status === "placed" && button(h, "cancel", AppMessage.ClickedCancel()),
    detail._tag === "Ready" &&
      button(h, "reorder", AppMessage.ClickedReorder()).disabled(!canChangeCart(model)),
    cancelError !== null && errorLine(h, "cancel-error", `cancel error: ${cancelError.message}`),
    reorderError !== null && errorLine(h, "reorder-error", `reorder error: ${reorderError.message}`)
  )
}

export const ordersPage = (h: H, model: AppModel) =>
  h.section.key("orders").attr("aria-label", "Orders").children(
    h.div.attr("data-testid", "orders").children(orderList(h, model)),
    h.div.attr("data-testid", "order-detail").children(orderDetail(h, model))
  )
