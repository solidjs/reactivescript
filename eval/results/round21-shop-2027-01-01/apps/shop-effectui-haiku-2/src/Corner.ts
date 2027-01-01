// The corner shop's model, messages, Commands and the cart as the user sees it.
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Aisle, Cart, Line, Order, Product, Shop } from "./Shop"

export const Page = Schema.Literals(["shop", "cart", "orders"])
export type Page = typeof Page.Type

/**
 * A cart change the app has made but the server has not answered yet. They are
 * kept in the order they were made, and the cart on screen is the server's last
 * answer with these applied on top.
 */
export const Op = UiSchema.TaggedEnum({
  Quantity: { id: Schema.Number, sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  Promo: { id: Schema.Number, code: Schema.String },
  RemovePromo: { id: Schema.Number },
  Reorder: { id: Schema.Number, orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type Op = typeof Op.Type

const Products = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  items: Schema.Array(Product),
  error: Schema.NullOr(Schema.String)
})

const Orders = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  items: Schema.Array(Order),
  error: Schema.NullOr(Schema.String)
})

const Detail = Schema.Struct({
  status: Schema.Literals(["idle", "loading", "ready", "failed"]),
  lines: Schema.Array(Line),
  error: Schema.NullOr(Schema.String)
})

/** A failure about one order, shown only while that order is selected. */
const OrderFailure = Schema.Struct({ id: Schema.Number, reason: Schema.String })

export const Model = Schema.Struct({
  page: Page,
  // The server's last answer for the cart; null until it has loaded.
  cart: Schema.NullOr(Cart),
  cartError: Schema.NullOr(Schema.String),
  cartReq: Schema.Number,
  ops: Schema.Array(Op),
  // The next op id. Every op issued has a smaller id; a cart change issued at or after `changeMark` is after the error.
  nextId: Schema.Number,
  changeError: Schema.NullOr(Schema.String),
  changeMark: Schema.Number,
  promoInput: Schema.String,
  promoError: Schema.NullOr(Schema.String),
  placing: Schema.Boolean,
  orderStatus: Schema.NullOr(Schema.String),
  orderError: Schema.NullOr(Schema.String),
  aisle: Aisle,
  products: Products,
  productsReq: Schema.Number,
  orders: Orders,
  ordersReq: Schema.Number,
  selected: Schema.NullOr(Schema.Number),
  detail: Detail,
  detailReq: Schema.Number,
  cancelError: Schema.NullOr(OrderFailure),
  reorderError: Schema.NullOr(OrderFailure)
})
export type Model = typeof Model.Type

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },
  LoadedCart: { cart: Cart },
  FailedLoadCart: { reason: Schema.String },
  ClickedRetryCart: {},
  ClickedAisle: { aisle: Aisle },
  LoadedProducts: { products: Schema.Array(Product) },
  FailedLoadProducts: { reason: Schema.String },
  ClickedRetryProducts: {},
  ClickedQuantity: { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  AcceptedQuantity: { id: Schema.Number, cart: Cart },
  DeclinedQuantity: { id: Schema.Number, reason: Schema.String },
  UpdatedPromoInput: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},
  AcceptedPromo: { id: Schema.Number, cart: Cart },
  DeclinedPromo: { id: Schema.Number, reason: Schema.String },
  ClickedPlaceOrder: {},
  AcceptedPlaceOrder: { orderId: Schema.Number, total: Schema.Number },
  DeclinedPlaceOrder: { reason: Schema.String },
  LoadedOrders: { orders: Schema.Array(Order) },
  FailedLoadOrders: { reason: Schema.String },
  ClickedOrder: { id: Schema.Number },
  LoadedOrder: { id: Schema.Number, lines: Schema.Array(Line) },
  FailedLoadOrder: { id: Schema.Number, reason: Schema.String },
  ClickedCancel: {},
  AcceptedCancel: { id: Schema.Number },
  DeclinedCancel: { id: Schema.Number, reason: Schema.String },
  ClickedReorder: {},
  AcceptedReorder: { id: Schema.Number, cart: Cart },
  DeclinedReorder: { id: Schema.Number, reason: Schema.String }
})
export type AppMessage = typeof AppMessage.Type

// Cart writes. Each is issued by the root, so it keeps running while another page is open. They run
// at once: the server may handle them in another order than they were sent, and each answer is the
// whole cart as the server holds it then, so the cart on screen is rebuilt from whatever answers arrive.

