// The markup of each page. Pages are plain view functions: their state is in the root's Model.
import { Html } from "effect/ui/html"
import { AppMessage, Model, canChange, cartCount, qtyOf, shownCart } from "./Corner"
import type { Aisle } from "./Shop"
import { usd } from "./Shop"

type H = Html.H<AppMessage>

const aisles: ReadonlyArray<Aisle> = ["fruit", "bakery", "dairy"]

const tabs = (h: H, model: Model) => {
  const shown = shownCart(model.cart, model.ops)
  const count = model.cart === null ? "cart" : `cart (${cartCount(shown)})`
  const tab = (page: Model["page"], label: string) =>
    h.button.attr("data-testid", `tab-${page}`).attr("aria-current", `${model.page === page}`)
      .on("click", AppMessage.ClickedTab({ page })).children(label)
  return h.nav(
    tab("shop", "Shop"),
    tab("cart", "Cart"),
    tab("orders", "Orders"),
    h.span.attr("data-testid", "cart-count").children(count)
  )
}

const shopPage = (h: H, model: Model) => {
  const shown = shownCart(model.cart, model.ops)
  const ready = canChange(model)
  const products = model.products
  const body = products.status === "loading"
    ? h.p.children("loading")
    : products.status === "failed"
    ? h.div(
      h.p.children(`error: ${products.error ?? ""}`),
      h.button.attr("data-testid", "retry").on("click", AppMessage.ClickedRetryProducts()).children("retry")
    )
    : h.ul.children(products.items.map((product) => {
      const qty = qtyOf(shown, product.sku)
      const inCart = qty > 0 ? ` · in cart: ${qty}` : ""
      return h.li.key(product.sku).children(
        h.span.attr("data-testid", "product").children(
          `${product.name} · ${usd(product.price)} · ${product.stock} left${inCart}`
        ),
        h.button.attr("data-testid", "add")
          .disabled(!ready || qty >= product.stock)
          .on("click", AppMessage.ClickedQuantity({
            sku: product.sku,
            name: product.name,
            price: product.price,
            qty: qty + 1
          }))
          .children("add")
      )
    }))
  return h.section(
    h.div.attr("role", "group").attr("aria-label", "Aisles").children(
      aisles.map((aisle) =>
        h.button.attr("data-testid", `aisle-${aisle}`).attr("aria-pressed", `${model.aisle === aisle}`)
          .on("click", AppMessage.ClickedAisle({ aisle })).children(aisle)
      )
    ),
    h.section.attr("data-testid", "products").children(body)
  )
}

