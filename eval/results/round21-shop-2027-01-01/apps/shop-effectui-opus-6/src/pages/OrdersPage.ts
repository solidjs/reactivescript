import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Cancellations, CancellationsRequest } from "../Cancellations.ts"
import { Cart, CartRequest } from "../Cart.ts"
import { Line, type Order, type OrderFailure, usd } from "../domain.ts"
import { GetOrder, ListOrders } from "../server.ts"

const OrdersPageMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancel: { id: Schema.Number },
  ClickedReorder: { id: Schema.Number, lines: Schema.Array(Line) }
})

export const OrdersPage = Html.component({
  name: "OrdersPage",
  props: Schema.Struct({ visit: Schema.Number }),
  model: Schema.Struct({
    selected: Schema.NullOr(Schema.Number),
    // Counts the times this visit asked for an order's lines.
    asked: Schema.Number,
    // The last declines already dealt with: selecting another order, a cancel
    // and a reorder each move these on, and only later declines show.
    seenCancel: Schema.Number,
    seenReorder: Schema.Number
  }),
  message: OrdersPageMessage,
  reads: { cart: Cart, cancellations: Cancellations },
  queries: {
    orders: { query: ListOrders, args: ({ props }) => ({ ask: `${props.visit}` }) },
    detail: {
      query: GetOrder,
      args: ({ model, props }) =>
        model.selected === null ? undefined : { id: model.selected, ask: `${props.visit}.${model.asked}` },
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ selected: null, asked: 0, seenCancel: 0, seenReorder: 0 }),
  update: ($, message) => {
    const seen = {
      seenCancel: $.reads.cancellations.failureSeq,
      seenReorder: $.reads.cart.failureSeq
    }
    return OrdersPageMessage.match(message, {
      ClickedOrder: ({ id }) =>
        id === $.model.selected
          ? $.set($.model)
          : $.evolve({ selected: id, asked: (n) => n + 1, ...seen }),
      ClickedCancel: ({ id }) =>
        $.evolve(seen).send(Cancellations, CancellationsRequest.ClickedCancel({ orderId: id })),
      ClickedReorder: ({ id, lines }) =>
        $.evolve(seen).send(Cart, CartRequest.ClickedReorder({ orderId: id, lines }))
    })
  },
  view: (h, model) => {
    const { cancellations, cart } = h.reads
    const statusOf = (order: Order) => cancellations.orderIds.includes(order.id) ? "cancelled" : order.status
    const failureOf = (failures: ReadonlyArray<OrderFailure>, seen: number) =>
      failures.find((failure) => failure.orderId === model.selected && failure.seq > seen)
    const alert = (text: string) => h.p.key(text).attr("role", "alert").children(text)

    const orders = AsyncResult.isSuccess(h.queries.orders) ? h.queries.orders.value : []
    const selected = orders.find((order) => order.id === model.selected)
    const cancelFailure = failureOf(cancellations.failures, model.seenCancel)
    const reorderFailure = failureOf(cart.reorderFailures, model.seenReorder)

    return h.section.attr("aria-label", "Orders").children(
      h.div.attr("data-testid", "orders").children(
        AsyncResult.builder(h.queries.orders)
          .onInitial(() => h.p("loading orders"))
          .onError((error) => alert(`orders error: ${error.message}`))
          .onSuccess((orders) =>
            h.ul(orders.map((order) =>
              h.li.key(`${order.id}`).children(
                h.button
                  .attrs({
                    type: "button",
                    "data-testid": "order",
                    "aria-pressed": `${order.id === model.selected}`
                  })
                  .on("click", OrdersPageMessage.ClickedOrder({ id: order.id }))
                  .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(order)}`)
              )
            ))
          )
          .orNull()
      ),
      h.div.attr("data-testid", "order-detail").children(
        selected === undefined ? h.p.key("none").children("select an order") : [
          h.h2.key("title").children(`order #${selected.id}`),
          h.p.key("status").children(statusOf(selected)),
          statusOf(selected) === "placed" &&
          h.button.key("cancel").attrs({ type: "button", "data-testid": "cancel" })
            .on("click", OrdersPageMessage.ClickedCancel({ id: selected.id }))
            .children("cancel"),
          cancelFailure && alert(`cancel error: ${cancelFailure.message}`),
          AsyncResult.builder(h.queries.detail)
            .onInitial(() => h.p.key("loading").children("loading order"))
            .onError((error) => alert(`order error: ${error.message}`))
            .onSuccess(({ lines }) =>
              h.div.key("lines").children(
                h.ul(lines.map((line) =>
                  h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
                )),
                h.button.attrs({ type: "button", "data-testid": "reorder" })
                  .disabled(!cart.editable)
                  .on("click", OrdersPageMessage.ClickedReorder({ id: selected.id, lines }))
                  .children("reorder")
              )
            )
            .orNull(),
          reorderFailure && alert(`reorder error: ${reorderFailure.message}`)
        ]
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(ListOrders.layer, GetOrder.layer)))
