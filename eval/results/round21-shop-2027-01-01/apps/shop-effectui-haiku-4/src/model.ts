// The app's Schemas, its messages and the pure rules that turn the server's last
// answer plus the changes still waiting for it into what the pages show.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"

export const Tab = Schema.Literals(["shop", "cart", "orders"])
export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type

export const Product = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  stock: Schema.Number
})
export type Product = typeof Product.Type

export const Line = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  qty: Schema.Number
})
export type Line = typeof Line.Type

export const Cart = Schema.Struct({
  lines: Schema.Array(Line),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})
export type Cart = typeof Cart.Type

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: Schema.Literals(["placed", "cancelled"])
})
export type Order = typeof Order.Type

/** A cart write the app has sent and not yet had answered. `id` is its sequence number. */
export const Op = Schema.Union([
  Schema.TaggedStruct("Quantity", {
    id: Schema.Number,
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  }),
  // `code` null takes the promo away.
  Schema.TaggedStruct("Promo", { id: Schema.Number, code: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct("Reorder", {
    id: Schema.Number,
    orderId: Schema.Number,
    lines: Schema.Array(Line)
  })
])
export type Op = typeof Op.Type

/** A cancel that is in the air: `id` is the op's sequence number, `orderId` the order. */
export const Cancel = Schema.Struct({ id: Schema.Number, orderId: Schema.Number })

/** An error shown for a change: `seq` is when it was declined. */
export const Failure = Schema.Struct({ message: Schema.String, seq: Schema.Number })
export const OrderFailure = Schema.Struct({
  orderId: Schema.Number,
  message: Schema.String,
  seq: Schema.Number
})

const Loading = Schema.Literals(["loading", "failed", "ready"])

export const Model = Schema.Struct({
  tab: Tab,
  /** the last sequence number handed out: to ops, errors and requests */
  seq: Schema.Number,

  // The cart, which belongs to the whole app.
  cartState: Loading,
  cartError: Schema.NullOr(Schema.String),
  cart: Schema.NullOr(Cart),
  ops: Schema.Array(Op),
  changeError: Schema.NullOr(Failure),
  promoDraft: Schema.String,
  promoError: Schema.NullOr(Failure),
  placing: Schema.Boolean,
  orderStatus: Schema.NullOr(Schema.String),
  orderError: Schema.NullOr(Failure),

  // The shop page: reset each time it opens.
  aisle: Aisle,
  productsState: Loading,
  productsRequest: Schema.Number,
  products: Schema.Array(Product),
  productsError: Schema.NullOr(Schema.String),

  // The orders page: reset each time it opens.
  ordersState: Loading,
  ordersRequest: Schema.Number,
  orders: Schema.Array(Order),
  ordersError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  detailState: Schema.Literals(["idle", "loading", "failed", "ready"]),
  detailLines: Schema.Array(Line),
  detailError: Schema.NullOr(Schema.String),
  cancels: Schema.Array(Cancel),
  cancelError: Schema.NullOr(OrderFailure),
  reorderError: Schema.NullOr(OrderFailure)
})
export type Model = typeof Model.Type

export const Msg = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  ClickedAisle: { aisle: Aisle },
  ClickedRetryProducts: {},
  LoadedProducts: { request: Schema.Number, products: Schema.Array(Product) },
  FailedLoadProducts: { request: Schema.Number, reason: Schema.String },
  ClickedQuantity: {
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  UpdatedPromoDraft: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},
  ClickedRetryCart: {},
  LoadedCart: { cart: Cart },
  FailedLoadCart: { reason: Schema.String },
  AnsweredChange: { op: Schema.Number, cart: Cart },
  DeclinedChange: { op: Schema.Number, reason: Schema.String },
  PlacedOrder: { op: Schema.Number, id: Schema.Number, total: Schema.Number },
  DeclinedPlace: { op: Schema.Number, reason: Schema.String },
  LoadedOrders: { request: Schema.Number, orders: Schema.Array(Order) },
  FailedLoadOrders: { request: Schema.Number, reason: Schema.String },
  ClickedSelectOrder: { id: Schema.Number },
  LoadedOrder: { id: Schema.Number, lines: Schema.Array(Line) },
  FailedLoadOrder: { id: Schema.Number, reason: Schema.String },
  ClickedCancel: {},
  AnsweredCancel: { op: Schema.Number, id: Schema.Number },
  DeclinedCancel: { op: Schema.Number, id: Schema.Number, reason: Schema.String },
  ClickedReorder: {}
})

export const EMPTY_CART: Cart = {
  lines: [],
  promo: null,
  subtotal: 0,
  discount: 0,
  delivery: 0,
  total: 0
}

/** An amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** The cart may be changed: it has loaded and no order is being placed. */
export const canChange = (m: Model) => m.cartState === "ready" && !m.placing

const setLine = (
  lines: ReadonlyArray<Line>,
  sku: string,
  name: string,
  price: number,
  qty: number
): ReadonlyArray<Line> => {
  const at = lines.findIndex((l) => l.sku === sku)
  if (qty <= 0) return lines.filter((l) => l.sku !== sku)
  if (at < 0) return [...lines, { sku, name, price, qty }]
  return lines.map((l, i) => i === at ? { ...l, qty } : l)
}

/** The cart's lines with every pending quantity and reorder applied, in the order they were sent. */
const foldLines = (base: ReadonlyArray<Line>, ops: ReadonlyArray<Op>): ReadonlyArray<Line> =>
  ops.reduce<ReadonlyArray<Line>>((lines, op) => {
    switch (op._tag) {
      case "Quantity":
        return setLine(lines, op.sku, op.name, op.price, op.qty)
      case "Promo":
        return lines
      case "Reorder":
        return op.lines.reduce<ReadonlyArray<Line>>((acc, l) => {
          const now = acc.find((x) => x.sku === l.sku)
          return setLine(acc, l.sku, l.name, l.price, (now?.qty ?? 0) + l.qty)
        }, lines)
    }
  }, base)

/**
 * What the cart shows: the server's last answer with the changes still in the air on
 * top. `pendingPromo` is the last promo change still in the air, if any.
 */
export const shown = (m: Model) => {
  const base = m.cart
  const lines = base ? foldLines(base.lines, m.ops) : []
  let pendingPromo: { readonly code: string | null } | undefined = undefined
  for (const op of m.ops) if (op._tag === "Promo") pendingPromo = { code: op.code }
  const promo = pendingPromo ? pendingPromo.code : base ? base.promo : null
  return {
    lines,
    promo,
    pendingPromo,
    pending: m.ops.length > 0,
    count: lines.reduce((n, l) => n + l.qty, 0),
    qtyOf: (sku: string) => lines.find((l) => l.sku === sku)?.qty ?? 0
  }
}
