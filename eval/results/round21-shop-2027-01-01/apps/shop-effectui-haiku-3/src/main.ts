import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  applyPromo,
  cancelOrder,
  fetchCart,
  fetchOrder,
  fetchOrders,
  fetchProducts,
  placeOrder,
  removePromo,
  reorder,
  setQuantity
} from "./api.js"

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const AISLES = ["fruit", "bakery", "dairy"] as const
const Aisle = Schema.Literals(AISLES)
const Page = Schema.Literals(["shop", "cart", "orders"])

const Product = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  stock: Schema.Number
})

const LineSchema = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  qty: Schema.Number
})

const CartSchema = Schema.Struct({
  lines: Schema.Array(LineSchema),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})

const OrderItem = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: Schema.Literals(["placed", "cancelled"])
})

// A cart change the app has asked the server for and not yet had answered.
// `id` is a counter value, so it also orders the changes.
const Op = UiSchema.TaggedEnum({
  SetQuantity: {
    id: Schema.Number,
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  Reorder: { id: Schema.Number, orderId: Schema.Number, lines: Schema.Array(LineSchema) },
  ApplyPromo: { id: Schema.Number, code: Schema.String },
  RemovePromo: { id: Schema.Number }
})

// An error shown until a later change of the same kind is accepted. `id` is
// the id of the change that was declined.
const Failure = Schema.Struct({ id: Schema.Number, message: Schema.String })

const CartState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { server: CartSchema }
})

const ProductsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { products: Schema.Array(Product) }
})

const OrdersState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { orders: Schema.Array(OrderItem) }
})

const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { lines: Schema.Array(LineSchema) }
})

const Selected = Schema.Struct({
  id: Schema.Number,
  request: Schema.Number,
  detail: DetailState
})

const Model = Schema.Struct({
  // Counter for request ids, op ids and change ids.
  n: Schema.Number,
  page: Page,
  cart: CartState,
  ops: Schema.Array(Op),
  changeError: Schema.NullOr(Failure),
  promoInput: Schema.String,
  promoError: Schema.NullOr(Failure),
  placing: Schema.Boolean,
  orderStatus: Schema.NullOr(Schema.String),
  orderError: Schema.NullOr(Failure),
  shop: Schema.Struct({
    aisle: Aisle,
    request: Schema.Number,
    products: ProductsState
  }),
  orders: Schema.Struct({
    request: Schema.Number,
    list: OrdersState,
    cancelling: Schema.Array(Schema.Number),
    selected: Schema.NullOr(Selected),
    cancelError: Schema.NullOr(Failure),
    reorderError: Schema.NullOr(Failure)
  })
})

const Message = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },

  SucceededFetchCart: { cart: CartSchema },
  FailedFetchCart: { message: Schema.String },
  ClickedRetryCart: {},

  ClickedAisle: { aisle: Aisle },
  SucceededFetchProducts: { request: Schema.Number, products: Schema.Array(Product) },
  FailedFetchProducts: { request: Schema.Number, message: Schema.String },
  ClickedRetryProducts: {},
  ClickedAdd: { sku: Schema.String, name: Schema.String, price: Schema.Number },

  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  SucceededChangeCart: { id: Schema.Number, cart: CartSchema },
  FailedChangeCart: { id: Schema.Number, message: Schema.String },

  UpdatedPromoInput: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},

  ClickedPlaceOrder: {},
  SucceededPlaceOrder: { seq: Schema.Number, id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { seq: Schema.Number, message: Schema.String },

  SucceededFetchOrders: { request: Schema.Number, orders: Schema.Array(OrderItem) },
  FailedFetchOrders: { request: Schema.Number, message: Schema.String },
  ClickedOrder: { id: Schema.Number },
  SucceededFetchOrder: { request: Schema.Number, lines: Schema.Array(LineSchema) },
  FailedFetchOrder: { request: Schema.Number, message: Schema.String },
  ClickedCancel: {},
  SucceededCancelOrder: { seq: Schema.Number, id: Schema.Number },
  FailedCancelOrder: { seq: Schema.Number, id: Schema.Number, message: Schema.String },
  ClickedReorder: {}
})

