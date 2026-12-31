// The server's data as queries, and the Commands that write it. One query cache for the app (main.ts): the cart's
// entry is kept for the app's lifetime; the products and orders entries go as soon as no page watches them
// (idleTimeToLive 0), so opening a page asks again.
import { Effect, Schema } from "effect"
import { Command, Query } from "effect/ui"
import * as api from "./api.js"

export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type
export const Product = Schema.Struct({ sku: Schema.String, name: Schema.String, price: Schema.Number, stock: Schema.Number })
export const Line = Schema.Struct({ sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number })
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
export const OrderDetail = Schema.Struct({ id: Schema.Number, lines: Schema.Array(Line) })

export const usd = (c: number) => `$${(c / 100).toFixed(2)}`

/** an API call, its rejection as the server's message */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: (e) => (e instanceof Error ? e.message : String(e)) })

export class GetCart extends Query.Service<GetCart>()("shop/GetCart", {
  success: Cart,
  error: Schema.String,
  staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(() => call(() => api.fetchCart()))
}
export class GetProducts extends Query.Service<GetProducts>()("shop/GetProducts", {
  args: { aisle: Aisle },
  success: Schema.Array(Product),
  error: Schema.String,
  staleTime: "Infinity",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(({ aisle }) => call(() => api.fetchProducts(aisle)))
}
export class GetOrders extends Query.Service<GetOrders>()("shop/GetOrders", {
  success: Schema.Array(Order),
  error: Schema.String,
  staleTime: "Infinity",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(() => call(() => api.fetchOrders()))
}
export class GetOrder extends Query.Service<GetOrder>()("shop/GetOrder", {
  args: { id: Schema.Number },
  success: OrderDetail,
  error: Schema.String,
  staleTime: "Infinity",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchOrder(id)))
}

// The cart's changes. Each lays its guess over the cart entry while it runs (`optimistic`), and its answer, the whole
// cart, is stored in the entry (`writes`); the guesses of changes still running stay laid over what was stored.
const layQty = (sku: string, name: string, price: number, qty: number) => (cart: Cart): Cart => ({
  ...cart,
  lines: qty === 0
    ? cart.lines.filter((l) => l.sku !== sku)
    : cart.lines.some((l) => l.sku === sku)
    ? cart.lines.map((l) => (l.sku === sku ? { ...l, qty } : l))
    : [...cart.lines, { sku, name, price, qty }]
})
const layLines = (add: ReadonlyArray<Line>) => (cart: Cart): Cart => ({
  ...cart,
  lines: [
    ...cart.lines.map((l) => ({ ...l, qty: l.qty + add.filter((a) => a.sku === l.sku).reduce((n, a) => n + a.qty, 0) })),
    ...add.filter((a) => !cart.lines.some((l) => l.sku === a.sku))
  ]
})

export class SetQuantity extends Command.Service<SetQuantity>()("shop/SetQuantity", {
  args: { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number },
  success: Cart,
  error: Schema.String,
  optimistic: ({ sku, name, price, qty }) => [GetCart.patch({}, layQty(sku, name, price, qty))],
  writes: (cart) => [GetCart.set({}, cart)]
}) {
  static readonly layer = this.toLayer(({ sku, qty }) => call(() => api.setQuantity(sku, qty)))
}
// Only the server knows what a code is worth: the guess is the code alone, and the totals wait for the answer.
export class ApplyPromo extends Command.Service<ApplyPromo>()("shop/ApplyPromo", {
  args: { code: Schema.String },
  success: Cart,
  error: Schema.String,
  optimistic: ({ code }) => [GetCart.patch({}, (cart) => ({ ...cart, promo: code }))],
  writes: (cart) => [GetCart.set({}, cart)]
}) {
  static readonly layer = this.toLayer(({ code }) => call(() => api.applyPromo(code)))
}
export class RemovePromo extends Command.Service<RemovePromo>()("shop/RemovePromo", {
  success: Cart,
  error: Schema.String,
  optimistic: () => [GetCart.patch({}, (cart) => ({ ...cart, promo: null }))],
  writes: (cart) => [GetCart.set({}, cart)]
}) {
  static readonly layer = this.toLayer(() => call(() => api.removePromo()))
}
export class Reorder extends Command.Service<Reorder>()("shop/Reorder", {
  args: { id: Schema.Number, lines: Schema.Array(Line) },
  success: Cart,
  error: Schema.String,
  optimistic: ({ lines }) => [GetCart.patch({}, layLines(lines))],
  writes: (cart) => [GetCart.set({}, cart)]
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.reorder(id)))
}
// The server empties the cart: the cart is asked again (issued with `afterRefetch`, so the lock stays until it answers).
export class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", {
  success: Schema.Struct({ id: Schema.Number, total: Schema.Number }),
  error: Schema.String,
  invalidates: () => [GetCart]
}) {
  static readonly layer = this.toLayer(() => call(() => api.placeOrder()))
}
// Shown cancelled at once; accepted, the list is asked again, and the guess stays until it answers.
export class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { id: Schema.Number },
  error: Schema.String,
  optimistic: ({ id }) => [
    GetOrders.patch({}, (orders) => orders.map((o) => (o.id === id ? { ...o, status: "cancelled" as const } : o)))
  ],
  invalidates: () => [GetOrders]
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.cancelOrder(id)).pipe(Effect.asVoid))
}
