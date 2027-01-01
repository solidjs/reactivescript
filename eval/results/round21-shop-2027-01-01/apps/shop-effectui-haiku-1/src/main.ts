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

const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
const Page = Schema.Literals(["shop", "cart", "orders"])
const Status = Schema.Literals(["loading", "loaded", "failed"])
const OrderStatus = Schema.Literals(["placed", "cancelled"])

const Line = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  qty: Schema.Number
})

const Cart = Schema.Struct({
  lines: Schema.Array(Line),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})

const Product = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  stock: Schema.Number
})

const OrderRow = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: OrderStatus
})

// A declined change's error. `after` is the id counter when it was declined:
// only an operation issued from then on (id >= after) clears it.
const ErrorNote = Schema.Struct({
  message: Schema.String,
  after: Schema.Number
})

// Cart writes the app has sent and not yet had answered. They are overlaid on
// the server's last cart, so the screen shows them at once.
const Pending = UiSchema.TaggedEnum({
  SetQty: {
    id: Schema.Number,
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  AddLines: {
    id: Schema.Number,
    orderId: Schema.Number,
    lines: Schema.Array(Line)
  },
  ApplyPromo: { id: Schema.Number, code: Schema.String },
  RemovePromo: { id: Schema.Number }
})

const PendingCancel = Schema.Struct({
  id: Schema.Number,
  orderId: Schema.Number
})

const ActionError = Schema.Struct({
  orderId: Schema.Number,
  message: Schema.String,
  after: Schema.Number
})

const Products = Schema.Struct({
  aisle: Aisle,
  load: Schema.Number,
  status: Status,
  reason: Schema.String,
  list: Schema.Array(Product)
})

const Orders = Schema.Struct({
  load: Schema.Number,
  status: Status,
  reason: Schema.String,
  list: Schema.Array(OrderRow)
})

const Detail = Schema.Struct({
  load: Schema.Number,
  status: Status,
  reason: Schema.String,
  lines: Schema.Array(Line)
})

// ---------------------------------------------------------------------------
// Messages. Commands answer with these too.

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },

  ClickedRetryCart: {},
  SucceededLoadCart: { cart: Cart },
  FailedLoadCart: { reason: Schema.String },

  ClickedAisle: { aisle: Aisle },
  ClickedRetryProducts: {},
  SucceededLoadProducts: { id: Schema.Number, products: Schema.Array(Product) },
  FailedLoadProducts: { id: Schema.Number, reason: Schema.String },
  ClickedAddProduct: { sku: Schema.String },

  ClickedStepLine: { sku: Schema.String, by: Schema.Number },
  ClickedRemoveLine: { sku: Schema.String },
  UpdatedPromoDraft: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},

  AcceptedCartChange: { id: Schema.Number, cart: Cart },
  DeclinedCartChange: { id: Schema.Number, reason: Schema.String },
  AcceptedOrder: { id: Schema.Number, orderId: Schema.Number, total: Schema.Number },
  DeclinedOrder: { id: Schema.Number, reason: Schema.String },

  SucceededLoadOrders: { id: Schema.Number, orders: Schema.Array(OrderRow) },
  FailedLoadOrders: { id: Schema.Number, reason: Schema.String },
  ClickedOrder: { id: Schema.Number },
  SucceededLoadOrder: { id: Schema.Number, lines: Schema.Array(Line) },
  FailedLoadOrder: { id: Schema.Number, reason: Schema.String },
  ClickedCancel: {},
  ClickedReorder: {},
  AcceptedCancel: { id: Schema.Number, orderId: Schema.Number },
  DeclinedCancel: { id: Schema.Number, orderId: Schema.Number, reason: Schema.String }
})

type Msg = typeof AppMessage.Type