export class SetQuantity extends Command.Service<SetQuantity>()("corner/SetQuantity", {
  args: { id: Schema.Number, sku: Schema.String, qty: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* Shop
    return ({ id, sku, qty }) =>
      shop.setQuantity(sku, qty).pipe(Effect.match({
        onSuccess: (cart) => AppMessage.AcceptedQuantity({ id, cart }),
        onFailure: ({ reason }) => AppMessage.DeclinedQuantity({ id, reason })
      }))
  }))
}

/** A promo code to apply, or `null` to remove the promo. */
export class ChangePromo extends Command.Service<ChangePromo>()("corner/ChangePromo", {
  args: { id: Schema.Number, code: Schema.NullOr(Schema.String) },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* Shop
    return ({ id, code }) =>
      (code === null ? shop.removePromo() : shop.applyPromo(code)).pipe(Effect.match({
        onSuccess: (cart) => AppMessage.AcceptedPromo({ id, cart }),
        onFailure: ({ reason }) => AppMessage.DeclinedPromo({ id, reason })
      }))
  }))
}

export class ReorderOrder extends Command.Service<ReorderOrder>()("corner/ReorderOrder", {
  args: { id: Schema.Number, orderId: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* Shop
    return ({ id, orderId }) =>
      shop.reorder(orderId).pipe(Effect.match({
        onSuccess: (cart) => AppMessage.AcceptedReorder({ id, cart }),
        onFailure: ({ reason }) => AppMessage.DeclinedReorder({ id, reason })
      }))
  }))
}

export class PlaceOrder extends Command.Service<PlaceOrder>()("corner/PlaceOrder", {
  args: {},
  success: AppMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* Shop
    return () =>
      shop.placeOrder().pipe(Effect.match({
        onSuccess: ({ id, total }) => AppMessage.AcceptedPlaceOrder({ orderId: id, total }),
        onFailure: ({ reason }) => AppMessage.DeclinedPlaceOrder({ reason })
      }))
  }))
}

export class CancelOrder extends Command.Service<CancelOrder>()("corner/CancelOrder", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* Shop
    return ({ id }) =>
      shop.cancelOrder(id).pipe(Effect.match({
        onSuccess: () => AppMessage.AcceptedCancel({ id }),
        onFailure: ({ reason }) => AppMessage.DeclinedCancel({ id, reason })
      }))
  }))
}

// The cart as the user sees it: the server's last answer with the pending ops applied.

export type Promo =
  | { readonly tag: "none" }
  | { readonly tag: "applied"; readonly code: string }
  | { readonly tag: "applying"; readonly code: string }
  | { readonly tag: "removing" }

export interface Shown {
  readonly lines: ReadonlyArray<Line>
  readonly promo: Promo
  /** true while any change is waiting for the server: every amount is then `updating` */
  readonly busy: boolean
}

const withQty = (lines: ReadonlyArray<Line>, sku: string, name: string, price: number, qty: number): ReadonlyArray<Line> => {
  if (qty === 0) return lines.filter((line) => line.sku !== sku)
  if (lines.some((line) => line.sku === sku)) return lines.map((line) => line.sku === sku ? { ...line, qty } : line)
  return [...lines, { sku, name, price, qty }]
}

const addLine = (lines: ReadonlyArray<Line>, added: Line): ReadonlyArray<Line> =>
  lines.some((line) => line.sku === added.sku)
    ? lines.map((line) => line.sku === added.sku ? { ...line, qty: line.qty + added.qty } : line)
    : [...lines, added]

export const shownCart = (cart: Cart | null, ops: ReadonlyArray<Op>): Shown => {
  let lines: ReadonlyArray<Line> = cart === null ? [] : cart.lines
  let promo: Promo = cart === null || cart.promo === null ? { tag: "none" } : { tag: "applied", code: cart.promo }
  for (const op of ops) {
    switch (op._tag) {
      case "Quantity":
        lines = withQty(lines, op.sku, op.name, op.price, op.qty)
        break
      case "Reorder":
        lines = op.lines.reduce(addLine, lines)
        break
      case "Promo":
        promo = { tag: "applying", code: op.code }
        break
      case "RemovePromo":
        promo = { tag: "removing" }
        break
    }
  }
  return { lines, promo, busy: ops.length > 0 }
}

export const qtyOf = (shown: Shown, sku: string): number =>
  shown.lines.find((line) => line.sku === sku)?.qty ?? 0

export const cartCount = (shown: Shown): number =>
  shown.lines.reduce((sum, line) => sum + line.qty, 0)

/** The cart can be changed once it has loaded and no order is being placed. */
export const canChange = (model: Model): boolean => model.cart !== null && !model.placing
