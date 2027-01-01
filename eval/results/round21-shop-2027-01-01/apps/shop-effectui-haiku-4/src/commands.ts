// The server's calls, wrapped as a service, and one Command per call. Each Command
// turns its answer into a message for the app. Cart writes and orders are issued
// by the app itself, so they outlive the page that asked for them.
import { Context, Effect, Layer, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { Aisle, Cart, Line, Msg, Order, Product } from "./model.js"

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)
const attempt = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: run, catch: reasonOf })

export class ShopApi extends Context.Service<ShopApi, {
  readonly fetchCart: () => Effect.Effect<Cart, string>
  readonly fetchProducts: (aisle: Aisle) => Effect.Effect<ReadonlyArray<Product>, string>
  readonly setQuantity: (sku: string, qty: number) => Effect.Effect<Cart, string>
  readonly applyPromo: (code: string) => Effect.Effect<Cart, string>
  readonly removePromo: () => Effect.Effect<Cart, string>
  readonly placeOrder: () => Effect.Effect<{ readonly id: number; readonly total: number }, string>
  readonly fetchOrders: () => Effect.Effect<ReadonlyArray<Order>, string>
  readonly fetchOrder: (id: number) => Effect.Effect<{ readonly id: number; readonly lines: ReadonlyArray<Line> }, string>
  readonly cancelOrder: (id: number) => Effect.Effect<{ readonly id: number; readonly status: "cancelled" }, string>
  readonly reorder: (orderId: number) => Effect.Effect<Cart, string>
}>()("corner-shop/ShopApi") {
  static readonly layer = Layer.succeed(ShopApi, ShopApi.of({
    fetchCart: () => attempt(() => api.fetchCart()),
    fetchProducts: (aisle) => attempt(() => api.fetchProducts(aisle)),
    setQuantity: (sku, qty) => attempt(() => api.setQuantity(sku, qty)),
    applyPromo: (code) => attempt(() => api.applyPromo(code)),
    removePromo: () => attempt(() => api.removePromo()),
    placeOrder: () => attempt(() => api.placeOrder()),
    fetchOrders: () => attempt(() => api.fetchOrders()),
    fetchOrder: (id) => attempt(() => api.fetchOrder(id)),
    cancelOrder: (id) => attempt(() => api.cancelOrder(id)),
    reorder: (orderId) => attempt(() => api.reorder(orderId))
  }))
}

export class LoadCart extends Command.Service<LoadCart>()("corner-shop/LoadCart", {
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return () =>
      shop.fetchCart().pipe(Effect.match({
        onSuccess: (cart) => Msg.LoadedCart({ cart }),
        onFailure: (reason) => Msg.FailedLoadCart({ reason })
      }))
  }))
}

// Choosing another aisle ends the run for the previous one.
export class LoadProducts extends Command.Service<LoadProducts>()("corner-shop/LoadProducts", {
  args: { request: Schema.Number, aisle: Aisle },
  success: Msg,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ request, aisle }) =>
      shop.fetchProducts(aisle).pipe(Effect.match({
        onSuccess: (products) => Msg.LoadedProducts({ request, products: [...products] }),
        onFailure: (reason) => Msg.FailedLoadProducts({ request, reason })
      }))
  }))
}

// Cart writes run concurrently: the server answers each with the whole cart, and the
// app takes the last answer to arrive as the server's cart.
export class SetQuantity extends Command.Service<SetQuantity>()("corner-shop/SetQuantity", {
  args: { op: Schema.Number, sku: Schema.String, qty: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op, sku, qty }) =>
      shop.setQuantity(sku, qty).pipe(Effect.match({
        onSuccess: (cart) => Msg.AnsweredChange({ op, cart }),
        onFailure: (reason) => Msg.DeclinedChange({ op, reason })
      }))
  }))
}

export class ApplyPromo extends Command.Service<ApplyPromo>()("corner-shop/ApplyPromo", {
  args: { op: Schema.Number, code: Schema.String },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op, code }) =>
      shop.applyPromo(code).pipe(Effect.match({
        onSuccess: (cart) => Msg.AnsweredChange({ op, cart }),
        onFailure: (reason) => Msg.DeclinedChange({ op, reason })
      }))
  }))
}

export class RemovePromo extends Command.Service<RemovePromo>()("corner-shop/RemovePromo", {
  args: { op: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op }) =>
      shop.removePromo().pipe(Effect.match({
        onSuccess: (cart) => Msg.AnsweredChange({ op, cart }),
        onFailure: (reason) => Msg.DeclinedChange({ op, reason })
      }))
  }))
}

export class Reorder extends Command.Service<Reorder>()("corner-shop/Reorder", {
  args: { op: Schema.Number, orderId: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op, orderId }) =>
      shop.reorder(orderId).pipe(Effect.match({
        onSuccess: (cart) => Msg.AnsweredChange({ op, cart }),
        onFailure: (reason) => Msg.DeclinedChange({ op, reason })
      }))
  }))
}

export class PlaceOrder extends Command.Service<PlaceOrder>()("corner-shop/PlaceOrder", {
  args: { op: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op }) =>
      shop.placeOrder().pipe(Effect.match({
        onSuccess: ({ id, total }) => Msg.PlacedOrder({ op, id, total }),
        onFailure: (reason) => Msg.DeclinedPlace({ op, reason })
      }))
  }))
}

export class LoadOrders extends Command.Service<LoadOrders>()("corner-shop/LoadOrders", {
  args: { request: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ request }) =>
      shop.fetchOrders().pipe(Effect.match({
        onSuccess: (orders) => Msg.LoadedOrders({ request, orders: [...orders] }),
        onFailure: (reason) => Msg.FailedLoadOrders({ request, reason })
      }))
  }))
}

export class LoadOrder extends Command.Service<LoadOrder>()("corner-shop/LoadOrder", {
  args: { id: Schema.Number },
  success: Msg,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ id }) =>
      shop.fetchOrder(id).pipe(Effect.match({
        onSuccess: (order) => Msg.LoadedOrder({ id, lines: [...order.lines] }),
        onFailure: (reason) => Msg.FailedLoadOrder({ id, reason })
      }))
  }))
}

export class CancelOrder extends Command.Service<CancelOrder>()("corner-shop/CancelOrder", {
  args: { op: Schema.Number, id: Schema.Number },
  success: Msg
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const shop = yield* ShopApi
    return ({ op, id }) =>
      shop.cancelOrder(id).pipe(Effect.match({
        onSuccess: () => Msg.AnsweredCancel({ op, id }),
        onFailure: (reason) => Msg.DeclinedCancel({ op, id, reason })
      }))
  }))
}

/** Every Command's layer, with the service they need. */
export const CommandLayers = Layer.mergeAll(
  LoadCart.layer,
  LoadProducts.layer,
  SetQuantity.layer,
  ApplyPromo.layer,
  RemovePromo.layer,
  Reorder.layer,
  PlaceOrder.layer,
  LoadOrders.layer,
  LoadOrder.layer,
  CancelOrder.layer
).pipe(Layer.provide(ShopApi.layer))
