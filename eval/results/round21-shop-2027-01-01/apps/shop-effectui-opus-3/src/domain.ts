import { Schema } from "effect"
import { Query, UiSchema } from "effect/ui"

export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type
export const aisles: ReadonlyArray<Aisle> = Aisle.literals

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

export const OrderStatus = Schema.Literals(["placed", "cancelled"])

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: OrderStatus
})
export type Order = typeof Order.Type

export const OrderLines = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })

export const PlacedOrder = Schema.Struct({ id: Schema.Number, total: Schema.Number })

export class ShopError extends Schema.TaggedError<ShopError>()("ShopError", {
  message: Schema.String
}) {}

export const OrdersTag = Query.Tag("orders")

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** What the server's cart holds once an order has emptied it. */
export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

/** A change to the cart, with what it takes to show it before the server answers. */
export const CartChange = UiSchema.TaggedEnum({
  // `line.qty` is the quantity asked for; 0 takes the line out.
  SetQuantity: { line: Line },
  ApplyPromo: { code: Schema.String },
  RemovePromo: {},
  Reorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type CartChange = typeof CartChange.Type

/** A change the server hasn't answered yet. */
export const PendingChange = Schema.Struct({ id: Schema.Number, change: CartChange })
export type PendingChange = typeof PendingChange.Type

const setLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  if (line.qty <= 0) return lines.filter(({ sku }) => sku !== line.sku)
  return lines.some(({ sku }) => sku === line.sku)
    ? lines.map((held) => held.sku === line.sku ? { ...held, qty: line.qty } : held)
    : [...lines, line]
}

const addLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> =>
  setLine(lines, { ...line, qty: quantityOf(lines, line.sku) + line.qty })

export const quantityOf = (lines: ReadonlyArray<Line>, sku: string): number =>
  lines.find((line) => line.sku === sku)?.qty ?? 0

export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  /** The promo applied as shown. */
  readonly promo: string | null
  /** The code waiting for the server, if the last promo change is an `apply`. */
  readonly applying: string | null
}

/**
 * The cart as shown: the server's last answer with every unanswered change laid
 * over it in the order they were made. Dropping a declined change from `pending`
 * is all it takes to undo it, whatever else is in the air.
 */
export const showCart = (cart: Cart, pending: ReadonlyArray<PendingChange>): ShownCart =>
  pending.reduce<ShownCart>(
    (shown, { change }) =>
      CartChange.match(change, {
        SetQuantity: ({ line }) => ({ ...shown, lines: setLine(shown.lines, line) }),
        ApplyPromo: ({ code }) => ({ ...shown, applying: code }),
        RemovePromo: () => ({ ...shown, promo: null, applying: null }),
        Reorder: ({ lines }) => ({ ...shown, lines: lines.reduce(addLine, shown.lines) })
      }),
    { lines: cart.lines, promo: cart.promo, applying: null }
  )
