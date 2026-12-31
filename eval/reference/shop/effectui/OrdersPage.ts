import { Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartMessage, CartProvider, reorderFields } from "./cart.ts"
import { cartOf } from "./CartBits.ts"
import { CancelOrder, GetCart, GetOrder, GetOrders, usd } from "./server.ts"

const OrdersMessage = UiSchema.TaggedEnum({
  ClickedOrder: { id: Schema.Number },
  ClickedCancel: { id: Schema.Number },
  ClickedReorder: reorderFields,
  Settled: {},
  DeclinedCancel: { visit: Schema.Number, reason: Schema.String }
})

const errorOf = <A>(r: AsyncResult.AsyncResult<A, string>) => Option.getOrElse(AsyncResult.error(r), () => "failed")

const OrdersPageNoDeps = Html.component({
  name: "OrdersPage",
  model: Schema.Struct({
    // this opening of the page; with `visit`, it names one selection, whose reorder error the cart keeps
    page: Schema.String,
    selected: Schema.NullOr(Schema.Number),
    // counts selections: a cancel's error belongs to the selection it was made in
    visit: Schema.Number,
    cancelError: Schema.NullOr(Schema.Struct({ visit: Schema.Number, message: Schema.String }))
  }),
  message: OrdersMessage,
  reads: { cart: CartProvider },
  queries: {
    cart: { query: GetCart, args: () => ({}) },
    orders: { query: GetOrders, args: () => ({}) },
    // another order's lines would mislead while the selected one loads
    detail: { query: GetOrder, args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }), dropPrevious: true }
  }
}).make({
  init: () => ({ page: Math.random().toString(36).slice(2), selected: null, visit: 0, cancelError: null }),
  update: {
    ClickedOrder: ($, { id }) => $.evolve({ selected: id, visit: (v) => v + 1, cancelError: null }),
    // issued by the page, not the detail, so selecting another order doesn't stop it
    ClickedCancel: ($, { id }) =>
      $.evolve({ cancelError: null }).run(CancelOrder.make({ id }).pipe(Command.match({
        onSuccess: () => OrdersMessage.Settled(),
        onFailure: (reason: string) => OrdersMessage.DeclinedCancel({ visit: $.model.visit, reason })
      }))),
    ClickedReorder: ($, { id, lines, token }) => $.send(CartProvider, CartMessage.ClickedReorder({ id, lines, token })),
    Settled: ($) => $.model,
    DeclinedCancel: ($, { visit, reason }) => $.evolve({ cancelError: { visit, message: reason } })
  },
  view: (h, model) => {
    const r = h.queries.orders
    const rows = AsyncResult.isSuccess(r) ? r.value : undefined
    const row = rows?.find((o) => o.id === model.selected)
    const token = `${model.page}:${model.visit}`
    const canChange = cartOf(h.queries.cart) !== undefined && !h.reads.cart.placing

    const detail = () => {
      if (row === undefined) return h.p("select an order")
      const d = h.queries.detail
      const cancelError = model.cancelError !== null && model.cancelError.visit === model.visit ? model.cancelError.message : null
      const reorderError = h.reads.cart.reorderError?.token === token ? h.reads.cart.reorderError.message : null
      return h.div(
        h.h2(`order #${row.id}`),
        h.p(row.status),
        AsyncResult.isSuccess(d)
          ? h.div(
            h.ul(d.value.lines.map((l) => h.li.key(l.sku).attr("data-testid", "order-line").children(`${l.name} × ${l.qty}`))),
            row.status === "placed" &&
              h.button.attr("data-testid", "cancel").on("click", OrdersMessage.ClickedCancel({ id: row.id })).children("cancel"),
            " ",
            h.button.attr("data-testid", "reorder").disabled(!canChange)
              .on("click", OrdersMessage.ClickedReorder({ id: row.id, lines: d.value.lines, token })).children("reorder")
          )
          : AsyncResult.isFailure(d) && !d.waiting
          ? h.p(`order error: ${errorOf(d)}`)
          : h.p("loading order"),
        cancelError !== null && h.p(`cancel error: ${cancelError}`),
        reorderError !== null && h.p(`reorder error: ${reorderError}`)
      )
    }

    return h.section(
      h.div.attr("data-testid", "orders").children(
        rows !== undefined
          ? h.ul(rows.map((o) =>
            h.li.key(String(o.id)).children(
              h.button.attr("data-testid", "order").on("click", OrdersMessage.ClickedOrder({ id: o.id }))
                .children(`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`)
            )
          ))
          : AsyncResult.isFailure(r) && !r.waiting
          ? h.p(`orders error: ${errorOf(r)}`)
          : h.p("loading orders")
      ),
      h.div.attr("data-testid", "order-detail").children(detail())
    )
  }
})

// The page's cancels end with the page; the list and the detail are dropped when nothing watches them (server.ts).
export const OrdersPage = OrdersPageNoDeps.pipe(Component.provide(Layer.mergeAll(GetOrders.layer, GetOrder.layer, CancelOrder.layer)))