// ---------------------------------------------------------------------------
// Commands. Each runs the API call and maps the answer to a message, so a
// failure is a message and never a defect.

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const answer = <A>(
  run: () => Promise<A>,
  onOk: (value: A) => Msg,
  onFailure: (reason: string) => Msg
): Effect.Effect<Msg> => Effect.tryPromise({ try: run, catch: reasonOf }).pipe(Effect.match({ onSuccess: onOk, onFailure }))

class LoadCart extends Command.Service<LoadCart>()("corner-shop/LoadCart", {
  success: AppMessage
}) {
  static readonly layer = this.toLayer(() =>
    answer(
      () => fetchCart(),
      (cart) => AppMessage.SucceededLoadCart({ cart }),
      (reason) => AppMessage.FailedLoadCart({ reason })
    )
  )
}

class LoadProducts extends Command.Service<LoadProducts>()("corner-shop/LoadProducts", {
  args: { id: Schema.Number, aisle: Aisle },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, aisle }) =>
    answer(
      () => fetchProducts(aisle),
      (products) => AppMessage.SucceededLoadProducts({ id, products }),
      (reason) => AppMessage.FailedLoadProducts({ id, reason })
    )
  )
}

class LoadOrders extends Command.Service<LoadOrders>()("corner-shop/LoadOrders", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    answer(
      () => fetchOrders(),
      (orders) => AppMessage.SucceededLoadOrders({ id, orders }),
      (reason) => AppMessage.FailedLoadOrders({ id, reason })
    )
  )
}

class LoadOrder extends Command.Service<LoadOrder>()("corner-shop/LoadOrder", {
  args: { id: Schema.Number, orderId: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, orderId }) =>
    answer(
      () => fetchOrder(orderId),
      (order) => AppMessage.SucceededLoadOrder({ id, lines: order.lines }),
      (reason) => AppMessage.FailedLoadOrder({ id, reason })
    )
  )
}

class SetQuantity extends Command.Service<SetQuantity>()("corner-shop/SetQuantity", {
  args: { id: Schema.Number, sku: Schema.String, qty: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, sku, qty }) =>
    answer(
      () => setQuantity(sku, qty),
      (cart) => AppMessage.AcceptedCartChange({ id, cart }),
      (reason) => AppMessage.DeclinedCartChange({ id, reason })
    )
  )
}

class ApplyPromo extends Command.Service<ApplyPromo>()("corner-shop/ApplyPromo", {
  args: { id: Schema.Number, code: Schema.String },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, code }) =>
    answer(
      () => applyPromo(code),
      (cart) => AppMessage.AcceptedCartChange({ id, cart }),
      (reason) => AppMessage.DeclinedCartChange({ id, reason })
    )
  )
}

class RemovePromo extends Command.Service<RemovePromo>()("corner-shop/RemovePromo", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    answer(
      () => removePromo(),
      (cart) => AppMessage.AcceptedCartChange({ id, cart }),
      (reason) => AppMessage.DeclinedCartChange({ id, reason })
    )
  )
}

class Reorder extends Command.Service<Reorder>()("corner-shop/Reorder", {
  args: { id: Schema.Number, orderId: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, orderId }) =>
    answer(
      () => reorder(orderId),
      (cart) => AppMessage.AcceptedCartChange({ id, cart }),
      (reason) => AppMessage.DeclinedCartChange({ id, reason })
    )
  )
}

class PlaceOrder extends Command.Service<PlaceOrder>()("corner-shop/PlaceOrder", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    answer(
      () => placeOrder(),
      (placed) => AppMessage.AcceptedOrder({ id, orderId: placed.id, total: placed.total }),
      (reason) => AppMessage.DeclinedOrder({ id, reason })
    )
  )
}

class CancelOrder extends Command.Service<CancelOrder>()("corner-shop/CancelOrder", {
  args: { id: Schema.Number, orderId: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, orderId }) =>
    answer(
      () => cancelOrder(orderId),
      () => AppMessage.AcceptedCancel({ id, orderId }),
      (reason) => AppMessage.DeclinedCancel({ id, orderId, reason })
    )
  )
}

