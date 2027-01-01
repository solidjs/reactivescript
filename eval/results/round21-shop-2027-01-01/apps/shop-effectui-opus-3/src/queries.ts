import { Cause, Effect, Schema } from "effect"
import { Query } from "effect/ui"
import * as api from "./api.js"
import { Aisle, Order, OrderLines, OrdersTag, Product, ShopError } from "./domain.ts"

/** Calls the backend, turning a rejection into a typed error with its message. */
export const call = <A>(request: () => Promise<A>): Effect.Effect<A, ShopError> =>
  Effect.tryPromise({
    try: request,
    catch: (cause) => new ShopError({ message: cause instanceof Error ? cause.message : String(cause) })
  })

/** What a failed query shows, a defect included. */
export const failureMessage = (cause: Cause.Cause<ShopError>): string => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : String(error)
}

// Every query takes the `visit` that asks, so a page that is opened again starts
// from nothing instead of from what an earlier visit cached or still has in the
// air. Within a visit, going back to an aisle or an order shows it at once and
// asks again. `attempt` goes up after a failure, for a fresh load. Window focus doesn't refetch.
const options = {
  error: ShopError,
  staleTime: 0,
  refetchOnVisibility: false,
  refetchOnConnectivity: false
} as const

export class ListProducts extends Query.Service<ListProducts>()("shop/ListProducts", {
  ...options,
  args: { visit: Schema.Number, attempt: Schema.Number, aisle: Aisle },
  success: Schema.Array(Product)
}) {
  static readonly layer = this.toLayer(({ aisle }) => call(() => api.fetchProducts(aisle)))
}

export class ListOrders extends Query.Service<ListOrders>()("shop/ListOrders", {
  ...options,
  args: { visit: Schema.Number },
  success: Schema.Array(Order),
  tags: [OrdersTag]
}) {
  static readonly layer = this.toLayer(() => call(() => api.fetchOrders()))
}

export class GetOrder extends Query.Service<GetOrder>()("shop/GetOrder", {
  ...options,
  args: { visit: Schema.Number, attempt: Schema.Number, id: Schema.Number },
  success: OrderLines
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchOrder(id)))
}
