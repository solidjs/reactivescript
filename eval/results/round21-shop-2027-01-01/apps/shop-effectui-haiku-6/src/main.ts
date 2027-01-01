import { Command } from "effect/ui"
import { Html } from "effect/ui/html"
import { clearAfter, lastPromoOp, shownLines, shownPromo, shownQty, usd } from "./cart"
import {
  ApplyPromoCmd,
  CancelOrderCmd,
  FetchOrderCmd,
  FetchOrdersCmd,
  FetchProductsCmd,
  LoadCartCmd,
  PlaceOrderCmd,
  RemovePromoCmd,
  ReorderCmd,
  SetQuantityCmd
} from "./commands"
import type { Aisle, Cart, Line, Model, Msg as MsgType, Pending as PendingType, Tab } from "./model"
import { CartLoad, DetailLoad, Model as ModelSchema, Msg, OrdersLoad, Pending, ProductsLoad } from "./model"

type Cmd = Command.Command<MsgType>
type Step = readonly [Model, ReadonlyArray<Cmd>]

const done = (model: Model): Step => [model, []]
const go = (model: Model, ...cmds: Array<Cmd>): Step => [model, cmds]

const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }
const AISLES: ReadonlyArray<Aisle> = ["fruit", "bakery", "dairy"]
const TABS: ReadonlyArray<readonly [Tab, string]> = [["shop", "shop"], ["cart", "cart"], ["orders", "orders"]]

export const INITIAL: Model = {
  tab: "shop",
  seq: 1,
  cart: CartLoad.Loading(),
  pending: [],
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  orderStatus: null,
  orderError: null,
  aisle: "fruit",
  productsReq: 1,
  products: ProductsLoad.Loading(),
  ordersReq: 0,
  orders: OrdersLoad.Loading(),
  selected: null,
  selectReq: 0,
  detail: DetailLoad.Loading(),
  cancelError: null,
  reorderError: null
}

const isLocked = (m: Model) => m.cart._tag !== "Loaded" || m.placing

/** the cart lines as shown, or none while the cart has not loaded */
const linesOf = (m: Model): Line[] =>
  m.cart._tag === "Loaded" ? shownLines(m.cart.cart.lines, m.pending) : []

const canPlaceOrder = (m: Model) =>
  m.cart._tag === "Loaded" && !m.placing && m.pending.length === 0 && linesOf(m).length > 0

const without = (pending: ReadonlyArray<PendingType>, id: number) => pending.filter((op) => op.id !== id)

const loadProducts = (m: Model, aisle: Aisle): Step => {
  const seq = m.seq + 1
  return go(
    { ...m, seq, aisle, productsReq: seq, products: ProductsLoad.Loading() },
    FetchProductsCmd.make({ req: seq, aisle })
  )
}

