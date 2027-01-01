// The API's data as Schemas, and its failures as a typed error.
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"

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

export const OrderStatus = Schema.Literals(["placed", "cancelled"])
export type OrderStatus = typeof OrderStatus.Type

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: OrderStatus
})
export type Order = typeof Order.Type

export const OrderDetail = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })

export const PlacedOrder = Schema.Struct({ id: Schema.Number, total: Schema.Number })

export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  reason: Schema.String
}) {}

const reasonOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

/** Calls the API, with a rejection as an `ApiError`. */
export const call = <A>(request: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: request, catch: (cause) => new ApiError({ reason: reasonOf(cause) }) })

// What placing an order makes out of date: the list of orders, and the stock left.
export const OrdersTag = Query.Tag("orders")
export const ProductsTag = Query.Tag("products")

export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`