// ---------------------------------------------------------------------------
// Model

const AppModel = Schema.Struct({
  page: Page,
  nextId: Schema.Number,

  // The cart belongs to the whole app: `base` is the server's last answer
  // (null until it has loaded), and `pending` are the writes still in the air.
  cartStatus: Status,
  cartReason: Schema.String,
  base: Schema.NullOr(Cart),
  pending: Schema.Array(Pending),
  changeError: Schema.NullOr(ErrorNote),
  promoDraft: Schema.String,
  promoError: Schema.NullOr(ErrorNote),
  placing: Schema.NullOr(Schema.Number),
  orderStatus: Schema.String,
  orderError: Schema.NullOr(ErrorNote),

  // The shop and orders pages. Leaving one and coming back resets it.
  products: Products,
  orders: Orders,
  selected: Schema.NullOr(Schema.Number),
  detail: Detail,
  cancels: Schema.Array(PendingCancel),
  actionError: Schema.NullOr(ActionError)
})

type Model = typeof AppModel.Type
type Op = typeof Pending.Type
type CartT = typeof Cart.Type
type LineT = typeof Line.Type
type OrderRowT = typeof OrderRow.Type

const EMPTY_CART: CartT = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }
const NO_DETAIL: typeof Detail.Type = { load: 0, status: "loaded", reason: "", lines: [] }

/** an amount in cents as the brief writes it: `$4.50` */
const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** The cart as the screen shows it: the server's cart with the writes in the air laid over it. */
interface ShownCart {
  readonly lines: ReadonlyArray<LineT>
  readonly settled: boolean
  readonly promoText: string
  readonly promoApplied: string | null
  readonly base: CartT
}

const showCart = (base: CartT, pending: ReadonlyArray<Op>): ShownCart => {
  const lines: Array<LineT> = base.lines.map((line) => ({ ...line }))
  let promoText = base.promo === null ? "no promo" : `promo ${base.promo}`
  let promoApplied: string | null = base.promo
  for (const op of pending) {
    switch (op._tag) {
      case "SetQty": {
        const i = lines.findIndex((line) => line.sku === op.sku)
        if (op.qty <= 0) {
          if (i >= 0) lines.splice(i, 1)
        } else if (i >= 0) {
          lines[i] = { ...lines[i]!, qty: op.qty }
        } else {
          lines.push({ sku: op.sku, name: op.name, price: op.price, qty: op.qty })
        }
        break
      }
      case "AddLines":
        for (const added of op.lines) {
          const i = lines.findIndex((line) => line.sku === added.sku)
          if (i >= 0) lines[i] = { ...lines[i]!, qty: lines[i]!.qty + added.qty }
          else lines.push({ ...added })
        }
        break
      case "ApplyPromo":
        promoText = `applying ${op.code}…`
        promoApplied = null
        break
      case "RemovePromo":
        promoText = "no promo"
        promoApplied = null
        break
    }
  }
  return { lines, settled: pending.length === 0, promoText, promoApplied, base }
}

const shownOf = (m: Model): ShownCart | null => m.base === null ? null : showCart(m.base, m.pending)
const qtyOf = (lines: ReadonlyArray<LineT>, sku: string): number => lines.find((line) => line.sku === sku)?.qty ?? 0
const canChange = (m: Model): boolean => m.base !== null && m.placing === null

/** an order's status as the screen shows it: a cancel in the air already reads cancelled */
const statusOf = (m: Model, orderId: number): "placed" | "cancelled" => {
  if (m.cancels.some((c) => c.orderId === orderId)) return "cancelled"
  return m.orders.list.find((o) => o.id === orderId)?.status ?? "placed"
}

// Each write takes the next id, records the write as pending, and returns the
// Command that sends it. The id ties the answer back to the pending write.