/** one pure step per message: the new Model and the Commands it issues */
function reduce(m: Model, msg: MsgType): Step {
  switch (msg._tag) {
    case "ClickedTab": {
      if (msg.tab === m.tab) return done(m)
      const base: Model = { ...m, tab: msg.tab }
      if (msg.tab === "shop") return loadProducts(base, "fruit")
      if (msg.tab === "orders") {
        const seq = m.seq + 1
        return go(
          {
            ...base,
            seq,
            ordersReq: seq,
            orders: OrdersLoad.Loading(),
            selected: null,
            detail: DetailLoad.Loading(),
            cancelError: null,
            reorderError: null
          },
          FetchOrdersCmd.make({ req: seq })
        )
      }
      return done(base)
    }

    case "ClickedAisle":
      return loadProducts(m, msg.aisle)
    case "ClickedRetryProducts":
      return loadProducts(m, m.aisle)
    case "CompletedFetchProducts":
      return done(msg.req !== m.productsReq ? m : { ...m, products: ProductsLoad.Loaded({ items: msg.items }) })
    case "FailedFetchProducts":
      return done(msg.req !== m.productsReq ? m : { ...m, products: ProductsLoad.Failed({ reason: msg.reason }) })

    case "ClickedChangeQuantity": {
      if (isLocked(m)) return done(m)
      const id = m.seq + 1
      const op = Pending.SetQuantity({ id, sku: msg.sku, name: msg.name, price: msg.price, qty: msg.qty })
      return go({ ...m, seq: id, pending: [...m.pending, op] }, SetQuantityCmd.make({ id, sku: msg.sku, qty: msg.qty }))
    }
    case "SucceededChangeQuantity":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        cart: CartLoad.Loaded({ cart: msg.cart }),
        changeError: clearAfter(m.changeError, msg.id)
      })
    case "FailedChangeQuantity":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        changeError: { text: `change error: ${msg.reason}`, after: m.seq }
      })

    case "CompletedLoadCart":
      return done({ ...m, cart: CartLoad.Loaded({ cart: msg.cart }) })
    case "FailedLoadCart":
      return done({ ...m, cart: CartLoad.Failed({ reason: msg.reason }) })
    case "ClickedRetryCart":
      if (m.cart._tag !== "Failed") return done(m)
      return go({ ...m, cart: CartLoad.Loading() }, LoadCartCmd.make({}))

    case "UpdatedPromoInput":
      return done({ ...m, promoInput: msg.value })
    case "ClickedApplyPromo": {
      const code = m.promoInput
      if (isLocked(m) || code === "") return done(m)
      const id = m.seq + 1
      return go(
        { ...m, seq: id, pending: [...m.pending, Pending.ApplyPromo({ id, code })] },
        ApplyPromoCmd.make({ id, code })
      )
    }
    case "SucceededApplyPromo": {
      const op = m.pending.find((p) => p.id === msg.id)
      const code = op !== undefined && op._tag === "ApplyPromo" ? op.code : null
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        cart: CartLoad.Loaded({ cart: msg.cart }),
        promoInput: code !== null && code === m.promoInput ? "" : m.promoInput,
        promoError: clearAfter(m.promoError, msg.id)
      })
    }
    case "FailedApplyPromo":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        promoError: { text: `promo error: ${msg.reason}`, after: m.seq }
      })
    case "ClickedRemovePromo": {
      if (isLocked(m)) return done(m)
      const id = m.seq + 1
      return go({ ...m, seq: id, pending: [...m.pending, Pending.RemovePromo({ id })] }, RemovePromoCmd.make({ id }))
    }
    case "SucceededRemovePromo":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        cart: CartLoad.Loaded({ cart: msg.cart }),
        promoError: clearAfter(m.promoError, msg.id)
      })
    case "FailedRemovePromo":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        promoError: { text: `promo error: ${msg.reason}`, after: m.seq }
      })

    case "ClickedPlaceOrder": {
      if (!canPlaceOrder(m)) return done(m)
      const id = m.seq + 1
      return go({ ...m, seq: id, placing: true, orderStatus: null }, PlaceOrderCmd.make({ id }))
    }
    case "SucceededPlaceOrder":
      return done({
        ...m,
        placing: false,
        cart: CartLoad.Loaded({ cart: EMPTY_CART }),
        orderStatus: `order #${msg.order} placed · ${usd(msg.total)}`,
        orderError: clearAfter(m.orderError, msg.id)
      })
    case "FailedPlaceOrder":
      return done({
        ...m,
        placing: false,
        orderStatus: null,
        orderError: { text: `order error: ${msg.reason}`, after: m.seq }
      })

    case "CompletedFetchOrders":
      return done(msg.req !== m.ordersReq ? m : { ...m, orders: OrdersLoad.Loaded({ orders: msg.orders }) })
    case "FailedFetchOrders":
      return done(msg.req !== m.ordersReq ? m : { ...m, orders: OrdersLoad.Failed({ reason: msg.reason }) })
    case "ClickedOrder": {
      const req = m.seq + 1
      return go(
        {
          ...m,
          seq: req,
          selected: msg.id,
          selectReq: req,
          detail: DetailLoad.Loading(),
          cancelError: null,
          reorderError: null
        },
        FetchOrderCmd.make({ req, id: msg.id })
      )
    }
    case "CompletedFetchOrder":
      return done(msg.req !== m.selectReq ? m : { ...m, detail: DetailLoad.Loaded({ lines: msg.lines }) })
    case "FailedFetchOrder":
      return done(msg.req !== m.selectReq ? m : { ...m, detail: DetailLoad.Failed({ reason: msg.reason }) })

    case "ClickedCancelOrder": {
      if (m.orders._tag !== "Loaded") return done(m)
      const row = m.orders.orders.find((o) => o.id === msg.order)
      if (row === undefined || row.status !== "placed") return done(m)
      const id = m.seq + 1
      const orders = m.orders.orders.map((o) => o.id === msg.order ? { ...o, status: "cancelled" as const } : o)
      return go(
        { ...m, seq: id, orders: OrdersLoad.Loaded({ orders }) },
        CancelOrderCmd.make({ id, order: msg.order })
      )
    }
    case "SucceededCancelOrder":
      return done({
        ...m,
        cancelError: m.cancelError !== null && m.cancelError.order === msg.order
          ? clearAfter(m.cancelError, msg.id)
          : m.cancelError
      })
    case "FailedCancelOrder": {
      const orders = m.orders._tag === "Loaded"
        ? m.orders.orders.map((o) => o.id === msg.order ? { ...o, status: "placed" as const } : o)
        : null
      return done({
        ...m,
        orders: orders === null ? m.orders : OrdersLoad.Loaded({ orders }),
        cancelError: { order: msg.order, text: `cancel error: ${msg.reason}`, after: m.seq }
      })
    }

    case "ClickedReorder": {
      if (isLocked(m) || m.selected === null || m.detail._tag !== "Loaded") return done(m)
      const id = m.seq + 1
      const order = m.selected
      const op = Pending.AddLines({ id, order, lines: m.detail.lines })
      return go({ ...m, seq: id, pending: [...m.pending, op] }, ReorderCmd.make({ id, order }))
    }
    case "SucceededReorder":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        cart: CartLoad.Loaded({ cart: msg.cart }),
        reorderError: clearAfter(m.reorderError, msg.id)
      })
    case "FailedReorder":
      return done({
        ...m,
        pending: without(m.pending, msg.id),
        reorderError: { order: msg.order, text: `reorder error: ${msg.reason}`, after: m.seq }
      })
  }
}

