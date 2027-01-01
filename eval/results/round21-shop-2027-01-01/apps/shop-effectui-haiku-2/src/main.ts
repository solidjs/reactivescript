import { Effect, Layer, Stream } from "effect"
import { Component, Subscription } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  AppMessage, CancelOrder, ChangePromo, Model, Op, PlaceOrder, ReorderOrder, SetQuantity,
  canChange, shownCart
} from "./Corner"
import { Shop, emptyCart, usd } from "./Shop"
import { renderApp } from "./views"

const initial: Model = {
  page: "shop",
  cart: null,
  cartError: null,
  cartReq: 1,
  ops: [],
  nextId: 1,
  changeError: null,
  changeMark: 0,
  promoInput: "",
  promoError: null,
  placing: false,
  orderStatus: null,
  orderError: null,
  aisle: "fruit",
  products: { status: "loading", items: [], error: null },
  productsReq: 1,
  orders: { status: "loading", items: [], error: null },
  ordersReq: 0,
  selected: null,
  detail: { status: "idle", lines: [], error: null },
  detailReq: 0,
  cancelError: null,
  reorderError: null
}

// Reads, as streams: each runs while its Subscription is listed, and a new key asks again.
const loadCart = Effect.gen(function*() {
  const shop = yield* Shop
  return yield* shop.fetchCart().pipe(Effect.match({
    onSuccess: (cart) => AppMessage.LoadedCart({ cart }),
    onFailure: ({ reason }) => AppMessage.FailedLoadCart({ reason })
  }))
})

const loadProducts = (aisle: "fruit" | "bakery" | "dairy") => Effect.gen(function*() {
  const shop = yield* Shop
  return yield* shop.fetchProducts(aisle).pipe(Effect.match({
    onSuccess: (products) => AppMessage.LoadedProducts({ products: [...products] }),
    onFailure: ({ reason }) => AppMessage.FailedLoadProducts({ reason })
  }))
})

const loadOrders = Effect.gen(function*() {
  const shop = yield* Shop
  return yield* shop.fetchOrders().pipe(Effect.match({
    onSuccess: (orders) => AppMessage.LoadedOrders({ orders: [...orders] }),
    onFailure: ({ reason }) => AppMessage.FailedLoadOrders({ reason })
  }))
})

const loadOrder = (id: number) => Effect.gen(function*() {
  const shop = yield* Shop
  return yield* shop.fetchOrder(id).pipe(Effect.match({
    onSuccess: ({ lines }) => AppMessage.LoadedOrder({ id, lines: [...lines] }),
    onFailure: ({ reason }) => AppMessage.FailedLoadOrder({ id, reason })
  }))
})

/** Opening a page starts it as the app opens: it loads again, nothing selected, starting values. */
const openPage = (m: Model, page: Model["page"]): Model => {
  if (page === "shop") {
    return { ...m, page, aisle: "fruit", products: { status: "loading", items: [], error: null }, productsReq: m.productsReq + 1 }
  }
  if (page === "orders") {
    return {
      ...m,
      page,
      orders: { status: "loading", items: [], error: null },
      ordersReq: m.ordersReq + 1,
      selected: null,
      detail: { status: "idle", lines: [], error: null },
      cancelError: null,
      reorderError: null
    }
  }
  return { ...m, page }
}

const withoutOp = (m: Model, id: number) => m.ops.filter((op) => op.id !== id)

