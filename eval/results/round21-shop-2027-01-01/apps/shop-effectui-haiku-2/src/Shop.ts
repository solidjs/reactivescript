import { Context, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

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

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

export const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: Schema.Literals(["placed", "cancelled"])
})
export type Order = typeof Order.Type

/** An amount in cents as the brief writes it: `$4.50`. */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** A call to the backend that the server declined, or that never answered. */
export class ShopError extends Schema.TaggedError<ShopError>()("ShopError", {
  reason: Schema.String
}) {}

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ShopError> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new ShopError({ reason: cause instanceof Error ? cause.message : String(cause) })
  })

/** The backend, as effects. The app's Layers provide it; a test can swap it. */
export class Shop extends Context.Service<Shop, {
  readonly fetchProducts: (aisle: Aisle) => Effect.Effect<ReadonlyArray<Product>, ShopError>
  readonly fetchCart: () => Effect.Effect<Cart, ShopError>
  readonly setQuantity: (sku: string, qty: number) => Effect.Effect<Cart, ShopError>
  readonly applyPromo: (code: string) => Effect.Effect<Cart, ShopError>
  readonly removePromo: () => Effect.Effect<Cart, ShopError>
  readonly placeOrder: () => Effect.Effect<{ readonly id: number; readonly total: number }, ShopError>
  readonly fetchOrders: () => Effect.Effect<ReadonlyArray<Order>, ShopError>
  readonly fetchOrder: (id: number) => Effect.Effect<{ readonly id: number; readonly lines: ReadonlyArray<Line> }, ShopError>
  readonly cancelOrder: (id: number) => Effect.Effect<{ readonly id: number; readonly status: "cancelled" }, ShopError>
  readonly reorder: (id: number) => Effect.Effect<Cart, ShopError>
}>()("corner-shop/Shop") {
  static readonly layer = Layer.succeed(Shop, Shop.of({
    fetchProducts: (aisle) => call(() => api.fetchProducts(aisle)),
    fetchCart: () => call(() => api.fetchCart()),
    setQuantity: (sku, qty) => call(() => api.setQuantity(sku, qty)),
    applyPromo: (code) => call(() => api.applyPromo(code)),
    removePromo: () => call(() => api.removePromo()),
    placeOrder: () => call(() => api.placeOrder()),
    fetchOrders: () => call(() => api.fetchOrders()),
    fetchOrder: (id) => call(() => api.fetchOrder(id)),
    cancelOrder: (id) => call(() => api.cancelOrder(id)),
    reorder: (id) => call(() => api.reorder(id))
  }))
}
