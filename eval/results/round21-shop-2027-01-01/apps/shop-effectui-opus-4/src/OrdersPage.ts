import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { request } from "./backend.ts"
import { Order, OrderLines, usd } from "./domain.ts"

const Orders = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { orders: Schema.Array(Order) }
})

const Detail = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { order: OrderLines }
})

const OrdersPageMessage = UiSchema.TaggedEnum({
  ChangedOrdersPlaced: {},
  SucceededLoadOrders: { ask: Schema.Number, orders: Schema.Array(Order) },
  FailedLoadOrders: { ask: Schema.Number, message: Schema.String },
  ClickedOrder: { id: Schema.Number },
  SucceededLoadOrder: { ask: Schema.Number, order: OrderLines },
  FailedLoadOrder: { ask: Schema.Number, message: Schema.String },
  ClickedCancel: { id: Schema.Number },
  ClickedReorder: { order: OrderLines }
})

export const OrdersPageEvents = UiSchema.TaggedEnum({
  Selected: { id: Schema.Number },
  RequestedCancel: { id: Schema.Number },
  RequestedReorder: { order: OrderLines }
})

class LoadOrders extends Command.Service<LoadOrders>()("orders/LoadOrders", {
  args: { ask: Schema.Number },
  success: OrdersPageMessage
}) {
  static readonly layer = this.toLayer(({ ask }) =>
    request(() => Api.fetchOrders(), {
      onSuccess: (orders) => OrdersPageMessage.SucceededLoadOrders({ ask, orders }),
      onFailure: (message) => OrdersPageMessage.FailedLoadOrders({ ask, message })
    })
  )
}

class LoadOrder extends Command.Service<LoadOrder>()("orders/LoadOrder", {
  args: { id: Schema.Number, ask: Schema.Number },
  success: OrdersPageMessage
}) {
  static readonly layer = this.toLayer(({ id, ask }) =>
    request(() => Api.fetchOrder(id), {
      onSuccess: (order) => OrdersPageMessage.SucceededLoadOrder({ ask, order }),
      onFailure: (message) => OrdersPageMessage.FailedLoadOrder({ ask, message })
    })
  )
}

const OrdersPageDef = Html.component({
  name: "OrdersPage",
  props: Schema.Struct({
    /** Orders cancelled here, answered or not. They win over the list, which may be older. */
    cancelled: Schema.Array(Schema.Number),
    cancelError: Schema.NullOr(Schema.String),
    reorderError: Schema.NullOr(Schema.String),
    /** How many orders this app has placed. One more makes the list stale. */
    ordersPlaced: Schema.Number,
    /** Nothing may change the cart now. */
    locked: Schema.Boolean
  }),
  model: Schema.Struct({
    orders: Orders,
    /** The latest list request, and the one whose answer is shown. */
    ordersAsk: Schema.Number,
    ordersShown: Schema.Number,
    selected: Schema.NullOr(Schema.Number),
    detail: Detail,
    /** The latest detail request. An answer to an earlier one is ignored. */
    detailAsk: Schema.Number
  }),
  message: OrdersPageMessage,
  events: OrdersPageEvents,
  restore: false
})

const detailView = OrdersPageDef.fragment((h, order: Order, detail: typeof Detail.Type) =>
  h.div(
    h.h2(`order #${order.id}`),
    h.p(order.status),
    Detail.match(detail, {
      Loading: () => h.p("loading order"),
      Failed: ({ message }) => h.p.attr("role", "alert").children(`order error: ${message}`),
      Loaded: ({ order: { lines } }) =>
        h.ul(lines.map((line) =>
          h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
        ))
    }),
    order.status === "placed" &&
      h.button.attrs({ type: "button", "data-testid": "cancel" })
        .on("click", OrdersPageMessage.ClickedCancel({ id: order.id }))
        .children("Cancel order"),
    detail._tag === "Loaded" &&
      h.button.attrs({ type: "button", "data-testid": "reorder" })
        .disabled(h.props.locked)
        .on("click", OrdersPageMessage.ClickedReorder({ order: detail.order }))
        .children("Order again"),
    h.props.cancelError !== null && h.p.attr("role", "alert").children(`cancel error: ${h.props.cancelError}`),
    h.props.reorderError !== null && h.p.attr("role", "alert").children(`reorder error: ${h.props.reorderError}`)
  )
)

