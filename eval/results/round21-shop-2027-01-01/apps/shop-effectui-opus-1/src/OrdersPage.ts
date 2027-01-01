import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { ApiError, call, Line, Order, OrderDetail, OrdersTag, usd } from "./domain.ts"
import { Store, StoreRequest } from "./store.ts"

// As on the shop page, `visit` and `ask` make each opening and choice load.
class ListOrders extends Query.Service<ListOrders>()("shop/ListOrders", {
  args: { visit: Schema.Number },
  success: Schema.Array(Order),
  error: ApiError,
  staleTime: "Infinity",
  idleTimeToLive: 0,
  tags: [OrdersTag]
}) {
  static readonly layer = this.toLayer(() => call(api.fetchOrders))
}

class GetOrder extends Query.Service<GetOrder>()("shop/GetOrder", {
  args: { id: Schema.Number, visit: Schema.Number, ask: Schema.Number },
  success: OrderDetail,
  error: ApiError,
  staleTime: "Infinity",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchOrder(id)))
}

const OrdersPageMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancel: { orderId: Schema.Number },
  ClickedReorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
})

export const OrdersPage = Html.component({
  name: "OrdersPage",
  props: Schema.Struct({ visit: Schema.Number }),
  model: Schema.Struct({ selected: Schema.NullOr(Schema.Number), ask: Schema.Number }),
  message: OrdersPageMessage,
  reads: { store: Store },
  queries: {
    orders: { query: ListOrders, args: ({ props }) => ({ visit: props.visit }) },
    detail: {
      query: GetOrder,
      args: ({ props, model }) =>
        model.selected === null ? undefined : { id: model.selected, visit: props.visit, ask: model.ask },
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ selected: null, ask: 0 }),
  update: {
    ClickedOrder: ($, { id }) => {
      if (id !== $.model.selected) {
        return $.evolve({ selected: id, ask: (ask) => ask + 1 }).send(Store, StoreRequest.SelectedOrder())
      }
      // Clicking the open order again asks again for lines that failed to load.
      return AsyncResult.isFailure($.queries.detail) ? $.evolve({ ask: (ask) => ask + 1 }) : $.model
    },
    ClickedCancel: ($, { orderId }) => $.send(Store, StoreRequest.ClickedCancel({ orderId })),
    ClickedReorder: ($, { orderId, lines }) => $.send(Store, StoreRequest.ClickedReorder({ orderId, lines }))
  },
  view: (h, { selected }) => {
    const { cancelled, orderErrors, canChange } = h.reads.store
    const statusOf = (order: Order) => cancelled.includes(order.id) ? "cancelled" : order.status

    const list = (orders: ReadonlyArray<Order>) =>
      h.ul(orders.map((order) =>
        h.li.key(`${order.id}`).children(
          h.button
            .attrs({ type: "button", "data-testid": "order", "aria-pressed": `${order.id === selected}` })
            .on("click", OrdersPageMessage.ClickedOrder({ id: order.id }))
            .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(order)}`)
        )
      ))
    const listFailed = (reason: string) => h.p.attr("role", "alert").children(`orders error: ${reason}`)

    const detail = (orderId: number) => {
      const orders = AsyncResult.getOrElse(h.queries.orders, (): ReadonlyArray<Order> => [])
      const order = orders.find(({ id }) => id === orderId)
      const status = order === undefined ? null : statusOf(order)
      const failed = (reason: string) => h.p.attr("role", "alert").children(`order error: ${reason}`)
      return h.div.key(`${orderId}`).children(
        h.h2(`order #${orderId}${status === null ? "" : ` · ${status}`}`),
        status === "placed" &&
          h.button.attrs({ type: "button", "data-testid": "cancel" })
            .on("click", OrdersPageMessage.ClickedCancel({ orderId }))
            .children("cancel"),
        AsyncResult.matchWithError(h.queries.detail, {
          onInitial: () => h.p("loading order"),
          onError: ({ reason }) => failed(reason),
          onDefect: (defect) => failed(String(defect)),
          onSuccess: ({ value: { lines } }) =>
            h.div(
              h.ul(lines.map(({ sku, name, qty }) =>
                h.li.key(sku).attr("data-testid", "order-line").children(`${name} × ${qty}`)
              )),
              h.button.attrs({ type: "button", "data-testid": "reorder" })
                .disabled(!canChange)
                .on("click", OrdersPageMessage.ClickedReorder({ orderId, lines }))
                .children("reorder")
            )
        }),
        orderErrors.filter((error) => error.orderId === orderId).map(({ kind, reason }) =>
          h.p.key(kind).attr("role", "alert").children(`${kind} error: ${reason}`)
        )
      )
    }

    return h.section.attr("aria-label", "Orders").children(
      h.div.attr("data-testid", "orders").children(
        AsyncResult.matchWithError(h.queries.orders, {
          onInitial: () => h.p("loading orders"),
          onSuccess: ({ value }) => list(value),
          onError: ({ reason }, { previousSuccess }) =>
            previousSuccess._tag === "Some" ? list(previousSuccess.value.value) : listFailed(reason),
          onDefect: (defect) => listFailed(String(defect))
        })
      ),
      h.div.attr("data-testid", "order-detail").children(
        selected === null ? h.p("select an order") : detail(selected)
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(ListOrders.layer, GetOrder.layer)))
