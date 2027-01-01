import { Schema } from "effect"

export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type
export const aisles: ReadonlyArray<Aisle> = ["fruit", "bakery", "dairy"]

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

export const ServerCart = Schema.Struct({
  lines: Schema.Array(Line),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})
export type ServerCart = typeof ServerCart.Type

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: Schema.Literals(["placed", "cancelled"])
})
export type Order = typeof Order.Type

export const OrderLines = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })
export type OrderLines = typeof OrderLines.Type

/** An action on an order that the server declined. `seq` grows with every decline. */
export const OrderFailure = Schema.Struct({
  orderId: Schema.Number,
  seq: Schema.Number,
  message: Schema.String
})
export type OrderFailure = typeof OrderFailure.Type

/** Records a decline, keeping only the latest one of each order. */
export const addFailure = (
  failures: ReadonlyArray<OrderFailure>,
  failure: OrderFailure
): ReadonlyArray<OrderFailure> => [...failures.filter((f) => f.orderId !== failure.orderId), failure]

/** Cents as the shop writes them: `$4.50`. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`