const writeQty = (m: Model, sku: string, name: string, price: number, qty: number) => {
  const id = m.nextId
  return {
    model: { ...m, nextId: id + 1, pending: [...m.pending, Pending.SetQty({ id, sku, name, price, qty })] },
    command: SetQuantity.make({ id, sku, qty })
  }
}

const writeApplyPromo = (m: Model, code: string) => {
  const id = m.nextId
  return {
    model: { ...m, nextId: id + 1, pending: [...m.pending, Pending.ApplyPromo({ id, code })] },
    command: ApplyPromo.make({ id, code })
  }
}

const writeRemovePromo = (m: Model) => {
  const id = m.nextId
  return {
    model: { ...m, nextId: id + 1, pending: [...m.pending, Pending.RemovePromo({ id })] },
    command: RemovePromo.make({ id })
  }
}

const writeReorder = (m: Model, orderId: number, lines: ReadonlyArray<LineT>) => {
  const id = m.nextId
  const added = lines.map((line) => ({ sku: line.sku, name: line.name, price: line.price, qty: line.qty }))
  return {
    model: { ...m, nextId: id + 1, pending: [...m.pending, Pending.AddLines({ id, orderId, lines: added })] },
    command: Reorder.make({ id, orderId })
  }
}

const writePlaceOrder = (m: Model) => {
  const id = m.nextId
  return {
    model: { ...m, nextId: id + 1, placing: id, orderStatus: "" },
    command: PlaceOrder.make({ id })
  }
}

const writeCancel = (m: Model, orderId: number) => {
  const id = m.nextId
  return {
    model: { ...m, nextId: id + 1, cancels: [...m.cancels, { id, orderId }] },
    command: CancelOrder.make({ id, orderId })
  }
}

// ---------------------------------------------------------------------------
// Views. The pages are plain functions of `h`: they hold no state of their own.

type H = Html.H<Msg>

const tab = (h: H, page: typeof Page.Type, label: string) =>
  h.button.attr("data-testid", `tab-${page}`).on("click", AppMessage.ClickedTab({ page })).children(label)

const aisleButton = (h: H, aisle: typeof Aisle.Type, label: string) =>
  h.button.attr("data-testid", `aisle-${aisle}`).on("click", AppMessage.ClickedAisle({ aisle })).children(label)

const shopPage = (h: H, m: Model) => {
  const shown = shownOf(m)
  const writable = shown !== null && m.placing === null
  const p = m.products
  return h.section(
    h.div(
      aisleButton(h, "fruit", "Fruit"),
      aisleButton(h, "bakery", "Bakery"),
      aisleButton(h, "dairy", "Dairy")
    ),
    h.div.attr("data-testid", "products").children(
      p.status === "loading" ? "loading" : null,
      p.status === "failed"
        ? [
          h.p(`error: ${p.reason}`),
          h.button.attr("data-testid", "retry").on("click", AppMessage.ClickedRetryProducts()).children("retry")
        ]
        : null,
      p.status === "loaded"
        ? h.ul(p.list.map((product) => {
          const qty = qtyOf(shown?.lines ?? [], product.sku)
          return h.li.key(product.sku).children(
            h.span.attr("data-testid", "product").children(
              `${product.name} · ${usd(product.price)} · ${product.stock} left` +
                (qty > 0 ? ` · in cart: ${qty}` : "")
            ),
            h.button.attr("data-testid", "add")
              .disabled(!writable || qty >= product.stock)
              .on("click", AppMessage.ClickedAddProduct({ sku: product.sku }))
              .children("add")
          )
        }))
        : null
    )
  )
}

