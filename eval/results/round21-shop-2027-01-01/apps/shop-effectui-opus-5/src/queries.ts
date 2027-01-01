import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Query } from "effect/ui"
import * as api from "./api.js"
import { ApiError, request } from "./api-effect.ts"
import { Aisle, Order, OrderDetail, Product } from "./domain.ts"

// A page that opens again loads again, so nothing outlives its last watcher.
// `choice` counts what the page has chosen, so that choosing something again is
// a new load too, even while its last result is still held.
const uncached = { staleTime: 0, idleTimeToLive: 0 } as const

export class GetProducts extends Query.Service<GetProducts>()("shop/GetProducts", {
  args: { aisle: Aisle, choice: Schema.Number },
  success: Schema.Array(Product),
  error: ApiError,
  ...uncached
}) {
  static readonly layer = this.toLayer(({ aisle }) => request(() => api.fetchProducts(aisle)))
}

export class ListOrders extends Query.Service<ListOrders>()("shop/ListOrders", {
  success: Schema.Array(Order),
  error: ApiError,
  ...uncached
}) {
  static readonly layer = this.toLayer(() => request(() => api.fetchOrders()))
}

export class GetOrder extends Query.Service<GetOrder>()("shop/GetOrder", {
  args: { id: Schema.Number, choice: Schema.Number },
  success: OrderDetail,
  error: ApiError,
  ...uncached
}) {
  static readonly layer = this.toLayer(({ id }) => request(() => api.fetchOrder(id)))
}

/**
 * Draws a query's result. A background refetch keeps the data it had, even if
 * it fails; asking again after a first failure shows `loading`.
 */
export const matchResult = <A, L, F, R>(result: AsyncResult.AsyncResult<A, ApiError>, cases: {
  readonly loading: () => L
  readonly failed: (message: string) => F
  readonly ready: (value: A) => R
}): L | F | R => {
  const value = AsyncResult.value(result)
  if (Option.isSome(value)) return cases.ready(value.value)
  if (result.waiting) return cases.loading()
  return AsyncResult.match(result, {
    onInitial: () => cases.loading(),
    onFailure: () =>
      cases.failed(Option.match(AsyncResult.error(result), {
        onNone: () => "something went wrong",
        onSome: (error) => error.message
      })),
    onSuccess: ({ value }) => cases.ready(value)
  })
}