export const OrdersPage = OrdersPageDef.make({
  init: ($) =>
    $.set({
      orders: Orders.Loading(),
      ordersAsk: 1,
      ordersShown: 0,
      selected: null,
      detail: Detail.Loading(),
      detailAsk: 0
    }).run(LoadOrders.make({ ask: 1 })),
  onPropsChange: (props, previous) =>
    props.ordersPlaced === previous.ordersPlaced ? undefined : OrdersPageMessage.ChangedOrdersPlaced(),
  update: {
    // The list on screen stays until the new one is ready.
    ChangedOrdersPlaced: ($) => {
      const ask = $.model.ordersAsk + 1
      return $.evolve({ ordersAsk: ask }).run(LoadOrders.make({ ask }))
    },
    SucceededLoadOrders: ($, { ask, orders }) =>
      ask > $.model.ordersShown ? $.evolve({ orders: Orders.Loaded({ orders }), ordersShown: ask }) : $.model,
    FailedLoadOrders: ($, { ask, message }) =>
      ask === $.model.ordersAsk && $.model.orders._tag !== "Loaded"
        ? $.evolve({ orders: Orders.Failed({ message }) })
        : $.model,
    ClickedOrder: ($, { id }) => {
      const same = id === $.model.selected
      // Clicking the selected order again only retries lines that failed.
      if (same && $.model.detail._tag !== "Failed") return $.model
      const ask = $.model.detailAsk + 1
      const next = $.evolve({ selected: id, detail: Detail.Loading(), detailAsk: ask })
        .run(LoadOrder.make({ id, ask }))
      return same ? next : next.emit(OrdersPageEvents.Selected({ id }))
    },
    SucceededLoadOrder: ($, { ask, order }) =>
      ask === $.model.detailAsk ? $.evolve({ detail: Detail.Loaded({ order }) }) : $.model,
    FailedLoadOrder: ($, { ask, message }) =>
      ask === $.model.detailAsk ? $.evolve({ detail: Detail.Failed({ message }) }) : $.model,
    ClickedCancel: ($, { id }) => $.emit(OrdersPageEvents.RequestedCancel({ id })),
    ClickedReorder: ($, { order }) => $.emit(OrdersPageEvents.RequestedReorder({ order }))
  },
  view: (h, model) => {
    const orders = model.orders._tag === "Loaded"
      ? model.orders.orders.map((order): Order =>
        h.props.cancelled.includes(order.id) ? { ...order, status: "cancelled" } : order
      )
      : []
    const selected = orders.find((order) => order.id === model.selected)
    return h.section.attr("aria-label", "Orders").children(
      h.div.attrs({ "data-testid": "orders", "aria-busy": `${model.orders._tag === "Loading"}` }).children(
        Orders.match(model.orders, {
          Loading: () => h.p("loading orders"),
          Failed: ({ message }) => h.p.attr("role", "alert").children(`orders error: ${message}`),
          Loaded: () =>
            h.ul(orders.map((order) =>
              h.li.key(`${order.id}`).children(
                h.button
                  .attrs({ type: "button", "data-testid": "order", "aria-pressed": `${order.id === model.selected}` })
                  .on("click", OrdersPageMessage.ClickedOrder({ id: order.id }))
                  .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${order.status}`)
              )
            ))
        })
      ),
      h.div.attr("data-testid", "order-detail").children(
        selected === undefined ? h.p("select an order") : detailView(h, selected, model.detail)
      )
    )
  }
}).pipe(Component.provide([LoadOrders.layer, LoadOrder.layer]))