const cartPage = (h: H, m: Model) => {
  if (m.base === null) {
    return m.cartStatus === "failed"
      ? h.div(
        h.p.attr("data-testid", "cart-status").children(`cart error: ${m.cartReason}`),
        h.button.attr("data-testid", "retry-cart").on("click", AppMessage.ClickedRetryCart()).children("retry")
      )
      : h.p.attr("data-testid", "cart-status").children("loading cart")
  }
  const shown = showCart(m.base, m.pending)
  const writable = m.placing === null
  const placeable = writable && shown.settled && shown.lines.length > 0
  const amount = (value: number): string | null => shown.settled ? usd(value) : null
  return h.div(
    shown.lines.length === 0
      ? h.p.attr("data-testid", "empty").children("your cart is empty")
      : h.ul(shown.lines.map((line) =>
        h.li.key(line.sku).children(
          h.span.attr("data-testid", "line").children(
            `${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`
          ),
          h.button.attr("data-testid", "minus").disabled(!writable)
            .on("click", AppMessage.ClickedStepLine({ sku: line.sku, by: -1 })).children("−"),
          h.button.attr("data-testid", "plus").disabled(!writable)
            .on("click", AppMessage.ClickedStepLine({ sku: line.sku, by: 1 })).children("+"),
          h.button.attr("data-testid", "remove").disabled(!writable)
            .on("click", AppMessage.ClickedRemoveLine({ sku: line.sku })).children("remove")
        )
      )),
    h.p.attr("data-testid", "subtotal").children(`subtotal ${amount(m.base.subtotal) ?? "updating…"}`),
    shown.promoApplied === null
      ? null
      : h.p.attr("data-testid", "discount").children(
        `discount ${shown.settled ? `-${usd(m.base.discount)}` : "updating…"}`
      ),
    h.p.attr("data-testid", "delivery").children(`delivery ${amount(m.base.delivery) ?? "updating…"}`),
    h.p.attr("data-testid", "total").children(`total ${amount(m.base.total) ?? "updating…"}`),
    h.div(
      h.p.attr("data-testid", "promo").children(shown.promoText),
      shown.promoApplied === null
        ? null
        : h.button.attr("data-testid", "remove-promo").disabled(!writable)
          .on("click", AppMessage.ClickedRemovePromo()).children("remove promo"),
      h.input.attr("data-testid", "promo-input").value(m.promoDraft)
        .on("input", ({ value }) => AppMessage.UpdatedPromoDraft({ code: value })),
      h.button.attr("data-testid", "apply").disabled(!writable)
        .on("click", AppMessage.ClickedApplyPromo()).children("apply"),
      h.p.attr("data-testid", "promo-error").children(m.promoError === null ? null : m.promoError.message)
    ),
    h.div(
      h.button.attr("data-testid", "place-order").disabled(!placeable)
        .on("click", AppMessage.ClickedPlaceOrder()).children("place order"),
      h.p.attr("data-testid", "order-status").children(m.placing !== null ? "placing order…" : m.orderStatus),
      h.p.attr("data-testid", "order-error").children(m.orderError === null ? null : m.orderError.message)
    )
  )
}

const orderRowText = (order: OrderRowT, status: string): string =>
  `#${order.id} · ${order.items} items · ${usd(order.total)} · ${status}`

const ordersPage = (h: H, m: Model) => {
  const o = m.orders
  const writable = canChange(m)
  const selected = m.selected
  const action = m.actionError !== null && m.actionError.orderId === selected ? m.actionError.message : null
  return h.section(
    h.div.attr("data-testid", "orders").children(
      o.status === "loading" ? "loading orders" : null,
      o.status === "failed" ? `orders error: ${o.reason}` : null,
      o.status === "loaded"
        ? h.ul(o.list.map((order) =>
          h.li.key(String(order.id)).children(
            h.button.attr("data-testid", "order")
              .on("click", AppMessage.ClickedOrder({ id: order.id }))
              .children(orderRowText(order, statusOf(m, order.id)))
          )
        ))
        : null
    ),
    h.div.attr("data-testid", "order-detail").children(
      selected === null
        ? "select an order"
        : [
          h.p(`order #${selected} · ${statusOf(m, selected)}`),
          m.detail.status === "loading" ? "loading order" : null,
          m.detail.status === "failed" ? `order error: ${m.detail.reason}` : null,
          m.detail.status === "loaded"
            ? h.ul(m.detail.lines.map((line) =>
              h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
            ))
            : null,
          statusOf(m, selected) === "placed"
            ? h.button.attr("data-testid", "cancel").on("click", AppMessage.ClickedCancel()).children("cancel")
            : null,
          m.detail.status === "loaded"
            ? h.button.attr("data-testid", "reorder").disabled(!writable)
              .on("click", AppMessage.ClickedReorder()).children("reorder")
            : null,
          action === null ? null : h.p.attr("role", "alert").children(action)
        ]
    )
  )
}

