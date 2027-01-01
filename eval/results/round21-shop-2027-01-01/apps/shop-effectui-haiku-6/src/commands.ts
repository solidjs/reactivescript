import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { Aisle, Msg } from "./model"

// Each Command wraps one call to the backend. A rejection becomes the
// `reason` of a failure message, so no Command fails.
const attempt = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({
    try: call,
    catch: (error) => (error instanceof Error ? error.message : String(error))
  })

export const LoadCartCmd = Command.make("corner-shop/LoadCart", {}, (): Effect.Effect<Msg> =>
  attempt(() => api.fetchCart()).pipe(Effect.match({
    onSuccess: (cart): Msg => Msg.CompletedLoadCart({ cart }),
    onFailure: (reason): Msg => Msg.FailedLoadCart({ reason })
  })))

export const FetchProductsCmd = Command.make(
  "corner-shop/FetchProducts",
  { args: { req: Schema.Number, aisle: Aisle } },
  ({ req, aisle }): Effect.Effect<Msg> =>
    attempt(() => api.fetchProducts(aisle)).pipe(Effect.match({
      onSuccess: (items): Msg => Msg.CompletedFetchProducts({ req, items }),
      onFailure: (reason): Msg => Msg.FailedFetchProducts({ req, reason })
    }))
)

export const SetQuantityCmd = Command.make(
  "corner-shop/SetQuantity",
  { args: { id: Schema.Number, sku: Schema.String, qty: Schema.Number } },
  ({ id, sku, qty }): Effect.Effect<Msg> =>
    attempt(() => api.setQuantity(sku, qty)).pipe(Effect.match({
      onSuccess: (cart): Msg => Msg.SucceededChangeQuantity({ id, cart }),
      onFailure: (reason): Msg => Msg.FailedChangeQuantity({ id, reason })
    }))
)

export const ApplyPromoCmd = Command.make(
  "corner-shop/ApplyPromo",
  { args: { id: Schema.Number, code: Schema.String } },
  ({ id, code }): Effect.Effect<Msg> =>
    attempt(() => api.applyPromo(code)).pipe(Effect.match({
      onSuccess: (cart): Msg => Msg.SucceededApplyPromo({ id, cart }),
      onFailure: (reason): Msg => Msg.FailedApplyPromo({ id, reason })
    }))
)

export const RemovePromoCmd = Command.make(
  "corner-shop/RemovePromo",
  { args: { id: Schema.Number } },
  ({ id }): Effect.Effect<Msg> =>
    attempt(() => api.removePromo()).pipe(Effect.match({
      onSuccess: (cart): Msg => Msg.SucceededRemovePromo({ id, cart }),
      onFailure: (reason): Msg => Msg.FailedRemovePromo({ id, reason })
    }))
)

export const PlaceOrderCmd = Command.make(
  "corner-shop/PlaceOrder",
  { args: { id: Schema.Number } },
  ({ id }): Effect.Effect<Msg> =>
    attempt(() => api.placeOrder()).pipe(Effect.match({
      onSuccess: ({ id: order, total }): Msg => Msg.SucceededPlaceOrder({ id, order, total }),
      onFailure: (reason): Msg => Msg.FailedPlaceOrder({ id, reason })
    }))
)

export const FetchOrdersCmd = Command.make(
  "corner-shop/FetchOrders",
  { args: { req: Schema.Number } },
  ({ req }): Effect.Effect<Msg> =>
    attempt(() => api.fetchOrders()).pipe(Effect.match({
      onSuccess: (orders): Msg => Msg.CompletedFetchOrders({ req, orders }),
      onFailure: (reason): Msg => Msg.FailedFetchOrders({ req, reason })
    }))
)

export const FetchOrderCmd = Command.make(
  "corner-shop/FetchOrder",
  { args: { req: Schema.Number, id: Schema.Number } },
  ({ req, id }): Effect.Effect<Msg> =>
    attempt(() => api.fetchOrder(id)).pipe(Effect.match({
      onSuccess: ({ lines }): Msg => Msg.CompletedFetchOrder({ req, lines }),
      onFailure: (reason): Msg => Msg.FailedFetchOrder({ req, reason })
    }))
)

export const CancelOrderCmd = Command.make(
  "corner-shop/CancelOrder",
  { args: { id: Schema.Number, order: Schema.Number } },
  ({ id, order }): Effect.Effect<Msg> =>
    attempt(() => api.cancelOrder(order)).pipe(Effect.match({
      onSuccess: (): Msg => Msg.SucceededCancelOrder({ id, order }),
      onFailure: (reason): Msg => Msg.FailedCancelOrder({ id, order, reason })
    }))
)

export const ReorderCmd = Command.make(
  "corner-shop/Reorder",
  { args: { id: Schema.Number, order: Schema.Number } },
  ({ id, order }): Effect.Effect<Msg> =>
    attempt(() => api.reorder(order)).pipe(Effect.match({
      onSuccess: (cart): Msg => Msg.SucceededReorder({ id, cart }),
      onFailure: (reason): Msg => Msg.FailedReorder({ id, order, reason })
    }))
)
