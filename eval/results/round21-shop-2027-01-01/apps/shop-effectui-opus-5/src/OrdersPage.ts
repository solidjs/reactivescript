import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Line, type Order, usd } from "./domain.ts"
import { GetOrder, ListOrders, matchResult } from "./queries.ts"
import { ShopStore, statusOf } from "./ShopStore.ts"

const OrdersPageMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancelOrder: { id: Schema.Number },
  ClickedReorder: { id: Schema.Number, lines: Schema.Array(Line) }
})

const OrdersPageDef = Html.component({
  name: "OrdersPage",
  model: Schema.Struct({ selected: Schema.NullOr(Schema.Number), choice: Schema.Number }),
  message: OrdersPageMessage,
  restore: false,
  reads: { shop: ShopStore },
  queries: {
    orders: { query: ListOrders, args: () => ({}) },
    order: {
      query: GetOrder,
      args: ({ model }) => model.selected === null ? undefined : { id: model.selected, choice: model.choice },
      dropPrevious: true
    }
  }
})

const detailView = OrdersPageDef.fragment((h, order: Order) => {
  const { canChange, cancelError, cancelled, reorderError, viewedOrder } = h.reads.shop
  const status = statusOf(order, cancelled)
  const { id } = order
  return h.div.key(`${id}`).children(
    h.p(`order #${id} · ${status}`),
    status === "placed" &&
      h.button.attrs({ type: "button", "data-testid": "cancel" })
        .on("click", OrdersPageMessage.ClickedCancelOrder({ id }))
        .children("cancel"),
    matchResult(h.queries.order, {
      loading: () => h.p("loading order"),
      failed: (message) => h.p.attr("role", "alert").children(`order error: ${message}`),
      ready: ({ lines }) =>
        h.div(
          h.ul(lines.map((line) =>
            h.li.key(line.sku).attr("data-testid", "order-line").children(`${line.name} × ${line.qty}`)
          )),
          h.button.attrs({ type: "button", "data-testid": "reorder" })
            .disabled(!canChange)
            .on("click", OrdersPageMessage.ClickedReorder({ id, lines }))
            .children("reorder")
        )
    }),
    viewedOrder === id && cancelError !== null &&
      h.p.attr("role", "alert").children(`cancel error: ${cancelError}`),
    viewedOrder === id && reorderError !== null &&
      h.p.attr("role", "alert").children(`reorder error: ${reorderError}`)
  )
})

export const OrdersPage = OrdersPageDef.make({
  init: () => ({ selected: null, choice: 0 }),
  update: {
    ClickedOrder: ($, { id }) =>
      id === $.model.selected
        ? $.model
        : $.evolve({ selected: id, choice: (choice) => choice + 1 }).send(ShopStore, { _tag: "SelectedOrder", id }),
    ClickedCancelOrder: ($, message) => $.send(ShopStore, message),
    ClickedReorder: ($, message) => $.send(ShopStore, message)
  },
  view: (h, model) => {
    const { cancelled } = h.reads.shop
    const orders = AsyncResult.getOrElse(h.queries.orders, (): ReadonlyArray<Order> => [])
    const selected = orders.find((order) => order.id === model.selected)
    return h.section.attr("aria-label", "Orders").children(
      h.div.attr("data-testid", "orders").children(
        matchResult(h.queries.orders, {
          loading: () => h.p("loading orders"),
          failed: (message) => h.p.attr("role", "alert").children(`orders error: ${message}`),
          ready: (orders) =>
            h.ul(orders.map((order) =>
              h.li.key(`${order.id}`).children(
                h.button
                  .attrs({ type: "button", "data-testid": "order", "aria-pressed": `${order.id === model.selected}` })
                  .on("click", OrdersPageMessage.ClickedOrder({ id: order.id }))
                  .children(
                    `#${order.id} · ${order.items} items · ${usd(order.total)} · ${statusOf(order, cancelled)}`
                  )
              )
            ))
        })
      ),
      h.div.attr("data-testid", "order-detail").children(
        selected === undefined ? h.p("select an order") : detailView(h, selected)
      )
    )
  }
})