// ---------------------------------------------------------------------------
// The app

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: ($) =>
    $.set({
      page: "shop",
      nextId: 2,
      cartStatus: "loading",
      cartReason: "",
      base: null,
      pending: [],
      changeError: null,
      promoDraft: "",
      promoError: null,
      placing: null,
      orderStatus: "",
      orderError: null,
      products: { aisle: "fruit", load: 1, status: "loading", reason: "", list: [] },
      orders: { load: 0, status: "loaded", reason: "", list: [] },
      selected: null,
      detail: NO_DETAIL,
      cancels: [],
      actionError: null
    }).run(LoadCart.make(), LoadProducts.make({ id: 1, aisle: "fruit" })),

  update: {
    ClickedTab: ($, { page }) => {
      const m = $.model
      if (page === m.page) return $.set(m)
      if (page === "shop") {
        const id = m.nextId
        return $.set({
          ...m,
          page,
          nextId: id + 1,
          products: { aisle: "fruit", load: id, status: "loading", reason: "", list: [] }
        }).run(LoadProducts.make({ id, aisle: "fruit" }))
      }
      if (page === "orders") {
        const id = m.nextId
        return $.set({
          ...m,
          page,
          nextId: id + 1,
          orders: { load: id, status: "loading", reason: "", list: [] },
          selected: null,
          detail: NO_DETAIL,
          actionError: null
        }).run(LoadOrders.make({ id }))
      }
      return $.set({ ...m, page })
    },

    ClickedRetryCart: ($) =>
      $.set({ ...$.model, cartStatus: "loading", cartReason: "" }).run(LoadCart.make()),
    SucceededLoadCart: ($, { cart }) =>
      $.set({ ...$.model, cartStatus: "loaded", cartReason: "", base: cart }),
    FailedLoadCart: ($, { reason }) =>
      $.set({ ...$.model, cartStatus: "failed", cartReason: reason }),

    ClickedAisle: ($, { aisle }) => {
      const m = $.model
      if (aisle === m.products.aisle) return $.set(m)
      const id = m.nextId
      return $.set({
        ...m,
        nextId: id + 1,
        products: { aisle, load: id, status: "loading", reason: "", list: [] }
      }).run(LoadProducts.make({ id, aisle }))
    },
    ClickedRetryProducts: ($) => {
      const m = $.model
      const id = m.nextId
      return $.set({
        ...m,
        nextId: id + 1,
        products: { ...m.products, load: id, status: "loading", reason: "", list: [] }
      }).run(LoadProducts.make({ id, aisle: m.products.aisle }))
    },
    SucceededLoadProducts: ($, { id, products }) => {
      const m = $.model
      if (id !== m.products.load) return $.set(m)
      return $.set({ ...m, products: { ...m.products, status: "loaded", reason: "", list: products } })
    },
    FailedLoadProducts: ($, { id, reason }) => {
      const m = $.model
      if (id !== m.products.load) return $.set(m)
      return $.set({ ...m, products: { ...m.products, status: "failed", reason } })
    },

    ClickedAddProduct: ($, { sku }) => {
      const m = $.model
      const product = m.products.list.find((p) => p.sku === sku)
      const shown = shownOf(m)
      if (product === undefined || shown === null || !canChange(m)) return $.set(m)
      const qty = qtyOf(shown.lines, sku) + 1
      if (qty > product.stock) return $.set(m)
      const w = writeQty(m, sku, product.name, product.price, qty)
      return $.set(w.model).run(w.command)
    },
    ClickedStepLine: ($, { sku, by }) => {
      const m = $.model
      const shown = shownOf(m)
      const line = shown?.lines.find((l) => l.sku === sku)
      if (shown === null || line === undefined || !canChange(m)) return $.set(m)
      const w = writeQty(m, sku, line.name, line.price, Math.max(0, line.qty + by))
      return $.set(w.model).run(w.command)
    },
    ClickedRemoveLine: ($, { sku }) => {
      const m = $.model
      const shown = shownOf(m)
      const line = shown?.lines.find((l) => l.sku === sku)
      if (shown === null || line === undefined || !canChange(m)) return $.set(m)
      const w = writeQty(m, sku, line.name, line.price, 0)
      return $.set(w.model).run(w.command)
    },

    UpdatedPromoDraft: ($, { code }) => $.set({ ...$.model, promoDraft: code }),
    ClickedApplyPromo: ($) => {
      const m = $.model
      const code = m.promoDraft.trim()
      if (code === "" || !canChange(m)) return $.set(m)
      const w = writeApplyPromo(m, code)
      return $.set(w.model).run(w.command)
    },
    ClickedRemovePromo: ($) => {
      const m = $.model
      const shown = shownOf(m)
      if (shown === null || shown.promoApplied === null || !canChange(m)) return $.set(m)
      const w = writeRemovePromo(m)
      return $.set(w.model).run(w.command)
    },
    ClickedPlaceOrder: ($) => {
      const m = $.model
      const shown = shownOf(m)
      if (shown === null || !canChange(m) || !shown.settled || shown.lines.length === 0) return $.set(m)
      const w = writePlaceOrder(m)
      return $.set(w.model).run(w.command)
    },

    AcceptedCartChange: ($, { id, cart }) => {
      const m = $.model
      const op = m.pending.find((p) => p.id === id)
      const pending = m.pending.filter((p) => p.id !== id)
      const promoOp = op?._tag === "ApplyPromo" || op?._tag === "RemovePromo"
      return $.set({
        ...m,
        base: cart,
        pending,
        changeError: op?._tag === "SetQty" && m.changeError !== null && id >= m.changeError.after
          ? null
          : m.changeError,
        promoError: promoOp && m.promoError !== null && id >= m.promoError.after ? null : m.promoError,
        promoDraft: op?._tag === "ApplyPromo" && m.promoDraft.trim() === op.code ? "" : m.promoDraft,
        actionError: op?._tag === "AddLines" && m.actionError !== null && id >= m.actionError.after
          ? null
          : m.actionError
      })
    },
    DeclinedCartChange: ($, { id, reason }) => {
      const m = $.model
      const op = m.pending.find((p) => p.id === id)
      const pending = m.pending.filter((p) => p.id !== id)
      let changeError = m.changeError
      let promoError = m.promoError
      let actionError = m.actionError
      if (op?._tag === "SetQty") {
        changeError = { message: `change error: ${reason}`, after: m.nextId }
      } else if (op?._tag === "ApplyPromo" || op?._tag === "RemovePromo") {
        promoError = { message: `promo error: ${reason}`, after: m.nextId }
      } else if (op?._tag === "AddLines") {
        actionError = { orderId: op.orderId, message: `reorder error: ${reason}`, after: m.nextId }
      }
      return $.set({ ...m, pending, changeError, promoError, actionError })
    },
    AcceptedOrder: ($, { id, orderId, total }) => {
      const m = $.model
      return $.set({
        ...m,
        base: EMPTY_CART,
        placing: null,
        orderStatus: `order #${orderId} placed · ${usd(total)}`,
        orderError: m.orderError !== null && id >= m.orderError.after ? null : m.orderError
      })
    },
    DeclinedOrder: ($, { reason }) => {
      const m = $.model
      return $.set({
        ...m,
        placing: null,
        orderStatus: "",
        orderError: { message: `order error: ${reason}`, after: m.nextId }
      })
    },

    SucceededLoadOrders: ($, { id, orders }) => {
      const m = $.model
      if (id !== m.orders.load) return $.set(m)
      return $.set({ ...m, orders: { ...m.orders, status: "loaded", reason: "", list: orders } })
    },
    FailedLoadOrders: ($, { id, reason }) => {
      const m = $.model
      if (id !== m.orders.load) return $.set(m)
      return $.set({ ...m, orders: { ...m.orders, status: "failed", reason } })
    },
    ClickedOrder: ($, { id }) => {
      const m = $.model
      if (id === m.selected) return $.set(m)
      const load = m.nextId
      return $.set({
        ...m,
        nextId: load + 1,
        selected: id,
        detail: { load, status: "loading", reason: "", lines: [] },
        actionError: null
      }).run(LoadOrder.make({ id: load, orderId: id }))
    },
    SucceededLoadOrder: ($, { id, lines }) => {
      const m = $.model
      if (id !== m.detail.load) return $.set(m)
      return $.set({ ...m, detail: { ...m.detail, status: "loaded", reason: "", lines } })
    },
    FailedLoadOrder: ($, { id, reason }) => {
      const m = $.model
      if (id !== m.detail.load) return $.set(m)
      return $.set({ ...m, detail: { ...m.detail, status: "failed", reason } })
    },
    ClickedCancel: ($) => {
      const m = $.model
      const orderId = m.selected
      if (orderId === null || statusOf(m, orderId) !== "placed") return $.set(m)
      const w = writeCancel(m, orderId)
      return $.set(w.model).run(w.command)
    },
    ClickedReorder: ($) => {
      const m = $.model
      const orderId = m.selected
      if (orderId === null || m.detail.status !== "loaded" || !canChange(m)) return $.set(m)
      const w = writeReorder(m, orderId, m.detail.lines)
      return $.set(w.model).run(w.command)
    },
    AcceptedCancel: ($, { id, orderId }) => {
      const m = $.model
      return $.set({
        ...m,
        cancels: m.cancels.filter((c) => c.id !== id),
        orders: {
          ...m.orders,
          list: m.orders.list.map((o) => o.id === orderId ? { ...o, status: "cancelled" as const } : o)
        },
        actionError: m.actionError !== null && id >= m.actionError.after ? null : m.actionError
      })
    },
    DeclinedCancel: ($, { id, orderId, reason }) => {
      const m = $.model
      return $.set({
        ...m,
        cancels: m.cancels.filter((c) => c.id !== id),
        actionError: { orderId, message: `cancel error: ${reason}`, after: m.nextId }
      })
    }
  },

  view: (h, m) =>
    h.div(
      h.nav(
        tab(h, "shop", "Shop"),
        tab(h, "cart", "Cart"),
        tab(h, "orders", "Orders")
      ),
      h.p.attr("data-testid", "cart-count").children(
        m.base === null
          ? "cart"
          : `cart (${showCart(m.base, m.pending).lines.reduce((n, line) => n + line.qty, 0)})`
      ),
      h.p.attr("data-testid", "change-error").children(m.changeError === null ? null : m.changeError.message),
      m.page === "shop"
        ? shopPage(h, m)
        : m.page === "cart"
        ? cartPage(h, m)
        : ordersPage(h, m)
    )
}).pipe(
  Component.provide(
    Layer.mergeAll(
      LoadCart.layer,
      LoadProducts.layer,
      LoadOrders.layer,
      LoadOrder.layer,
      SetQuantity.layer,
      ApplyPromo.layer,
      RemovePromo.layer,
      Reorder.layer,
      PlaceOrder.layer,
      CancelOrder.layer
    )
  )
)
