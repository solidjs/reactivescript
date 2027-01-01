// The corner shop: one root component that owns the app's state. The cart, the
// changes waiting for the server and the orders' cancels and reorders live here,
// so they survive a page change. The shop and orders pages start again each time
// they open, so their state is reset when their tab is chosen.
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  ApplyPromo,
  CancelOrder,
  CommandLayers,
  LoadCart,
  LoadOrder,
  LoadOrders,
  LoadProducts,
  PlaceOrder,
  Reorder,
  RemovePromo,
  SetQuantity
} from "./commands.js"
import { Model, Msg, EMPTY_CART, canChange, shown, usd } from "./model.js"
import type { Order } from "./model.js"

const initial: Model = {
  tab: "shop",
  seq: 1,
  cartState: "loading",
  cartError: null,
  cart: null,
  ops: [],
  changeError: null,
  promoDraft: "",
  promoError: null,
  placing: false,
  orderStatus: null,
  orderError: null,
  aisle: "fruit",
  productsState: "loading",
  productsRequest: 1,
  products: [],
  productsError: null,
  ordersState: "loading",
  ordersRequest: 0,
  orders: [],
  ordersError: null,
  selected: null,
  detailState: "idle",
  detailLines: [],
  detailError: null,
  cancels: [],
  cancelError: null,
  reorderError: null
}

/** An order's status as the page shows it: a cancel in the air already reads cancelled. */
const statusOf = (m: Model, order: Order): "placed" | "cancelled" =>
  order.status === "cancelled" || m.cancels.some((c) => c.orderId === order.id) ? "cancelled" : "placed"

