import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import * as api from "./api.js"
import { Aisle, Order, OrderLines, Product } from "./domain.ts"

export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  message: Schema.String
}) {}

/** Runs one API call, with a rejection as a typed `ApiError`. */
export const call = <A>(request: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({
    try: request,
    catch: (cause) => new ApiError({ message: cause instanceof Error ? cause.message : String(cause) })
  })

// A page loads afresh each time it opens, so nothing unwatched is kept, and
// nothing refetches behind an open page's back. `ask` names one asking and is
// not sent: each visit, choice and retry has its own, so each starts as loading
// instead of from an earlier answer or error the cache hasn't let go of yet.
const fresh = {
  staleTime: 0,
  idleTimeToLive: 0,
  refetchOnVisibility: false,
  refetchOnConnectivity: false
} as const

export class GetProducts extends Query.Service<GetProducts>()("shop/GetProducts", {
  args: { aisle: Aisle, ask: Schema.String },
  success: Schema.Array(Product),
  error: ApiError,
  ...fresh
}) {
  static readonly layer = this.toLayer(({ aisle }) => call(() => api.fetchProducts(aisle)))
}

export class ListOrders extends Query.Service<ListOrders>()("shop/ListOrders", {
  args: { ask: Schema.String },
  success: Schema.Array(Order),
  error: ApiError,
  ...fresh
}) {
  static readonly layer = this.toLayer(() => call(() => api.fetchOrders()))
}

export class GetOrder extends Query.Service<GetOrder>()("shop/GetOrder", {
  args: { id: Schema.Number, ask: Schema.String },
  success: OrderLines,
  error: ApiError,
  ...fresh
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchOrder(id)))
}