export const App = Html.component({
  name: "App",
  model: Model,
  message: AppMessage
}).make({
  init: () => initial,
  update: ($, message) => {
    const m = $.model
    return AppMessage.match(message, {
      ClickedTab: ({ page }) => page === m.page ? $.set(m) : $.set(openPage(m, page)),

      LoadedCart: ({ cart }) => $.set({ ...m, cart, cartError: null }),
      FailedLoadCart: ({ reason }) => $.set({ ...m, cartError: reason }),
      ClickedRetryCart: () => $.set({ ...m, cartError: null, cartReq: m.cartReq + 1 }),

      ClickedAisle: ({ aisle }) =>
        aisle === m.aisle
          ? $.set(m)
          : $.set({ ...m, aisle, products: { status: "loading", items: [], error: null }, productsReq: m.productsReq + 1 }),
      LoadedProducts: ({ products }) => $.set({ ...m, products: { status: "ready", items: products, error: null } }),
      FailedLoadProducts: ({ reason }) => $.set({ ...m, products: { status: "failed", items: [], error: reason } }),
      ClickedRetryProducts: () =>
        $.set({ ...m, products: { status: "loading", items: [], error: null }, productsReq: m.productsReq + 1 }),

      ClickedQuantity: ({ sku, name, price, qty }) => {
        if (!canChange(m)) return $.set(m)
        const id = m.nextId
        return $.set({
          ...m,
          nextId: id + 1,
          ops: [...m.ops, Op.Quantity({ id, sku, name, price, qty })]
        }).run(SetQuantity.make({ id, sku, qty }))
      },
      AcceptedQuantity: ({ id, cart }) => {
        const answered = m.ops.find((op) => op.id === id)
        // A change made after the decline, and accepted, clears its error.
        const clears = answered !== undefined && id >= m.changeMark
        return $.set({ ...m, cart, ops: withoutOp(m, id), changeError: clears ? null : m.changeError })
      },
      DeclinedQuantity: ({ id, reason }) =>
        $.set({ ...m, ops: withoutOp(m, id), changeError: reason, changeMark: m.nextId }),

      UpdatedPromoInput: ({ code }) => $.set({ ...m, promoInput: code }),
      ClickedApplyPromo: () => {
        const code = m.promoInput.trim()
        if (!canChange(m) || code === "") return $.set(m)
        const id = m.nextId
        return $.set({
          ...m,
          nextId: id + 1,
          ops: [...m.ops, Op.Promo({ id, code })],
          promoError: null
        }).run(ChangePromo.make({ id, code }))
      },
      ClickedRemovePromo: () => {
        if (!canChange(m) || shownCart(m.cart, m.ops).promo.tag !== "applied") return $.set(m)
        const id = m.nextId
        return $.set({
          ...m,
          nextId: id + 1,
          ops: [...m.ops, Op.RemovePromo({ id })],
          promoError: null
        }).run(ChangePromo.make({ id, code: null }))
      },
      AcceptedPromo: ({ id, cart }) => {
        const op = m.ops.find((o) => o.id === id)
        const typed = op !== undefined && op._tag === "Promo" && m.promoInput.trim() === op.code
        return $.set({ ...m, cart, ops: withoutOp(m, id), promoInput: typed ? "" : m.promoInput })
      },
      DeclinedPromo: ({ id, reason }) => $.set({ ...m, ops: withoutOp(m, id), promoError: reason }),

      ClickedPlaceOrder: () => {
        const ready = m.cart !== null && m.cart.lines.length > 0 && m.ops.length === 0
        if (!canChange(m) || !ready) return $.set(m)
        return $.set({ ...m, placing: true, orderStatus: "placing order…", orderError: null }).run(PlaceOrder.make())
      },
      AcceptedPlaceOrder: ({ orderId, total }) =>
        $.set({
          ...m,
          placing: false,
          cart: emptyCart,
          orderStatus: `order #${orderId} placed · ${usd(total)}`,
          orderError: null
        }),
      DeclinedPlaceOrder: ({ reason }) => $.set({ ...m, placing: false, orderStatus: null, orderError: reason }),

      LoadedOrders: ({ orders }) => $.set({ ...m, orders: { status: "ready", items: orders, error: null } }),
      FailedLoadOrders: ({ reason }) => $.set({ ...m, orders: { status: "failed", items: [], error: reason } }),
      ClickedOrder: ({ id }) =>
        id === m.selected
          ? $.set(m)
          : $.set({
            ...m,
            selected: id,
            detail: { status: "loading", lines: [], error: null },
            detailReq: m.detailReq + 1,
            cancelError: null,
            reorderError: null
          }),
      LoadedOrder: ({ id, lines }) =>
        id === m.selected ? $.set({ ...m, detail: { status: "ready", lines, error: null } }) : $.set(m),
      FailedLoadOrder: ({ id, reason }) =>
        id === m.selected ? $.set({ ...m, detail: { status: "failed", lines: [], error: reason } }) : $.set(m),

      ClickedCancel: () => {
        const selected = m.selected
        const row = m.orders.items.find((o) => o.id === selected)
        if (selected === null || row === undefined || row.status !== "placed") return $.set(m)
        return $.set({
          ...m,
          orders: {
            ...m.orders,
            items: m.orders.items.map((o) => o.id === selected ? { ...o, status: "cancelled" as const } : o)
          },
          cancelError: null,
          reorderError: null
        }).run(CancelOrder.make({ id: selected }))
      },
      AcceptedCancel: () => $.set(m),
      DeclinedCancel: ({ id, reason }) =>
        $.set({
          ...m,
          orders: {
            ...m.orders,
            items: m.orders.items.map((o) => o.id === id ? { ...o, status: "placed" as const } : o)
          },
          cancelError: { id, reason }
        }),

      ClickedReorder: () => {
        const selected = m.selected
        if (selected === null || m.detail.status !== "ready" || !canChange(m)) return $.set(m)
        const id = m.nextId
        return $.set({
          ...m,
          nextId: id + 1,
          ops: [...m.ops, Op.Reorder({ id, orderId: selected, lines: m.detail.lines })],
          cancelError: null,
          reorderError: null
        }).run(ReorderOrder.make({ id, orderId: selected }))
      },
      AcceptedReorder: ({ id, cart }) => $.set({ ...m, cart, ops: withoutOp(m, id) }),
      DeclinedReorder: ({ id, reason }) => {
        const op = m.ops.find((o) => o.id === id)
        const orderId = op !== undefined && op._tag === "Reorder" ? op.orderId : null
        return $.set({
          ...m,
          ops: withoutOp(m, id),
          reorderError: orderId === null ? m.reorderError : { id: orderId, reason }
        })
      }
    })
  },
  subscriptions: ({ model }) => {
    const selected = model.selected
    return [
      Subscription.make("cart", model.cartReq, () => Stream.fromEffect(loadCart)),
      model.page === "shop" &&
      Subscription.make("products", model.productsReq, () => Stream.fromEffect(loadProducts(model.aisle))),
      model.page === "orders" &&
      Subscription.make("orders", model.ordersReq, () => Stream.fromEffect(loadOrders)),
      model.page === "orders" && selected !== null &&
      Subscription.make("order", model.detailReq, () => Stream.fromEffect(loadOrder(selected)))
    ]
  },
  view: (h, model) => renderApp(h, model)
}).pipe(
  Component.provide(
    Layer.mergeAll(SetQuantity.layer, ChangePromo.layer, ReorderOrder.layer, PlaceOrder.layer, CancelOrder.layer).pipe(
      Layer.provideMerge(Shop.layer)
    )
  )
)