export const App = Html.component({
  name: "CornerShop",
  model: Model,
  message: Msg
}).make({
  init: ($) => $.set(initial).run(LoadCart.make(), LoadProducts.make({ request: 1, aisle: "fruit" })),

  update: {
    ClickedTab: ($, { tab }) => {
      const m = $.model
      if (tab === m.tab) return $.set(m)
      if (tab === "shop") {
        const s = m.seq + 1
        return $.set({
          ...m,
          tab,
          seq: s,
          aisle: "fruit",
          productsState: "loading",
          productsRequest: s,
          products: [],
          productsError: null
        }).run(LoadProducts.make({ request: s, aisle: "fruit" }))
      }
      if (tab === "orders") {
        const s = m.seq + 1
        return $.set({
          ...m,
          tab,
          seq: s,
          ordersState: "loading",
          ordersRequest: s,
          orders: [],
          ordersError: null,
          selected: null,
          detailState: "idle",
          detailLines: [],
          detailError: null,
          cancelError: null,
          reorderError: null
        }).run(LoadOrders.make({ request: s }))
      }
      return $.set({ ...m, tab })
    },

    ClickedAisle: ($, { aisle }) => {
      const m = $.model
      const s = m.seq + 1
      return $.set({
        ...m,
        aisle,
        seq: s,
        productsState: "loading",
        productsRequest: s,
        products: [],
        productsError: null
      }).run(LoadProducts.make({ request: s, aisle }))
    },

    ClickedRetryProducts: ($) => {
      const m = $.model
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        productsState: "loading",
        productsRequest: s,
        products: [],
        productsError: null
      }).run(LoadProducts.make({ request: s, aisle: m.aisle }))
    },

    LoadedProducts: ($, { request, products }) => {
      const m = $.model
      if (request !== m.productsRequest) return $.set(m)
      return $.set({ ...m, productsState: "ready", products: [...products], productsError: null })
    },

    FailedLoadProducts: ($, { request, reason }) => {
      const m = $.model
      if (request !== m.productsRequest) return $.set(m)
      return $.set({ ...m, productsState: "failed", productsError: reason })
    },

    ClickedQuantity: ($, { sku, name, price, qty }) => {
      const m = $.model
      if (!canChange(m)) return $.set(m)
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        ops: [...m.ops, { _tag: "Quantity" as const, id: s, sku, name, price, qty }]
      }).run(SetQuantity.make({ op: s, sku, qty }))
    },

    UpdatedPromoDraft: ($, { code }) => $.set({ ...$.model, promoDraft: code }),

    ClickedApplyPromo: ($) => {
      const m = $.model
      const code = m.promoDraft.trim()
      if (!canChange(m) || code === "") return $.set(m)
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        ops: [...m.ops, { _tag: "Promo" as const, id: s, code }]
      }).run(ApplyPromo.make({ op: s, code }))
    },

    ClickedRemovePromo: ($) => {
      const m = $.model
      if (!canChange(m)) return $.set(m)
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        ops: [...m.ops, { _tag: "Promo" as const, id: s, code: null }]
      }).run(RemovePromo.make({ op: s }))
    },

    ClickedPlaceOrder: ($) => {
      const m = $.model
      const sh = shown(m)
      if (!canChange(m) || sh.lines.length === 0 || sh.pending) return $.set(m)
      const s = m.seq + 1
      return $.set({ ...m, seq: s, placing: true, orderStatus: "placing order…" })
        .run(PlaceOrder.make({ op: s }))
    },

    ClickedRetryCart: ($) => {
      const m = $.model
      if (m.cartState !== "failed") return $.set(m)
      return $.set({ ...m, cartState: "loading", cartError: null }).run(LoadCart.make())
    },

    LoadedCart: ($, { cart }) => $.set({ ...$.model, cartState: "ready", cart, cartError: null }),

    FailedLoadCart: ($, { reason }) =>
      $.set({ ...$.model, cartState: "failed", cartError: reason, cart: null }),

    AnsweredChange: ($, { op, cart }) => {
      const m = $.model
      const found = m.ops.find((o) => o.id === op)
      if (found === undefined) return $.set(m)
      const next = { ...m, cart, ops: m.ops.filter((o) => o.id !== op) }
      switch (found._tag) {
        case "Quantity":
          // A change made after a decline, once accepted, clears that decline's error.
          return $.set(
            m.changeError && op > m.changeError.seq ? { ...next, changeError: null } : next
          )
        case "Promo":
          return $.set({
            ...next,
            promoDraft: found.code !== null && m.promoDraft.trim() === found.code ? "" : m.promoDraft,
            promoError: m.promoError && op > m.promoError.seq ? null : m.promoError
          })
        case "Reorder":
          return $.set({
            ...next,
            reorderError: m.reorderError && op > m.reorderError.seq ? null : m.reorderError
          })
      }
    },

    DeclinedChange: ($, { op, reason }) => {
      const m = $.model
      const found = m.ops.find((o) => o.id === op)
      if (found === undefined) return $.set(m)
      const s = m.seq + 1
      const base = { ...m, seq: s, ops: m.ops.filter((o) => o.id !== op) }
      switch (found._tag) {
        case "Quantity":
          return $.set({ ...base, changeError: { message: reason, seq: s } })
        case "Promo":
          return $.set({ ...base, promoError: { message: reason, seq: s } })
        case "Reorder":
          return $.set({
            ...base,
            reorderError: { orderId: found.orderId, message: reason, seq: s }
          })
      }
    },

    PlacedOrder: ($, { op, id, total }) => {
      const m = $.model
      return $.set({
        ...m,
        cart: EMPTY_CART,
        placing: false,
        orderStatus: `order #${id} placed · ${usd(total)}`,
        orderError: m.orderError && op > m.orderError.seq ? null : m.orderError
      })
    },

    DeclinedPlace: ($, { reason }) => {
      const m = $.model
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        placing: false,
        orderStatus: null,
        orderError: { message: reason, seq: s }
      })
    },

    LoadedOrders: ($, { request, orders }) => {
      const m = $.model
      if (request !== m.ordersRequest) return $.set(m)
      return $.set({ ...m, ordersState: "ready", orders: [...orders], ordersError: null })
    },

    FailedLoadOrders: ($, { request, reason }) => {
      const m = $.model
      if (request !== m.ordersRequest) return $.set(m)
      return $.set({ ...m, ordersState: "failed", ordersError: reason })
    },

    ClickedSelectOrder: ($, { id }) =>
      $.set({
        ...$.model,
        selected: id,
        detailState: "loading",
        detailLines: [],
        detailError: null,
        cancelError: null,
        reorderError: null
      }).run(LoadOrder.make({ id })),

    LoadedOrder: ($, { id, lines }) => {
      const m = $.model
      if (m.selected !== id) return $.set(m)
      return $.set({ ...m, detailState: "ready", detailLines: [...lines], detailError: null })
    },

    FailedLoadOrder: ($, { id, reason }) => {
      const m = $.model
      if (m.selected !== id) return $.set(m)
      return $.set({ ...m, detailState: "failed", detailError: reason })
    },

    ClickedCancel: ($) => {
      const m = $.model
      const id = m.selected
      const order = m.orders.find((o) => o.id === id)
      if (id === null || order === undefined || statusOf(m, order) !== "placed") return $.set(m)
      const s = m.seq + 1
      return $.set({ ...m, seq: s, cancels: [...m.cancels, { id: s, orderId: id }] })
        .run(CancelOrder.make({ op: s, id }))
    },

    AnsweredCancel: ($, { op, id }) => {
      const m = $.model
      return $.set({
        ...m,
        cancels: m.cancels.filter((c) => c.id !== op),
        orders: m.ordersState === "ready"
          ? m.orders.map((o) => o.id === id ? { ...o, status: "cancelled" as const } : o)
          : m.orders,
        cancelError: m.cancelError && op > m.cancelError.seq ? null : m.cancelError
      })
    },

    DeclinedCancel: ($, { op, id, reason }) => {
      const m = $.model
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        cancels: m.cancels.filter((c) => c.id !== op),
        cancelError: { orderId: id, message: reason, seq: s }
      })
    },

    ClickedReorder: ($) => {
      const m = $.model
      const id = m.selected
      if (!canChange(m) || id === null || m.detailState !== "ready" || m.detailLines.length === 0) {
        return $.set(m)
      }
      const s = m.seq + 1
      return $.set({
        ...m,
        seq: s,
        ops: [...m.ops, { _tag: "Reorder" as const, id: s, orderId: id, lines: m.detailLines }]
      }).run(Reorder.make({ op: s, orderId: id }))
    }
  },

  view: (h, m) => {
    const sh = shown(m)
    const editable = canChange(m)
    const base = m.cart

    const tabButton = (tab: "shop" | "cart" | "orders", label: string) =>
      h.button.attr("data-testid", `tab-${tab}`).on("click", Msg.ClickedTab({ tab })).children(label)

    const shopPage = () =>
      h.section.attr("aria-label", "Shop").children(
        h.div.children(
          (["fruit", "bakery", "dairy"] as const).map((aisle) =>
            h.button.attr("data-testid", `aisle-${aisle}`).on("click", Msg.ClickedAisle({ aisle })).children(aisle)
          )
        ),
        h.div.attr("data-testid", "products").children(
          m.productsState === "loading" ? h.p("loading") : null,
          m.productsState === "failed"
            ? h.div(
              h.p(`error: ${m.productsError ?? ""}`),
              h.button.attr("data-testid", "retry").on("click", Msg.ClickedRetryProducts()).children("retry")
            )
            : null,
          m.productsState === "ready"
            ? h.ul(m.products.map((p) => {
              const qty = sh.qtyOf(p.sku)
              return h.li.key(p.sku).children(
                h.span.attr("data-testid", "product").children(
                  `${p.name} · ${usd(p.price)} · ${p.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`
                ),
                h.button.attr("data-testid", "add")
                  .disabled(!editable || qty >= p.stock)
                  .on("click", Msg.ClickedQuantity({ sku: p.sku, name: p.name, price: p.price, qty: qty + 1 }))
                  .children("add")
              )
            }))
            : null
        )
      )

    const cartPage = () => {
      const totals = base && m.cartState === "ready"
        ? h.div.attr("aria-label", "Totals").children(
          h.p.attr("data-testid", "subtotal").children(
            sh.pending ? "subtotal updating…" : `subtotal ${usd(base.subtotal)}`
          ),
          sh.promo !== null
            ? h.p.attr("data-testid", "discount").children(
              sh.pending ? "discount updating…" : `discount -${usd(base.discount)}`
            )
            : null,
          h.p.attr("data-testid", "delivery").children(
            sh.pending ? "delivery updating…" : `delivery ${usd(base.delivery)}`
          ),
          h.p.attr("data-testid", "total").children(
            sh.pending ? "total updating…" : `total ${usd(base.total)}`
          )
        )
        : null

      const promoText = sh.pendingPromo
        ? sh.pendingPromo.code === null ? "no promo" : `applying ${sh.pendingPromo.code}…`
        : sh.promo !== null ? `promo ${sh.promo}` : "no promo"

      const placeable = editable && sh.lines.length > 0 && !sh.pending

      return h.section.attr("aria-label", "Cart").children(
        m.cartState === "loading" ? h.p("loading cart") : null,
        m.cartState === "failed"
          ? h.div(
            h.p(`cart error: ${m.cartError ?? ""}`),
            h.button.attr("data-testid", "retry-cart").on("click", Msg.ClickedRetryCart()).children("retry")
          )
          : null,
        m.cartState === "ready" && sh.lines.length === 0
          ? h.p.attr("data-testid", "empty").children("your cart is empty")
          : null,
        m.cartState === "ready" && sh.lines.length > 0
          ? h.ul(sh.lines.map((l) =>
            h.li.key(l.sku).children(
              h.span.attr("data-testid", "line").children(`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`),
              h.button.attr("data-testid", "minus")
                .disabled(!editable)
                .on("click", Msg.ClickedQuantity({ sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 }))
                .children("-"),
              h.button.attr("data-testid", "plus")
                .disabled(!editable)
                .on("click", Msg.ClickedQuantity({ sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 }))
                .children("+"),
              h.button.attr("data-testid", "remove")
                .disabled(!editable)
                .on("click", Msg.ClickedQuantity({ sku: l.sku, name: l.name, price: l.price, qty: 0 }))
                .children("remove")
            )
          ))
          : null,
        totals,
        h.div.attr("aria-label", "Promo").children(
          h.p.attr("data-testid", "promo").children(promoText),
          !sh.pendingPromo && sh.promo !== null
            ? h.button.attr("data-testid", "remove-promo")
              .disabled(!editable)
              .on("click", Msg.ClickedRemovePromo())
              .children("remove promo")
            : null,
          h.input.attr("data-testid", "promo-input").value(m.promoDraft)
            .on("input", ({ value }) => Msg.UpdatedPromoDraft({ code: value })),
          h.button.attr("data-testid", "apply").disabled(!editable).on("click", Msg.ClickedApplyPromo()).children("apply"),
          m.promoError
            ? h.p.attr("data-testid", "promo-error").children(`promo error: ${m.promoError.message}`)
            : null
        ),
        h.div.attr("aria-label", "Order").children(
          h.button.attr("data-testid", "place-order")
            .disabled(!placeable)
            .on("click", Msg.ClickedPlaceOrder())
            .children("place order"),
          h.p.attr("data-testid", "order-status").children(m.placing ? "placing order…" : m.orderStatus ?? ""),
          m.orderError
            ? h.p.attr("data-testid", "order-error").children(`order error: ${m.orderError.message}`)
            : null
        )
      )
    }

    const ordersPage = () => {
      const id = m.selected
      const selectedOrder = m.orders.find((o) => o.id === id)
      const status = selectedOrder ? statusOf(m, selectedOrder) : "placed"
      const detail = id === null
        ? h.section.attr("data-testid", "order-detail").children("select an order")
        : h.section.attr("data-testid", "order-detail").children(
          h.p(`order #${id} · ${status}`),
          m.detailState === "loading" ? h.p("loading order") : null,
          m.detailState === "failed" ? h.p(`order error: ${m.detailError ?? ""}`) : null,
          m.detailState === "ready"
            ? h.ul(m.detailLines.map((l) =>
              h.li.key(l.sku).attr("data-testid", "order-line").children(`${l.name} × ${l.qty}`)
            ))
            : null,
          status === "placed"
            ? h.button.attr("data-testid", "cancel").on("click", Msg.ClickedCancel()).children("cancel")
            : null,
          m.detailState === "ready"
            ? h.button.attr("data-testid", "reorder")
              .disabled(!editable)
              .on("click", Msg.ClickedReorder())
              .children("reorder")
            : null,
          m.cancelError && m.cancelError.orderId === id
            ? h.p.attr("data-testid", "cancel-error").children(`cancel error: ${m.cancelError.message}`)
            : null,
          m.reorderError && m.reorderError.orderId === id
            ? h.p.attr("data-testid", "reorder-error").children(`reorder error: ${m.reorderError.message}`)
            : null
        )

      return h.section.attr("aria-label", "Orders").children(
        h.div.attr("data-testid", "orders").children(
          m.ordersState === "loading" ? h.p("loading orders") : null,
          m.ordersState === "failed" ? h.p(`orders error: ${m.ordersError ?? ""}`) : null,
          m.ordersState === "ready"
            ? h.ul(m.orders.map((o) =>
              h.li.key(String(o.id)).children(
                h.button.attr("data-testid", "order")
                  .on("click", Msg.ClickedSelectOrder({ id: o.id }))
                  .children(`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(m, o)}`)
              )
            ))
            : null
        ),
        detail
      )
    }

    const page = m.tab === "shop" ? shopPage() : m.tab === "cart" ? cartPage() : ordersPage()

    return h.div.children(
      h.nav.children(
        tabButton("shop", "Shop"),
        tabButton("cart", "Cart"),
        tabButton("orders", "Orders"),
        h.span.attr("data-testid", "cart-count").children(
          m.cartState === "ready" ? `cart (${sh.count})` : "cart"
        )
      ),
      m.changeError
        ? h.p.attr("data-testid", "change-error").attr("role", "alert").children(`change error: ${m.changeError.message}`)
        : null,
      page
    )
  }
}).pipe(Component.provide(CommandLayers))
