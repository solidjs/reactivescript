import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Line, Order, usd } from "./domain.ts"
import { failureMessage, GetOrder, ListOrders } from "./queries.ts"

const OrdersPageMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancel: { id: Schema.Number },
  ClickedReorder: { id: Schema.Number, lines: Schema.Array(Line) }
})

export const OrdersPageEvents = UiSchema.TaggedEnum({
  RequestedSelect: { id: Schema.Number },
  RequestedCancel: { id: Schema.Number },
  RequestedReorder: { id: Schema.Number, lines: Schema.Array(Line) }
})

// The app owns the selection, the cancels and their errors: a cancel or a
// reorder outlives this page, and its error belongs to the order it was for.
export const OrdersPage = Html.component({
  name: "OrdersPage",
  props: Schema.Struct({
    visit: Schema.Number,
    selected: Schema.NullOr(Schema.Number),
    /** Orders cancelled here, answered or not. They read `cancelled` whatever the list says. */
    cancelled: Schema.Array(Schema.Number),
    cancelError: Schema.NullOr(Schema.String),
    reorderError: Schema.NullOr(Schema.String),
    /** Whether nothing may change the cart. */
    locked: Schema.Boolean
  }),
  model: Schema.Struct({ attempt: Schema.Number }),
  message: OrdersPageMessage,
  events: OrdersPageEvents,
  queries: {
    orders: { query: ListOrders, args: ({ props }) => ({ visit: props.visit }) },
    order: {
      query: GetOrder,
      args: ({ model, props }) => props.selected === null ? undefined : {
        visit: props.visit,
        attempt: model.attempt,
        id: props.selected
      },
      // One order's lines never stand under another's number.
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ attempt: 0 }),
  update: {
    // A failed load isn't kept: clicking the order again, now or after another,
    // is a fresh attempt.
    ClickedOrder: ($, { id }) =>
      $.evolve({ attempt: (n) => AsyncResult.isFailure($.queries.order) ? n + 1 : n })
        .emit(OrdersPageEvents.RequestedSelect({ id })),
    ClickedCancel: ($, { id }) => $.emit(OrdersPageEvents.RequestedCancel({ id })),
    ClickedReorder: ($, { id, lines }) => $.emit(OrdersPageEvents.RequestedReorder({ id, lines }))
  },
  view: (h) => {
    const { cancelError, cancelled, locked, reorderError, selected } = h.props
    const statusOf = (order: Order) => cancelled.includes(order.id) ? "cancelled" : order.status
    const orders = Option.getOrElse(AsyncResult.value(h.queries.orders), (): ReadonlyArray<Order> => [])

    const lines = (id: number) =>
      AsyncResult.match(h.queries.order, {
        onInitial: () => h.p("loading order"),
        onFailure: ({ cause, waiting }) =>
          waiting
            ? h.p("loading order")
            : h.p.attr("role", "alert").children(`order error: ${failureMessage(cause)}`),
        onSuccess: ({ value, waiting }) =>
          h.div(
            waiting && h.p("loading order"),
            h.ul(value.lines.map((line) =>
              h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
            )),
            h.button
              .attrs({ type: "button", "data-testid": "reorder" })
              .disabled(locked)
              .on("click", OrdersPageMessage.ClickedReorder({ id, lines: value.lines }))
              .children("reorder")
          )
      })

    const detail = (id: number) => {
      const order = orders.find((order) => order.id === id)
      const status = order && statusOf(order)
      return h.div.key(`${id}`).children(
        h.h2(`order #${id}`),
        status && h.p(status),
        lines(id),
        status === "placed" &&
          h.button
            .attrs({ type: "button", "data-testid": "cancel" })
            .on("click", OrdersPageMessage.ClickedCancel({ id }))
            .children("cancel"),
        cancelError !== null && h.p.attr("role", "alert").children(`cancel error: ${cancelError}`),
        reorderError !== null && h.p.attr("role", "alert").children(`reorder error: ${reorderError}`)
      )
    }

    return h.section(
      h.div.attr("data-testid", "orders").children(
        (AsyncResult.isInitial(h.queries.orders) ||
          (AsyncResult.isFailure(h.queries.orders) && h.queries.orders.waiting)) && h.p("loading orders"),
        // A list asked again after an order was placed keeps its rows if that fails.
        AsyncResult.isFailure(h.queries.orders) && !h.queries.orders.waiting && (
          h.p.attr("role", "alert").children(`orders error: ${failureMessage(h.queries.orders.cause)}`)
        ),
        h.ul(orders.map((order) =>
          h.li.key(`${order.id}`).children(
            h.button
              .attrs({ type: "button", "data-testid": "order", "aria-pressed": `${order.id === selected}` })
              .on("click", OrdersPageMessage.ClickedOrder({ id: order.id }))
              .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(order)}`)
          )
        ))
      ),
      h.div.attr("data-testid", "order-detail").children(
        selected === null ? h.p("select an order") : detail(selected)
      )
    )
  }
}).pipe(Component.provide([ListOrders.layer, GetOrder.layer]))