// The view. `h` is the host's element builder for this component's messages.
type H = Html.H<MsgType>

const tabButtons = (h: H) =>
  h.nav.children(TABS.map(([tab, label]) =>
    h.button.attr("data-testid", `tab-${tab}`).on("click", Msg.ClickedTab({ tab })).children(label)
  ))

const cartCount = (m: Model) =>
  m.cart._tag === "Loaded"
    ? `cart (${linesOf(m).reduce((sum, line) => sum + line.qty, 0)})`
    : "cart"

const shopPage = (h: H, m: Model) => {
  const lines = linesOf(m)
  const products = m.products
  const list = products._tag === "Loading"
    ? h.div.attr("data-testid", "products").children("loading")
    : products._tag === "Failed"
    ? h.div.attr("data-testid", "products").children(
      `error: ${products.reason}`,
      h.button.attr("data-testid", "retry").on("click", Msg.ClickedRetryProducts()).children("retry")
    )
    : h.div.attr("data-testid", "products").children(h.ul.children(products.items.map((item) => {
      const qty = shownQty(lines, item.sku)
      return h.li.key(item.sku).children(
        h.span.attr("data-testid", "product").children(
          `${item.name} · ${usd(item.price)} · ${item.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`
        ),
        h.button.attr("data-testid", "add")
          .disabled(isLocked(m) || qty >= item.stock)
          .on("click", Msg.ClickedChangeQuantity({ sku: item.sku, name: item.name, price: item.price, qty: qty + 1 }))
          .children("add")
      )
    })))
  return h.section.attr("data-testid", "shop").children(
    h.div.children(AISLES.map((aisle) =>
      h.button.attr("data-testid", `aisle-${aisle}`).on("click", Msg.ClickedAisle({ aisle })).children(aisle)
    )),
    list
  )
}

const promoText = (m: Model, applied: string | null) => {
  const last = lastPromoOp(m.pending)
  if (last !== null && last._tag === "ApplyPromo") return `applying ${last.code}…`
  if (last !== null) return "no promo"
  return applied !== null ? `promo ${applied}` : "no promo"
}

