// What the API answers, and the pure rules for the cart as it is shown.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"

export const AISLES = ["fruit", "bakery", "dairy"] as const
export const Aisle = Schema.Literals(AISLES)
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

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

export const OrderStatus = Schema.Literals(["placed", "cancelled"])
export type OrderStatus = typeof OrderStatus.Type

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: OrderStatus
})
export type Order = typeof Order.Type

/** A change to the cart, as it is asked of the server and laid over its last answer. */
export const CartChange = UiSchema.TaggedEnum({
  SetQuantity: { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  ApplyPromo: { code: Schema.String },
  RemovePromo: {},
  Reorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type CartChange = typeof CartChange.Type

/** A change the server has not answered. `id` is the clock when it was made. */
export const PendingChange = Schema.Struct({ id: Schema.Number, change: CartChange })
export type PendingChange = typeof PendingChange.Type

export type ShownPromo =
  | { readonly _tag: "None" }
  | { readonly _tag: "Applying"; readonly code: string }
  | { readonly _tag: "Applied"; readonly code: string }

export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  readonly promo: ShownPromo
  /** whether a promo is applied as shown, one being replaced included */
  readonly discounted: boolean
}

const withQuantity = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  if (line.qty <= 0) return lines.filter(({ sku }) => sku !== line.sku)
  return lines.some(({ sku }) => sku === line.sku)
    ? lines.map((old) => old.sku === line.sku ? { ...old, qty: line.qty } : old)
    : [...lines, line]
}

export const quantityOf = (lines: ReadonlyArray<Line>, sku: string): number =>
  lines.find((line) => line.sku === sku)?.qty ?? 0

export const unitsOf = (lines: ReadonlyArray<Line>): number => lines.reduce((sum, line) => sum + line.qty, 0)

/**
 * The server answers in the order it handles changes, and each answer is the
 * whole cart. So its last answer already holds every change it has answered,
 * and the unanswered ones come after it: laying them over that answer gives
 * the cart to show. A declined change is simply no longer laid over it.
 */
export const showCart = (confirmed: Cart, pending: ReadonlyArray<PendingChange>): ShownCart =>
  pending.reduce<ShownCart>(
    (cart, { change }) =>
      CartChange.match(change, {
        SetQuantity: ({ sku, name, price, qty }) => ({
          ...cart,
          lines: withQuantity(cart.lines, { sku, name, price, qty })
        }),
        ApplyPromo: ({ code }) => ({ ...cart, promo: { _tag: "Applying" as const, code } }),
        RemovePromo: () => ({ ...cart, promo: { _tag: "None" as const }, discounted: false }),
        Reorder: ({ lines }) => ({
          ...cart,
          lines: lines.reduce(
            (all, line) => withQuantity(all, { ...line, qty: quantityOf(all, line.sku) + line.qty }),
            cart.lines
          )
        })
      }),
    {
      lines: confirmed.lines,
      promo: confirmed.promo === null ? { _tag: "None" } : { _tag: "Applied", code: confirmed.promo },
      discounted: confirmed.promo !== null
    }
  )

/** An amount in cents, as `$4.50`. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`
