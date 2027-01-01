import { Schema } from "effect"
import { UiSchema } from "effect/ui"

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

export const OrderDetail = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })

/** A change to the cart, as the user asked for it. */
export const CartChange = UiSchema.TaggedEnum({
  SetQuantity: { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  ApplyPromo: { code: Schema.String },
  RemovePromo: {},
  Reorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type CartChange = typeof CartChange.Type

/** The cart on screen: the server's last answer with every unanswered change on top. */
export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  readonly promo: string | null
  /** The code waiting for the server, if any. */
  readonly applying: string | null
  /** The server's amounts, or `null` while it hasn't answered every change shown. */
  readonly amounts: Pick<Cart, "subtotal" | "discount" | "delivery" | "total"> | null
}

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

const addLine = (lines: ReadonlyArray<Line>, added: Line): ReadonlyArray<Line> =>
  lines.some((line) => line.sku === added.sku)
    ? lines.map((line) => line.sku === added.sku ? { ...line, qty: line.qty + added.qty } : line)
    : [...lines, added]

const applyChange = (cart: ShownCart, change: CartChange): ShownCart =>
  CartChange.match(change, {
    SetQuantity: ({ sku, name, price, qty }) => ({
      ...cart,
      lines: qty <= 0
        ? cart.lines.filter((line) => line.sku !== sku)
        : cart.lines.some((line) => line.sku === sku)
        ? cart.lines.map((line) => line.sku === sku ? { ...line, qty } : line)
        : [...cart.lines, { sku, name, price, qty }]
    }),
    ApplyPromo: ({ code }) => ({ ...cart, applying: code }),
    RemovePromo: () => ({ ...cart, promo: null, applying: null }),
    Reorder: ({ lines }) => ({ ...cart, lines: lines.reduce(addLine, cart.lines) })
  })

/**
 * Replays the unanswered changes over the server's cart. A decline only drops
 * its change from `changes`, so what it changed goes back and the rest stays.
 */
export const showCart = (server: Cart, changes: ReadonlyArray<CartChange>): ShownCart =>
  changes.reduce(applyChange, {
    lines: server.lines,
    promo: server.promo,
    applying: null,
    amounts: changes.length === 0 ? server : null
  })

export const quantityOf = (cart: ShownCart, sku: string): number =>
  cart.lines.find((line) => line.sku === sku)?.qty ?? 0

export const unitsIn = (lines: ReadonlyArray<Line>): number => lines.reduce((units, line) => units + line.qty, 0)

/** An amount in cents, as `$4.50`. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`