const cartPage = (h: H, m: Model) => {
  const cart = m.cart
  if (cart._tag === "Loading") {
    return h.section.attr("data-testid", "cart-page").children(h.p.children("loading cart"))
  }
  if (cart._tag === "Failed") {
    return h.section.attr("data-testid", "cart-page").children(
      h.p.children(`cart error: ${cart.reason}`),
      h.button.attr("data-testid", "retry-cart").on("click", Msg.ClickedRetryCart()).children("retry")
    )
  }
  const server = cart.cart
  const lines = linesOf(m)
  const stopped = isLocked(m)
  const updating = m.pending.length > 0
  const applied = shownPromo(server.promo, m.pending)
  const amount = (label: string, cents: number) => updating ? `${label} updating…` : `${label} ${usd(cents)}`
  const canPlace = canPlaceOrder(m)
  return h.section.attr("data-testid", "cart-page").children(
    lines.length === 0
      ? h.p.attr("data-testid", "empty").children("your cart is empty")
      : h.ul.children(lines.map((line) =>
        h.li.key(line.sku).children(
          h.span.attr("data-testid", "line").children(`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`),
          h.button.attr("data-testid", "minus").disabled(stopped)
            .on("click", Msg.ClickedChangeQuantity({ sku: line.sku, name: line.name, price: line.price, qty: line.qty - 1 }))
            .children("−"),
          h.button.attr("data-testid", "plus").disabled(stopped)
            .on("click", Msg.ClickedChangeQuantity({ sku: line.sku, name: line.name, price: line.price, qty: line.qty + 1 }))
            .children("+"),
          h.button.attr("data-testid", "remove").disabled(stopped)
            .on("click", Msg.ClickedChangeQuantity({ sku: line.sku, name: line.name, price: line.price, qty: 0 }))
            .children("remove")
        ))),
    h.p.attr("data-testid", "subtotal").children(amount("subtotal", server.subtotal)),
    applied !== null && (updating
      ? h.p.attr("data-testid", "discount").children("discount updating…")
      : h.p.attr("data-testid", "discount").children(`discount -${usd(server.discount)}`)),
    h.p.attr("data-testid", "delivery").children(amount("delivery", server.delivery)),
    h.p.attr("data-testid", "total").children(amount("total", server.total)),
    h.p.attr("data-testid", "promo").children(promoText(m, applied)),
    applied !== null && lastPromoOp(m.pending) === null && h.button.attr("data-testid", "remove-promo")
      .disabled(stopped).on("click", Msg.ClickedRemovePromo()).children("remove promo"),
    h.input.value(m.promoInput).attr("data-testid", "promo-input")
      .on("input", ({ value }) => Msg.UpdatedPromoInput({ value })),
    h.button.attr("data-testid", "apply").disabled(stopped).on("click", Msg.ClickedApplyPromo()).children("apply"),
    m.promoError !== null && h.p.attr("data-testid", "promo-error").children(m.promoError.text),
    h.button.attr("data-testid", "place-order").disabled(!canPlace)
      .on("click", Msg.ClickedPlaceOrder()).children("place order"),
    h.p.attr("data-testid", "order-status").children(m.placing ? "placing order…" : (m.orderStatus ?? "")),
    m.orderError !== null && h.p.attr("data-testid", "order-error").children(m.orderError.text)
  )
}

const ordersPage = (h: H, m: Model) => {
  const list = m.orders._tag === "Loading"
    ? h.div.attr("data-testid", "orders").children("loading orders")
    : m.orders._tag === "Failed"
    ? h.div.attr("data-testid", "orders").children(`orders error: ${m.orders.reason}`)
    : h.div.attr("data-testid", "orders").children(h.ul.children(m.orders.orders.map((order) =>
      h.li.key(String(order.id)).children(
        h.button.attr("data-testid", "order").on("click", Msg.ClickedOrder({ id: order.id })).children(
          `#${order.id} · ${order.items} items · ${usd(order.total)} · ${order.status}`
        )
      )
    )))
  const sel = m.selected
  const row = m.orders._tag === "Loaded" && sel !== null ? m.orders.orders.find((o) => o.id === sel) : undefined
  const detail = sel === null
    ? h.section.attr("data-testid", "order-detail").children("select an order")
    : h.section.attr("data-testid", "order-detail").children(
      h.p.children(`order #${sel} · ${row?.status ?? ""}`),
      m.detail._tag === "Loading" && h.p.children("loading order"),
      m.detail._tag === "Failed" && h.p.children(`order error: ${m.detail.reason}`),
      m.detail._tag === "Loaded" && h.ul.children(m.detail.lines.map((line) =>
        h.li.key(line.sku).children(h.span.attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`))
      )),
      row?.status === "placed" && h.button.attr("data-testid", "cancel")
        .on("click", Msg.ClickedCancelOrder({ order: sel })).children("cancel"),
      m.detail._tag === "Loaded" && h.button.attr("data-testid", "reorder")
        .disabled(isLocked(m)).on("click", Msg.ClickedReorder()).children("reorder"),
      m.cancelError !== null && m.cancelError.order === sel && h.p.children(m.cancelError.text),
      m.reorderError !== null && m.reorderError.order === sel && h.p.children(m.reorderError.text)
    )
  return h.section.attr("data-testid", "orders-page").children(list, detail)
}

export const App = Html.component({
  name: "CornerShop",
  model: ModelSchema,
  message: Msg
}).make({
  init: ($) => $.set(INITIAL).run(LoadCartCmd.make({}), FetchProductsCmd.make({ req: INITIAL.productsReq, aisle: "fruit" })),
  update: ($, msg) => {
    const [model, cmds] = reduce($.model, msg)
    return $.set(model).run(...cmds)
  },
  view: (h, m) => h.div.children(
    tabButtons(h),
    h.p.attr("data-testid", "cart-count").children(cartCount(m)),
    m.changeError !== null && h.p.attr("data-testid", "change-error").children(m.changeError.text),
    m.tab === "shop" && shopPage(h, m),
    m.tab === "cart" && cartPage(h, m),
    m.tab === "orders" && ordersPage(h, m)
  )
})