const cartPage = (h: H, model: Model) => {
  if (model.cart === null) {
    return model.cartError === null
      ? h.section(h.p.children("loading cart"))
      : h.section(
        h.p.children(`cart error: ${model.cartError}`),
        h.button.attr("data-testid", "retry-cart").on("click", AppMessage.ClickedRetryCart()).children("retry")
      )
  }
  const cart = model.cart
  const shown = shownCart(model.cart, model.ops)
  const ready = canChange(model)
  const busy = shown.busy
  const amount = (label: string, text: string) => busy ? `${label} updating…` : `${label} ${text}`
  const applied = shown.promo.tag === "applied"
  const lines = shown.lines.length === 0
    ? h.p.attr("data-testid", "empty").children("your cart is empty")
    : h.ul.children(shown.lines.map((line) => {
      const change = (qty: number) => AppMessage.ClickedQuantity({ sku: line.sku, name: line.name, price: line.price, qty })
      return h.li.key(line.sku).children(
        h.span.attr("data-testid", "line").children(`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`),
        h.button.attr("data-testid", "minus").disabled(!ready).on("click", change(line.qty - 1)).children("−"),
        h.button.attr("data-testid", "plus").disabled(!ready).on("click", change(line.qty + 1)).children("+"),
        h.button.attr("data-testid", "remove").disabled(!ready).on("click", change(0)).children("remove")
      )
    }))
  const promoLabel = shown.promo.tag === "applied"
    ? `promo ${shown.promo.code}`
    : shown.promo.tag === "applying"
    ? `applying ${shown.promo.code}…`
    : "no promo"
  const canPlace = ready && cart.lines.length > 0 && !busy
  return h.section(
    lines,
    h.div.children(
      h.p.attr("data-testid", "subtotal").children(amount("subtotal", usd(cart.subtotal))),
      applied && h.p.attr("data-testid", "discount").children(amount("discount", `-${usd(cart.discount)}`)),
      h.p.attr("data-testid", "delivery").children(amount("delivery", usd(cart.delivery))),
      h.p.attr("data-testid", "total").children(amount("total", usd(cart.total)))
    ),
    h.div.children(
      h.p.attr("data-testid", "promo").children(promoLabel),
      applied && h.button.attr("data-testid", "remove-promo").disabled(!ready)
        .on("click", AppMessage.ClickedRemovePromo()).children("remove promo"),
      h.input.attr("data-testid", "promo-input").attr("aria-label", "Promo code").value(model.promoInput)
        .on("input", ({ value }) => AppMessage.UpdatedPromoInput({ code: value })),
      h.button.attr("data-testid", "apply").disabled(!ready || model.promoInput.trim() === "")
        .on("click", AppMessage.ClickedApplyPromo()).children("apply"),
      model.promoError !== null && h.p.attr("data-testid", "promo-error").children(`promo error: ${model.promoError}`)
    ),
    h.div.children(
      h.button.attr("data-testid", "place-order").disabled(!canPlace)
        .on("click", AppMessage.ClickedPlaceOrder()).children("place order"),
      h.p.attr("data-testid", "order-status").children(model.orderStatus ?? ""),
      model.orderError !== null && h.p.attr("data-testid", "order-error").children(`order error: ${model.orderError}`)
    )
  )
}

const ordersPage = (h: H, model: Model) => {
  const ready = canChange(model)
  const orders = model.orders
  const list = orders.status === "loading"
    ? h.p.children("loading orders")
    : orders.status === "failed"
    ? h.p.children(`orders error: ${orders.error ?? ""}`)
    : h.ul.children(orders.items.map((order) =>
      h.li.key(String(order.id)).children(
        h.button.attr("data-testid", "order").attr("aria-current", `${model.selected === order.id}`)
          .on("click", AppMessage.ClickedOrder({ id: order.id }))
          .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${order.status}`)
      )
    ))
  const selected = model.selected
  const row = orders.items.find((order) => order.id === selected)
  const detail = selected === null
    ? h.p.children("select an order")
    : h.div(
      h.p.children(`order #${selected}`),
      h.p.children(row?.status ?? ""),
      model.detail.status === "loading"
        ? h.p.children("loading order")
        : model.detail.status === "failed"
        ? h.p.children(`order error: ${model.detail.error ?? ""}`)
        : model.detail.status === "ready"
        ? h.ul.children(model.detail.lines.map((line) =>
          h.li.key(line.sku).children(h.span.attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`))
        ))
        : null,
      row?.status === "placed" && h.button.attr("data-testid", "cancel").on("click", AppMessage.ClickedCancel())
        .children("cancel"),
      model.detail.status === "ready" && h.button.attr("data-testid", "reorder").disabled(!ready)
        .on("click", AppMessage.ClickedReorder()).children("reorder"),
      model.cancelError !== null && model.cancelError.id === selected &&
        h.p.attr("data-testid", "cancel-error").children(`cancel error: ${model.cancelError.reason}`),
      model.reorderError !== null && model.reorderError.id === selected &&
        h.p.attr("data-testid", "reorder-error").children(`reorder error: ${model.reorderError.reason}`)
    )
  return h.div(
    h.section.attr("data-testid", "orders").children(list),
    h.section.attr("data-testid", "order-detail").children(detail)
  )
}

/** The whole app: the tabs and the cart badge, the change error, and the open page. */
export const renderApp = (h: H, model: Model) => {
  const page = model.page === "shop"
    ? shopPage(h, model)
    : model.page === "cart"
    ? cartPage(h, model)
    : ordersPage(h, model)
  return h.div(
    tabs(h, model),
    model.changeError !== null && h.p.attr("data-testid", "change-error").children(`change error: ${model.changeError}`),
    h.main(page)
  )
}
