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

export const OrderLines = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })
export type OrderLines = typeof OrderLines.Type

/** An amount in cents, as `$4.50`. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** A change to the cart that the server may accept or decline. */
export const CartChange = UiSchema.TaggedEnum({
  // The name and price draw the line until the server answers with its own.
  SetQuantity: { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  ApplyPromo: { code: Schema.String },
  RemovePromo: {},
  Reorder: { id: Schema.Number, lines: Schema.Array(Line) }
})
export type CartChange = typeof CartChange.Type

export const PendingChange = Schema.Struct({ seq: Schema.Number, change: CartChange })
export type PendingChange = typeof PendingChange.Type

/** The cart as shown: the server's last answer with the unanswered changes on top. */
export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  readonly promo: string | null
  readonly applying: string | null
}

const setLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  if (line.qty <= 0) return lines.filter(({ sku }) => sku !== line.sku)
  return lines.some(({ sku }) => sku === line.sku)
    ? lines.map((old) => old.sku === line.sku ? { ...old, qty: line.qty } : old)
    : [...lines, line]
}

export const quantityOf = (lines: ReadonlyArray<Line>, sku: string): number =>
  lines.find((line) => line.sku === sku)?.qty ?? 0

export const countUnits = (lines: ReadonlyArray<Line>): number => lines.reduce((n, { qty }) => n + qty, 0)

const applyChange = (shown: ShownCart, change: CartChange): ShownCart =>
  CartChange.match(change, {
    SetQuantity: ({ sku, name, price, qty }) => ({ ...shown, lines: setLine(shown.lines, { sku, name, price, qty }) }),
    ApplyPromo: ({ code }) => ({ ...shown, applying: code }),
    RemovePromo: () => ({ ...shown, promo: null, applying: null }),
    Reorder: ({ lines }) => ({
      ...shown,
      lines: lines.reduce(
        (all, line) => setLine(all, { ...line, qty: quantityOf(all, line.sku) + line.qty }),
        shown.lines
      )
    })
  })

// Replaying the changes over each answer means a decline only has to drop its
// own change, and an answer that arrives out of order never undoes another one.
export const showCart = (cart: Cart, pending: ReadonlyArray<PendingChange>): ShownCart =>
  pending.reduce<ShownCart>(
    (shown, { change }) => applyChange(shown, change),
    { lines: cart.lines, promo: cart.promo, applying: null }
  )

/** What the server holds once an order has taken everything out of the cart. */
export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }
