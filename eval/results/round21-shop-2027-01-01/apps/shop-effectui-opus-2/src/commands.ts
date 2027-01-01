// The requests to the backend. Each answers with one of the app's messages.
import { Effect, Layer, Schedule, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { Aisle, CartChange } from "./domain.ts"
import { AppMessage } from "./model.ts"

const call = <A>(request: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: request,
    catch: (error) => error instanceof Error ? error.message : String(error)
  })

export class LoadCart extends Command.Service<LoadCart>()("shop/LoadCart", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    call(api.fetchCart).pipe(Effect.match({
      onSuccess: (cart) => AppMessage.SucceededLoadCart({ cart }),
      onFailure: (message) => AppMessage.FailedLoadCart({ message })
    }))
  )
}

// Asks for the emptied cart's amounts after an order. Nothing on screen offers
// a retry for it, so it keeps trying, at most 30 seconds apart.
export class RefreshCart extends Command.Service<RefreshCart>()("shop/RefreshCart", {
  args: { request: Schema.Number },
  success: AppMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ request }) =>
    call(api.fetchCart).pipe(
      Effect.retry(Schedule.min([Schedule.exponential("1 second"), Schedule.spaced("30 seconds")])),
      Effect.orDie,
      Effect.map((cart) => AppMessage.CompletedRefreshCart({ request, cart }))
    )
  )
}

const sendChange = CartChange.match({
  SetQuantity: ({ sku, qty }) => api.setQuantity(sku, qty),
  ApplyPromo: ({ code }) => api.applyPromo(code),
  RemovePromo: () => api.removePromo(),
  Reorder: ({ orderId }) => api.reorder(orderId)
})

export class ChangeCart extends Command.Service<ChangeCart>()("shop/ChangeCart", {
  args: { id: Schema.Number, change: CartChange },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, change }) =>
    call(() => sendChange(change)).pipe(Effect.match({
      onSuccess: (cart) => AppMessage.SucceededChangeCart({ id, cart }),
      onFailure: (message) => AppMessage.FailedChangeCart({ id, message })
    }))
  )
}

export class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    call(api.placeOrder).pipe(Effect.match({
      onSuccess: ({ id, total }) => AppMessage.SucceededPlaceOrder({ id, total }),
      onFailure: (message) => AppMessage.FailedPlaceOrder({ message })
    }))
  )
}

export class LoadProducts extends Command.Service<LoadProducts>()("shop/LoadProducts", {
  args: { request: Schema.Number, aisle: Aisle },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ request, aisle }) =>
    call(() => api.fetchProducts(aisle)).pipe(Effect.match({
      onSuccess: (products) => AppMessage.SucceededLoadProducts({ request, products }),
      onFailure: (message) => AppMessage.FailedLoadProducts({ request, message })
    }))
  )
}

export class LoadOrders extends Command.Service<LoadOrders>()("shop/LoadOrders", {
  args: { request: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ request }) =>
    call(api.fetchOrders).pipe(Effect.match({
      onSuccess: (orders) => AppMessage.SucceededLoadOrders({ request, orders }),
      onFailure: (message) => AppMessage.FailedLoadOrders({ request, message })
    }))
  )
}

export class LoadOrder extends Command.Service<LoadOrder>()("shop/LoadOrder", {
  args: { request: Schema.Number, id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ request, id }) =>
    call(() => api.fetchOrder(id)).pipe(Effect.match({
      onSuccess: ({ lines }) => AppMessage.SucceededLoadOrder({ request, lines }),
      onFailure: (message) => AppMessage.FailedLoadOrder({ request, message })
    }))
  )
}

export class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { id: Schema.Number, madeAt: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id, madeAt }) =>
    call(() => api.cancelOrder(id)).pipe(Effect.match({
      onSuccess: () => AppMessage.SucceededCancelOrder({ id, madeAt }),
      onFailure: (message) => AppMessage.FailedCancelOrder({ id, madeAt, message })
    }))
  )
}

export const CommandsLayer = Layer.mergeAll(
  LoadCart.layer,
  RefreshCart.layer,
  ChangeCart.layer,
  PlaceOrder.layer,
  LoadProducts.layer,
  LoadOrders.layer,
  LoadOrder.layer,
  CancelOrder.layer
)