type ModelT = typeof Model.Type
type OpT = typeof Op.Type
type LineT = typeof LineSchema.Type
type CartT = typeof CartSchema.Type
type MessageT = typeof Message.Type

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** an amount in cents as the brief writes it: `$4.50` */
const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`

const EMPTY_CART: CartT = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

/** the lines as the server holds them, with the changes still in the air applied in order */
function shownLines(server: readonly LineT[], ops: readonly OpT[]): LineT[] {
  let lines: LineT[] = server.map((l) => ({ ...l }))
  for (const op of ops) {
    if (op._tag === "SetQuantity") {
      lines = setLine(lines, op.sku, op.name, op.price, op.qty, false)
    } else if (op._tag === "Reorder") {
      for (const l of op.lines) lines = setLine(lines, l.sku, l.name, l.price, l.qty, true)
    }
  }
  return lines
}

function setLine(
  lines: readonly LineT[],
  sku: string,
  name: string,
  price: number,
  qty: number,
  add: boolean
): LineT[] {
  const i = lines.findIndex((l) => l.sku === sku)
  const current = i < 0 ? 0 : lines[i].qty
  const next = add ? current + qty : qty
  if (next <= 0) return lines.filter((l) => l.sku !== sku)
  if (i < 0) return [...lines, { sku, name, price, qty: next }]
  return lines.map((l, j) => (j === i ? { ...l, qty: next } : l))
}

function lastPromoOp(ops: readonly OpT[]): OpT | undefined {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]
    if (op._tag === "ApplyPromo" || op._tag === "RemovePromo") return op
  }
  return undefined
}

function serverOf(m: ModelT): CartT | null {
  return m.cart._tag === "Loaded" ? m.cart.server : null
}

/** the cart is loaded and no order is being placed: cart changes may be issued */
function canChange(m: ModelT): boolean {
  return m.cart._tag === "Loaded" && !m.placing
}

/** the status of an order as shown: a cancel in the air already reads `cancelled` */
function statusOf(m: ModelT, id: number): "placed" | "cancelled" {
  if (m.orders.cancelling.includes(id)) return "cancelled"
  if (m.orders.list._tag === "Loaded") {
    const order = m.orders.list.orders.find((o) => o.id === id)
    if (order) return order.status
  }
  return "placed"
}

/** records a cart change as issued: its id comes from the counter */
function issue(m: ModelT, build: (id: number) => OpT): { op: OpT; model: ModelT } {
  const id = m.n + 1
  const op = build(id)
  return { op, model: { ...m, n: id, ops: [...m.ops, op] } }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** runs a promise as an Effect and maps its answer to a message */
const settle = <A>(
  run: () => Promise<A>,
  onOk: (a: A) => MessageT,
  onErr: (message: string) => MessageT
): Effect.Effect<MessageT> =>
  Effect.tryPromise({ try: run, catch: messageOf }).pipe(
    Effect.match({ onSuccess: onOk, onFailure: onErr })
  )

// ---------------------------------------------------------------------------
// Commands: the I/O, each answering with a message of the app
// ---------------------------------------------------------------------------

class FetchCart extends Command.Service<FetchCart>()("shop/FetchCart", {
  args: {},
  success: Message
}) {
  static readonly layer = this.toLayer(() =>
    settle(
      () => fetchCart(),
      (cart) => Message.SucceededFetchCart({ cart }),
      (message) => Message.FailedFetchCart({ message })
    ))
}

class FetchProducts extends Command.Service<FetchProducts>()("shop/FetchProducts", {
  args: { request: Schema.Number, aisle: Aisle },
  success: Message
}) {
  static readonly layer = this.toLayer(({ request, aisle }) =>
    settle(
      () => fetchProducts(aisle),
      (products) => Message.SucceededFetchProducts({ request, products }),
      (message) => Message.FailedFetchProducts({ request, message })
    ))
}

class ChangeCart extends Command.Service<ChangeCart>()("shop/ChangeCart", {
  args: { op: Op },
  success: Message
}) {
  static readonly layer = this.toLayer(({ op }) => {
    const run = (): Promise<CartT> => {
      switch (op._tag) {
        case "SetQuantity":
          return setQuantity(op.sku, op.qty)
        case "ApplyPromo":
          return applyPromo(op.code)
        case "RemovePromo":
          return removePromo()
        case "Reorder":
          return reorder(op.orderId)
      }
    }
    return settle(
      run,
      (cart) => Message.SucceededChangeCart({ id: op.id, cart }),
      (message) => Message.FailedChangeCart({ id: op.id, message })
    )
  })
}

class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", {
  args: { seq: Schema.Number },
  success: Message
}) {
  static readonly layer = this.toLayer(({ seq }) =>
    settle(
      () => placeOrder(),
      ({ id, total }) => Message.SucceededPlaceOrder({ seq, id, total }),
      (message) => Message.FailedPlaceOrder({ seq, message })
    ))
}

class FetchOrders extends Command.Service<FetchOrders>()("shop/FetchOrders", {
  args: { request: Schema.Number },
  success: Message
}) {
  static readonly layer = this.toLayer(({ request }) =>
    settle(
      () => fetchOrders(),
      (orders) => Message.SucceededFetchOrders({ request, orders }),
      (message) => Message.FailedFetchOrders({ request, message })
    ))
}

class FetchOrder extends Command.Service<FetchOrder>()("shop/FetchOrder", {
  args: { request: Schema.Number, id: Schema.Number },
  success: Message
}) {
  static readonly layer = this.toLayer(({ request, id }) =>
    settle(
      () => fetchOrder(id),
      ({ lines }) => Message.SucceededFetchOrder({ request, lines }),
      (message) => Message.FailedFetchOrder({ request, message })
    ))
}

class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { seq: Schema.Number, id: Schema.Number },
  success: Message
}) {
  static readonly layer = this.toLayer(({ seq, id }) =>
    settle(
      () => cancelOrder(id),
      () => Message.SucceededCancelOrder({ seq, id }),
      (message) => Message.FailedCancelOrder({ seq, id, message })
    ))
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

const START: ModelT = {
  n: 1,
  page: "shop",
  cart: CartState.Loading(),
  ops: [],
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  orderStatus: null,
  orderError: null,
  shop: { aisle: "fruit", request: 1, products: ProductsState.Loading() },
  orders: {
    request: 0,
    list: OrdersState.Loading(),
    cancelling: [],
    selected: null,
    cancelError: null,
    reorderError: null
  }
}

export const App = Html.component({
  name: "CornerShop",
  model: Model,
  message: Message
}).make({
  init: ($) =>
    $.set(START).run(
      FetchCart.make({}),
      FetchProducts.make({ request: START.shop.request, aisle: "fruit" })
    ),

  update: {
    ClickedTab: ($, { page }) => {
      const m = $.model
      if (page === m.page) return m
      const n = m.n + 1
      if (page === "shop") {
        return $.set({
          ...m,
          n,
          page,
          shop: { aisle: "fruit", request: n, products: ProductsState.Loading() }
        }).run(FetchProducts.make({ request: n, aisle: "fruit" }))
      }
      if (page === "orders") {
        return $.set({
          ...m,
          n,
          page,
          orders: {
            request: n,
            list: OrdersState.Loading(),
            cancelling: [],
            selected: null,
            cancelError: null,
            reorderError: null
          }
        }).run(FetchOrders.make({ request: n }))
      }
      return { ...m, page }
    },

    // Cart
    SucceededFetchCart: ($, { cart }) => ({ ...$.model, cart: CartState.Loaded({ server: cart }) }),
    FailedFetchCart: ($, { message }) => ({ ...$.model, cart: CartState.Failed({ message }) }),
    ClickedRetryCart: ($) => {
      const m = $.model
      if (m.cart._tag !== "Failed") return m
      return $.set({ ...m, cart: CartState.Loading() }).run(FetchCart.make({}))
    },

    // Shop
    ClickedAisle: ($, { aisle }) => {
      const m = $.model
      if (aisle === m.shop.aisle) return m
      const n = m.n + 1
      return $.set({
        ...m,
        n,
        shop: { aisle, request: n, products: ProductsState.Loading() }
      }).run(FetchProducts.make({ request: n, aisle }))
    },
    SucceededFetchProducts: ($, { request, products }) => {
      const m = $.model
      if (request !== m.shop.request) return m
      return { ...m, shop: { ...m.shop, products: ProductsState.Loaded({ products }) } }
    },
    FailedFetchProducts: ($, { request, message }) => {
      const m = $.model
      if (request !== m.shop.request) return m
      return { ...m, shop: { ...m.shop, products: ProductsState.Failed({ message }) } }
    },
    ClickedRetryProducts: ($) => {
      const m = $.model
      if (m.shop.products._tag !== "Failed") return m
      const n = m.n + 1
      return $.set({
        ...m,
        n,
        shop: { ...m.shop, request: n, products: ProductsState.Loading() }
      }).run(FetchProducts.make({ request: n, aisle: m.shop.aisle }))
    },
    ClickedAdd: ($, { sku, name, price }) => {
      const m = $.model
      const server = serverOf(m)
      if (server === null || !canChange(m)) return m
      const current = shownLines(server.lines, m.ops).find((l) => l.sku === sku)?.qty ?? 0
      const { op, model } = issue(m, (id) =>
        Op.SetQuantity({ id, sku, name, price, qty: current + 1 }))
      return $.set(model).run(ChangeCart.make({ op }))
    },

    // Cart lines
    ClickedPlus: ($, { sku }) => {
      const plan = planLine($.model, sku, (q) => q + 1)
      return plan === null ? $.model : $.set(plan.model).run(ChangeCart.make({ op: plan.op }))
    },
    ClickedMinus: ($, { sku }) => {
      const plan = planLine($.model, sku, (q) => q - 1)
      return plan === null ? $.model : $.set(plan.model).run(ChangeCart.make({ op: plan.op }))
    },
    ClickedRemove: ($, { sku }) => {
      const plan = planLine($.model, sku, () => 0)
      return plan === null ? $.model : $.set(plan.model).run(ChangeCart.make({ op: plan.op }))
    },
    SucceededChangeCart: ($, { id, cart }) => {
      const m = $.model
      const op = m.ops.find((o) => o.id === id)
      if (op === undefined) return m
      const ops = m.ops.filter((o) => o.id !== id)
      const base: ModelT = { ...m, ops, cart: CartState.Loaded({ server: cart }) }
      switch (op._tag) {
        case "SetQuantity":
          return {
            ...base,
            changeError: base.changeError !== null && id > base.changeError.id ? null : base.changeError
          }
        case "ApplyPromo":
          return {
            ...base,
            promoInput: base.promoInput.trim() === op.code ? "" : base.promoInput,
            promoError: base.promoError !== null && id > base.promoError.id ? null : base.promoError
          }
        case "RemovePromo":
          return {
            ...base,
            promoError: base.promoError !== null && id > base.promoError.id ? null : base.promoError
          }
        case "Reorder":
          return {
            ...base,
            orders: {
              ...base.orders,
              reorderError: base.orders.reorderError !== null && id > base.orders.reorderError.id
                ? null
                : base.orders.reorderError
            }
          }
      }
    },
    FailedChangeCart: ($, { id, message }) => {
      const m = $.model
      const op = m.ops.find((o) => o.id === id)
      if (op === undefined) return m
      const base: ModelT = { ...m, ops: m.ops.filter((o) => o.id !== id) }
      switch (op._tag) {
        case "SetQuantity":
          return { ...base, changeError: { id, message } }
        case "ApplyPromo":
        case "RemovePromo":
          return { ...base, promoError: { id, message } }
        case "Reorder":
          return { ...base, orders: { ...base.orders, reorderError: { id, message } } }
      }
    },

    // Promo
    UpdatedPromoInput: ($, { code }) => ({ ...$.model, promoInput: code }),
    ClickedApplyPromo: ($) => {
      const m = $.model
      const code = m.promoInput.trim()
      if (code === "" || !canChange(m)) return m
      const { op, model } = issue(m, (id) => Op.ApplyPromo({ id, code }))
      return $.set(model).run(ChangeCart.make({ op }))
    },
    ClickedRemovePromo: ($) => {
      const m = $.model
      const server = serverOf(m)
      if (server === null || server.promo === null || lastPromoOp(m.ops) !== undefined || !canChange(m)) {
        return m
      }
      const { op, model } = issue(m, (id) => Op.RemovePromo({ id }))
      return $.set(model).run(ChangeCart.make({ op }))
    },

    // Placing the order
    ClickedPlaceOrder: ($) => {
      const m = $.model
      const server = serverOf(m)
      if (server === null || server.lines.length === 0 || m.ops.length > 0 || !canChange(m)) return m
      const seq = m.n + 1
      return $.set({ ...m, n: seq, placing: true, orderStatus: "placing order…" })
        .run(PlaceOrder.make({ seq }))
    },
    SucceededPlaceOrder: ($, { seq, id, total }) => {
      const m = $.model
      return {
        ...m,
        placing: false,
        cart: CartState.Loaded({ server: EMPTY_CART }),
        orderStatus: `order #${id} placed · ${usd(total)}`,
        orderError: m.orderError !== null && seq > m.orderError.id ? null : m.orderError
      }
    },
    FailedPlaceOrder: ($, { seq, message }) => ({
      ...$.model,
      placing: false,
      orderStatus: null,
      orderError: { id: seq, message }
    }),

    // Orders
    SucceededFetchOrders: ($, { request, orders }) => {
      const m = $.model
      if (request !== m.orders.request) return m
      return { ...m, orders: { ...m.orders, list: OrdersState.Loaded({ orders }) } }
    },
    FailedFetchOrders: ($, { request, message }) => {
      const m = $.model
      if (request !== m.orders.request) return m
      return { ...m, orders: { ...m.orders, list: OrdersState.Failed({ message }) } }
    },
    ClickedOrder: ($, { id }) => {
      const m = $.model
      if (m.orders.selected !== null && m.orders.selected.id === id) return m
      const n = m.n + 1
      return $.set({
        ...m,
        n,
        orders: {
          ...m.orders,
          request: m.orders.request,
          selected: { id, request: n, detail: DetailState.Loading() },
          cancelError: null,
          reorderError: null
        }
      }).run(FetchOrder.make({ request: n, id }))
    },
    SucceededFetchOrder: ($, { request, lines }) => {
      const m = $.model
      if (m.orders.selected === null || m.orders.selected.request !== request) return m
      return {
        ...m,
        orders: {
          ...m.orders,
          selected: { ...m.orders.selected, detail: DetailState.Loaded({ lines }) }
        }
      }
    },
    FailedFetchOrder: ($, { request, message }) => {
      const m = $.model
      if (m.orders.selected === null || m.orders.selected.request !== request) return m
      return {
        ...m,
        orders: {
          ...m.orders,
          selected: { ...m.orders.selected, detail: DetailState.Failed({ message }) }
        }
      }
    },
    ClickedCancel: ($) => {
      const m = $.model
      const selected = m.orders.selected
      if (selected === null || statusOf(m, selected.id) !== "placed") return m
      const seq = m.n + 1
      return $.set({
        ...m,
        n: seq,
        orders: { ...m.orders, cancelling: [...m.orders.cancelling, selected.id] }
      }).run(CancelOrder.make({ seq, id: selected.id }))
    },
    SucceededCancelOrder: ($, { seq, id }) => {
      const m = $.model
      const list = m.orders.list._tag === "Loaded"
        ? OrdersState.Loaded({
          orders: m.orders.list.orders.map((o) => (o.id === id ? { ...o, status: "cancelled" as const } : o))
        })
        : m.orders.list
      return {
        ...m,
        orders: {
          ...m.orders,
          list,
          cancelling: m.orders.cancelling.filter((x) => x !== id),
          cancelError: m.orders.cancelError !== null && seq > m.orders.cancelError.id
            ? null
            : m.orders.cancelError
        }
      }
    },
    FailedCancelOrder: ($, { seq, id, message }) => {
      const m = $.model
      return {
        ...m,
        orders: {
          ...m.orders,
          cancelling: m.orders.cancelling.filter((x) => x !== id),
          cancelError: { id: seq, message }
        }
      }
    },
    ClickedReorder: ($) => {
      const m = $.model
      const selected = m.orders.selected
      if (selected === null || selected.detail._tag !== "Loaded" || !canChange(m)) return m
      const lines = selected.detail.lines
      const orderId = selected.id
      const { op, model } = issue(m, (id) => Op.Reorder({ id, orderId, lines }))
      return $.set(model).run(ChangeCart.make({ op }))
    }
  },

  view: (h, m) => {
    const server = serverOf(m)
    const lines = server === null ? [] : shownLines(server.lines, m.ops)
    const count = lines.reduce((sum, l) => sum + l.qty, 0)
    const ready = canChange(m)
    const pending = m.ops.length > 0
    const promoOp = lastPromoOp(m.ops)

    const tab = (page: "shop" | "cart" | "orders", label: string) =>
      h.button
        .attr("data-testid", `tab-${page}`)
        .on("click", Message.ClickedTab({ page }))
        .children(label)

    const nav = h.nav.children(
      tab("shop", "shop"),
      tab("cart", "cart"),
      tab("orders", "orders"),
      h.span
        .attr("data-testid", "cart-count")
        .children(server === null ? "cart" : `cart (${count})`)
    )

    // The shop page
    const shopPage = () => {
      const products = m.shop.products
      const aisleButtons = AISLES.map((aisle) =>
        h.button
          .attr("data-testid", `aisle-${aisle}`)
          .on("click", Message.ClickedAisle({ aisle }))
          .children(aisle))
      if (products._tag === "Loading") {
        return h.section(
          h.div(aisleButtons),
          h.p.attr("data-testid", "products").children("loading")
        )
      }
      if (products._tag === "Failed") {
        return h.section(
          h.div(aisleButtons),
          h.p.attr("data-testid", "products").children(`error: ${products.message}`),
          h.button
            .attr("data-testid", "retry")
            .on("click", Message.ClickedRetryProducts())
            .children("retry")
        )
      }
      return h.section(
        h.div(aisleButtons),
        h.ul.attr("data-testid", "products").children(
          products.products.map((p) => {
            const qty = lines.find((l) => l.sku === p.sku)?.qty ?? 0
            const text = `${p.name} · ${usd(p.price)} · ${p.stock} left` +
              (qty > 0 ? ` · in cart: ${qty}` : "")
            return h.li.key(p.sku).children(
              h.span.attr("data-testid", "product").children(text),
              h.button
                .attr("data-testid", "add")
                .on("click", Message.ClickedAdd({ sku: p.sku, name: p.name, price: p.price }))
                .disabled(!ready || qty >= p.stock)
                .children("add")
            )
          })
        )
      )
    }

    // The cart page
    const cartPage = () => {
      if (m.cart._tag === "Loading") {
        return h.p.attr("data-testid", "cart-status").children("loading cart")
      }
      if (m.cart._tag === "Failed") {
        return h.section(
          h.p.attr("data-testid", "cart-status").children(`cart error: ${m.cart.message}`),
          h.button
            .attr("data-testid", "retry-cart")
            .on("click", Message.ClickedRetryCart())
            .children("retry")
        )
      }
      const s = m.cart.server
      const promoApplied = promoOp === undefined && s.promo !== null
      const promoText = promoOp !== undefined
        ? (promoOp._tag === "ApplyPromo" ? `applying ${promoOp.code}…` : "no promo")
        : (s.promo !== null ? `promo ${s.promo}` : "no promo")
      const canPlace = ready && s.lines.length > 0 && !pending
      return h.section(
        lines.length === 0
          ? h.p.attr("data-testid", "empty").children("your cart is empty")
          : h.ul.children(
            lines.map((l) =>
              h.li.key(l.sku).children(
                h.span.attr("data-testid", "line").children(
                  `${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`
                ),
                h.button
                  .attr("data-testid", "minus")
                  .on("click", Message.ClickedMinus({ sku: l.sku }))
                  .disabled(!ready)
                  .children("minus"),
                h.button
                  .attr("data-testid", "plus")
                  .on("click", Message.ClickedPlus({ sku: l.sku }))
                  .disabled(!ready)
                  .children("plus"),
                h.button
                  .attr("data-testid", "remove")
                  .on("click", Message.ClickedRemove({ sku: l.sku }))
                  .disabled(!ready)
                  .children("remove")
              )
            )
          ),
        h.div(
          h.p.attr("data-testid", "subtotal").children(
            pending ? "subtotal updating…" : `subtotal ${usd(s.subtotal)}`
          ),
          promoApplied && s.discount !== 0
            ? h.p.attr("data-testid", "discount").children(
              pending ? "discount updating…" : `discount -${usd(s.discount)}`
            )
            : null,
          h.p.attr("data-testid", "delivery").children(
            pending ? "delivery updating…" : `delivery ${usd(s.delivery)}`
          ),
          h.p.attr("data-testid", "total").children(
            pending ? "total updating…" : `total ${usd(s.total)}`
          )
        ),
        h.div(
          h.p.attr("data-testid", "promo").children(promoText),
          promoApplied
            ? h.button
              .attr("data-testid", "remove-promo")
              .on("click", Message.ClickedRemovePromo())
              .disabled(!ready)
              .children("remove promo")
            : null,
          h.input
            .attr("data-testid", "promo-input")
            .value(m.promoInput)
            .on("input", ({ value }) => Message.UpdatedPromoInput({ code: value })),
          h.button
            .attr("data-testid", "apply")
            .on("click", Message.ClickedApplyPromo())
            .disabled(!ready || m.promoInput.trim() === "")
            .children("apply"),
          m.promoError !== null
            ? h.p.attr("data-testid", "promo-error").children(`promo error: ${m.promoError.message}`)
            : null
        ),
        h.div(
          h.button
            .attr("data-testid", "place-order")
            .on("click", Message.ClickedPlaceOrder())
            .disabled(!canPlace)
            .children("place order"),
          h.p.attr("data-testid", "order-status").children(m.orderStatus ?? ""),
          m.orderError !== null
            ? h.p.attr("data-testid", "order-error").children(`order error: ${m.orderError.message}`)
            : null
        )
      )
    }

    // The orders page
    const ordersPage = () => {
      const o = m.orders
      const list = o.list._tag === "Loaded"
        ? h.ul.children(
          o.list.orders.map((order) =>
            h.li.key(String(order.id)).children(
              h.button
                .attr("data-testid", "order")
                .on("click", Message.ClickedOrder({ id: order.id }))
                .children(
                  `#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(m, order.id)}`
                )
            )
          )
        )
        : o.list._tag === "Loading"
        ? h.p.attr("data-testid", "orders").children("loading orders")
        : h.p.attr("data-testid", "orders").children(`orders error: ${o.list.message}`)

      const sel = o.selected
      const detail = sel === null
        ? h.p.attr("data-testid", "order-detail").children("select an order")
        : h.section.attr("data-testid", "order-detail").children(
          h.p.children(`order #${sel.id} · ${statusOf(m, sel.id)}`),
          sel.detail._tag === "Loading"
            ? h.p.children("loading order")
            : sel.detail._tag === "Failed"
            ? h.p.children(`order error: ${sel.detail.message}`)
            : h.div(
              h.ul.children(
                sel.detail.lines.map((l) =>
                  h.li.key(l.sku).children(
                    h.span.attr("data-testid", "order-line").children(`${l.name} × ${l.qty}`)
                  )
                )
              ),
              h.button
                .attr("data-testid", "reorder")
                .on("click", Message.ClickedReorder())
                .disabled(!ready)
                .children("reorder")
            ),
          statusOf(m, sel.id) === "placed"
            ? h.button
              .attr("data-testid", "cancel")
              .on("click", Message.ClickedCancel())
              .children("cancel")
            : null,
          o.cancelError !== null
            ? h.p.attr("data-testid", "cancel-error").children(`cancel error: ${o.cancelError.message}`)
            : null,
          o.reorderError !== null
            ? h.p.attr("data-testid", "reorder-error").children(`reorder error: ${o.reorderError.message}`)
            : null
        )

      return h.section(list, detail)
    }

    const page = m.page === "shop" ? shopPage() : m.page === "cart" ? cartPage() : ordersPage()
    const changeError = m.changeError !== null
      ? h.p.attr("data-testid", "change-error").children(`change error: ${m.changeError.message}`)
      : null
    return h.main(nav, changeError, page)
  }
}).pipe(
  Component.provide(
    Layer.mergeAll(
      FetchCart.layer,
      FetchProducts.layer,
      ChangeCart.layer,
      PlaceOrder.layer,
      FetchOrders.layer,
      FetchOrder.layer,
      CancelOrder.layer
    )
  )
)

/** a plus, minus or remove on a cart line: `next` gives the new quantity from the shown one */
function planLine(m: ModelT, sku: string, next: (qty: number) => number) {
  const server = serverOf(m)
  if (server === null || !canChange(m)) return null
  const line = shownLines(server.lines, m.ops).find((l) => l.sku === sku)
  if (line === undefined) return null
  const qty = Math.max(0, next(line.qty))
  return issue(m, (id) => Op.SetQuantity({ id, sku, name: line.name, price: line.price, qty }))
}
