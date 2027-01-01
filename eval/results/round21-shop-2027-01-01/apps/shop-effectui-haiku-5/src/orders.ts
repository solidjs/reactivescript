// The orders page: the list, one selected order's lines, cancelling and
// ordering again. It is discarded when the page is left.
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { CartMessage, CartProvider, Line } from "./cart"
import { reasonOf, usd } from "./money"

const Status = Schema.Literals(["placed", "cancelled"])

const Order = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: Status
})
type Order = typeof Order.Type

const OrdersMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancel: {},
  ClickedReorder: {},
  SucceededFetchOrders: { orders: Schema.Array(Order) },
  FailedFetchOrders: { reason: Schema.String },
  SucceededFetchOrder: { id: Schema.Number, lines: Schema.Array(Line) },
  FailedFetchOrder: { id: Schema.Number, reason: Schema.String },
  SucceededCancelOrder: { id: Schema.Number },
  FailedCancelOrder: { id: Schema.Number, reason: Schema.String }
})

const OrdersModel = Schema.Struct({
  orders: Schema.Array(Order),
  loading: Schema.Boolean,
  listError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  detailLoading: Schema.Boolean,
  detailError: Schema.NullOr(Schema.String),
  lines: Schema.Array(Line),
  cancelError: Schema.NullOr(Schema.String)
})

const FetchOrders = Command.make("orders/FetchOrders", {}, () =>
  Effect.tryPromise({ try: () => Api.fetchOrders(), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: (orders) => OrdersMessage.SucceededFetchOrders({ orders }),
      onFailure: (reason) => OrdersMessage.FailedFetchOrders({ reason })
    })
  ))

// A new selection interrupts the detail still loading for the last one.
const FetchOrder = Command.make("orders/FetchOrder", { args: { id: Schema.Number }, mode: "switch" }, ({ id }) =>
  Effect.tryPromise({ try: () => Api.fetchOrder(id), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: ({ lines }) => OrdersMessage.SucceededFetchOrder({ id, lines }),
      onFailure: (reason) => OrdersMessage.FailedFetchOrder({ id, reason })
    })
  ))

const CancelOrder = Command.make("orders/CancelOrder", { args: { id: Schema.Number } }, ({ id }) =>
  Effect.tryPromise({ try: () => Api.cancelOrder(id), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: () => OrdersMessage.SucceededCancelOrder({ id }),
      onFailure: (reason) => OrdersMessage.FailedCancelOrder({ id, reason })
    })
  ))

const withStatus = (orders: ReadonlyArray<Order>, id: number, status: Order["status"]): Array<Order> =>
  orders.map((order) => (order.id === id ? { ...order, status } : order))

export const OrdersPage = Html.component({
  name: "OrdersPage",
  model: OrdersModel,
  message: OrdersMessage,
  reads: { cart: CartProvider }
}).make({
  init: ($) =>
    $.set({
      orders: [],
      loading: true,
      listError: null,
      selected: null,
      detailLoading: false,
      detailError: null,
      lines: [],
      cancelError: null
    }).run(FetchOrders.make()),
  update: {
    ClickedOrder: ($, { id }) =>
      $.set({
        ...$.model,
        selected: id,
        detailLoading: true,
        detailError: null,
        lines: [],
        cancelError: null
      })
        .send(CartProvider, CartMessage.SelectedOrder({ id }))
        .run(FetchOrder.make({ id })),
    ClickedCancel: ($) => {
      const id = $.model.selected
      const order = $.model.orders.find((o) => o.id === id)
      if (id === null || order === undefined || order.status !== "placed") return $.model
      return $.set({
        ...$.model,
        orders: withStatus($.model.orders, id, "cancelled"),
        cancelError: null
      })
        .send(CartProvider, CartMessage.StartedCancelOrder())
        .run(CancelOrder.make({ id }))
    },
    ClickedReorder: ($) => {
      const id = $.model.selected
      if (id === null || $.model.detailLoading || $.model.lines.length === 0) return $.model
      return $.set({ ...$.model, cancelError: null })
        .send(CartProvider, CartMessage.ClickedReorder({ id, lines: $.model.lines }))
    },
    SucceededFetchOrders: ($, { orders }) => ({ ...$.model, loading: false, orders }),
    FailedFetchOrders: ($, { reason }) => ({ ...$.model, loading: false, listError: reason }),
    SucceededFetchOrder: ($, { id, lines }) =>
      id === $.model.selected ? { ...$.model, detailLoading: false, lines } : $.model,
    FailedFetchOrder: ($, { id, reason }) =>
      id === $.model.selected ? { ...$.model, detailLoading: false, detailError: reason } : $.model,
    SucceededCancelOrder: ($) => $.model,
    FailedCancelOrder: ($, { id, reason }) => ({
      ...$.model,
      orders: withStatus($.model.orders, id, "placed"),
      cancelError: id === $.model.selected ? reason : $.model.cancelError
    })
  },
  view: (h, model) => {
    const cart = h.reads.cart
    const selected: Order | undefined = model.orders.find((o) => o.id === model.selected)
    return h.section(
      cart.changeError !== null &&
        h.p.attr("data-testid", "change-error").attr("role", "alert").children(
          `change error: ${cart.changeError.reason}`
        ),
      h.div.attr("data-testid", "orders").children(
        model.loading
          ? h.p("loading orders")
          : model.listError !== null
          ? h.p(`orders error: ${model.listError}`)
          : h.ul(
            model.orders.map((order) =>
              h.li.key(String(order.id)).children(
                h.button
                  .attr("data-testid", "order")
                  .attr("aria-pressed", `${order.id === model.selected}`)
                  .on("click", OrdersMessage.ClickedOrder({ id: order.id }))
                  .children(`#${order.id} · ${order.items} items · ${usd(order.total)} · ${order.status}`)
              )
            )
          )
      ),
      h.div.attr("data-testid", "order-detail").children(
        model.selected === null
          ? "select an order"
          : h.div(
            h.p(`order #${model.selected}` + (selected !== undefined ? ` · ${selected.status}` : "")),
            model.detailLoading
              ? h.p("loading order")
              : model.detailError !== null
              ? h.p(`order error: ${model.detailError}`)
              : h.ul(
                model.lines.map((line) =>
                  h.li.key(line.sku).children(
                    h.span.attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
                  )
                )
              ),
            selected !== undefined && selected.status === "placed" &&
              h.button.attr("data-testid", "cancel").on("click", OrdersMessage.ClickedCancel()).children("cancel"),
            model.cancelError !== null &&
              h.p.attr("data-testid", "cancel-error").attr("role", "alert").children(
                `cancel error: ${model.cancelError}`
              ),
            !model.detailLoading && model.detailError === null && model.lines.length > 0 &&
              h.button
                .attr("data-testid", "reorder")
                .disabled(cart.blocked)
                .on("click", OrdersMessage.ClickedReorder())
                .children("reorder"),
            cart.reorderError !== null && cart.reorderError.id === model.selected &&
              h.p.attr("data-testid", "reorder-error").attr("role", "alert").children(
                `reorder error: ${cart.reorderError.reason}`
              )
          )
      )
    )
  }
})
