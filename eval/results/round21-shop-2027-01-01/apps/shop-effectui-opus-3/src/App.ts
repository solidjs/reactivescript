import { Effect, Layer, Schema } from "effect"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import {
  Cart,
  CartChange,
  emptyCart,
  Line,
  OrdersTag,
  PendingChange,
  PlacedOrder,
  Product,
  quantityOf,
  showCart,
  usd
} from "./domain.ts"
import { OrdersPage } from "./OrdersPage.ts"
import { call } from "./queries.ts"
import { ShopPage } from "./ShopPage.ts"

const Page = Schema.Literals(["shop", "cart", "orders"])

const ServerCart = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  /** The server's last answer. */
  Loaded: { cart: Cart }
})

const Ordering = UiSchema.TaggedEnum({
  Idle: {},
  Placing: {},
  Placed: { order: PlacedOrder },
  Declined: { reason: Schema.String }
})

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },

  SucceededLoadCart: { cart: Cart },
  FailedLoadCart: { reason: Schema.String },
  ClickedRetryCart: {},

  RequestedAdd: { product: Product },
  ClickedStep: { sku: Schema.String, by: Schema.Number },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { text: Schema.String },
  SubmittedPromoForm: {},
  ClickedRemovePromo: {},
  SucceededChangeCart: { pending: PendingChange, cart: Cart },
  FailedChangeCart: { pending: PendingChange, reason: Schema.String },

  ClickedPlaceOrder: {},
  SucceededPlaceOrder: { order: PlacedOrder },
  FailedPlaceOrder: { reason: Schema.String },

  RequestedSelectOrder: { id: Schema.Number },
  RequestedCancelOrder: { id: Schema.Number },
  SucceededCancelOrder: {},
  FailedCancelOrder: { id: Schema.Number, reason: Schema.String },
  RequestedReorder: { id: Schema.Number, lines: Schema.Array(Line) }
})

// The app issues every write, since each outlives the page it was made on.

class LoadCart extends Command.Service<LoadCart>()("shop/LoadCart", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    call(() => api.fetchCart()).pipe(Effect.match({
      onSuccess: (cart) => AppMessage.SucceededLoadCart({ cart }),
      onFailure: ({ message }) => AppMessage.FailedLoadCart({ reason: message })
    }))
  )
}

// One Command for every change, so that answers reach `update` in the order
// they arrive, which is the order the server handled them in.
class ChangeCart extends Command.Service<ChangeCart>()("shop/ChangeCart", {
  args: { pending: PendingChange },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ pending }) =>
    call(() =>
      CartChange.match(pending.change, {
        SetQuantity: ({ line }) => api.setQuantity(line.sku, line.qty),
        ApplyPromo: ({ code }) => api.applyPromo(code),
        RemovePromo: () => api.removePromo(),
        Reorder: ({ orderId }) => api.reorder(orderId)
      })
    ).pipe(Effect.match({
      onSuccess: (cart) => AppMessage.SucceededChangeCart({ pending, cart }),
      onFailure: ({ message }) => AppMessage.FailedChangeCart({ pending, reason: message })
    }))
  )
}

class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    call(() => api.placeOrder()).pipe(
      // An open orders page lists the new order.
      Effect.tap(() => Query.invalidate(OrdersTag)),
      Effect.match({
        onSuccess: (order) => AppMessage.SucceededPlaceOrder({ order }),
        onFailure: ({ message }) => AppMessage.FailedPlaceOrder({ reason: message })
      })
    )
  )
}

class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => api.cancelOrder(id)).pipe(Effect.match({
      onSuccess: () => AppMessage.SucceededCancelOrder(),
      onFailure: ({ message }) => AppMessage.FailedCancelOrder({ id, reason: message })
    }))
  )
}

const AppModel = Schema.Struct({
  page: Page,
  /** Goes up each time a page opens, so that it starts over. */
  visit: Schema.Number,

  server: ServerCart,
  /** The changes the server hasn't answered, oldest first. */
  pending: Schema.Array(PendingChange),
  nextChange: Schema.Number,
  // An error is cleared as the next change of its kind is made, and set as one
  // is declined. So a change made before a decline never clears its error.
  changeError: Schema.NullOr(Schema.String),

  promoInput: Schema.String,
  promoError: Schema.NullOr(Schema.String),
  ordering: Ordering,

  selectedOrder: Schema.NullOr(Schema.Number),
  cancelled: Schema.Array(Schema.Number),
  cancelError: Schema.NullOr(Schema.String),
  reorderError: Schema.NullOr(Schema.String)
})
type AppModel = typeof AppModel.Type

const AppDef = Html.component({ name: "App", model: AppModel, message: AppMessage })

/** The cart as shown, or `null` while there is none. */
const shownCart = ({ pending, server }: AppModel) => server._tag === "Loaded" ? showCart(server.cart, pending) : null

/** The cart as shown while it may change, or `null` when nothing may change it. */
const openCart = (model: AppModel) => model.ordering._tag === "Placing" ? null : shownCart(model)

const noOrderErrors = { cancelError: null, reorderError: null }

/** A change laid over the cart, and the Command that asks the server for it. */
const makeChange = (model: AppModel, change: CartChange) => {
  const pending: PendingChange = { id: model.nextChange, change }
  return {
    fields: { pending: [...model.pending, pending], nextChange: model.nextChange + 1 },
    command: ChangeCart.make({ pending })
  }
}

const cartPage = AppDef.fragment((h, model: AppModel) => {
  if (model.server._tag === "Loading") return h.section(h.p("loading cart"))
  if (model.server._tag === "Failed") {
    return h.section(
      h.p.attr("role", "alert").children(`cart error: ${model.server.reason}`),
      h.button
        .attrs({ type: "button", "data-testid": "retry-cart" })
        .on("click", AppMessage.ClickedRetryCart())
        .children("retry")
    )
  }

  const { cart } = model.server
  const { ordering, pending } = model
  const shown = showCart(cart, pending)
  const locked = ordering._tag === "Placing"
  const updating = pending.length > 0

  const button = (testId: string, label: string, name: string, message: typeof AppMessage.Type) =>
    h.button
      .attrs({ type: "button", "data-testid": testId, "aria-label": name })
      .disabled(locked)
      .on("click", message)
      .children(label)

  const amount = (id: "subtotal" | "discount" | "delivery" | "total") =>
    h.p.key(id).attr("data-testid", id).children(
      `${id} ${updating ? "updating…" : `${id === "discount" ? "-" : ""}${usd(cart[id])}`}`
    )

  return h.section(
    shown.lines.length === 0
      ? h.p.attr("data-testid", "empty").children("your cart is empty")
      : h.ul(shown.lines.map(({ name, price, qty, sku }) =>
        h.li.key(sku).children(
          h.span.attr("data-testid", "line").children(`${name} × ${qty} · ${usd(price * qty)}`),
          button("minus", "−", `one ${name} less`, AppMessage.ClickedStep({ sku, by: -1 })),
          button("plus", "+", `one ${name} more`, AppMessage.ClickedStep({ sku, by: 1 })),
          button("remove", "remove", `remove ${name}`, AppMessage.ClickedRemove({ sku }))
        )
      )),
    h.div.attr("aria-busy", `${updating}`).children(
      amount("subtotal"),
      shown.promo !== null && amount("discount"),
      amount("delivery"),
      amount("total")
    ),
    h.form.on("submit", AppMessage.SubmittedPromoForm()).children(
      h.input
        .attrs({ type: "text", "data-testid": "promo-input", "aria-label": "Promo code", autocomplete: "off" })
        .value(model.promoInput)
        .on("input", ({ value }) => AppMessage.UpdatedPromoInput({ text: value })),
      h.button.attrs({ type: "submit", "data-testid": "apply" }).disabled(locked).children("apply")
    ),
    h.div(
      h.span.attr("data-testid", "promo").children(
        shown.applying !== null
          ? `applying ${shown.applying}…`
          : shown.promo !== null
          ? `promo ${shown.promo}`
          : "no promo"
      ),
      shown.applying === null && shown.promo !== null &&
        button("remove-promo", "remove", "remove promo", AppMessage.ClickedRemovePromo())
    ),
    model.promoError !== null &&
      h.p.attrs({ "data-testid": "promo-error", role: "alert" }).children(`promo error: ${model.promoError}`),
    h.button
      .attrs({ type: "button", "data-testid": "place-order" })
      .disabled(locked || updating || shown.lines.length === 0)
      .on("click", AppMessage.ClickedPlaceOrder())
      .children("place order"),
    ordering._tag === "Placing" &&
      h.p.attrs({ "data-testid": "order-status", role: "status" }).children("placing order…"),
    ordering._tag === "Placed" &&
      h.p.attrs({ "data-testid": "order-status", role: "status" }).children(
        `order #${ordering.order.id} placed · ${usd(ordering.order.total)}`
      ),
    ordering._tag === "Declined" &&
      h.p.attrs({ "data-testid": "order-error", role: "alert" }).children(`order error: ${ordering.reason}`)
  )
})

export const App = AppDef.make({
  init: ($) =>
    $.set({
      page: "shop",
      visit: 0,
      server: ServerCart.Loading(),
      pending: [],
      nextChange: 0,
      changeError: null,
      promoInput: "",
      promoError: null,
      ordering: Ordering.Idle(),
      selectedOrder: null,
      cancelled: [],
      ...noOrderErrors
    }).run(LoadCart.make()),

  update: {
    ClickedTab: ($, { page }) =>
      page === $.model.page
        ? $.model
        : $.evolve({ page, visit: (n) => n + 1, selectedOrder: null, ...noOrderErrors }),

    SucceededLoadCart: ($, { cart }) => $.evolve({ server: ServerCart.Loaded({ cart }) }),
    FailedLoadCart: ($, { reason }) => $.evolve({ server: ServerCart.Failed({ reason }) }),
    ClickedRetryCart: ($) =>
      $.model.server._tag === "Failed"
        ? $.evolve({ server: ServerCart.Loading() }).run(LoadCart.make())
        : $.model,

    // Quantities are worked out here, from the cart as it is now, so two clicks
    // before a render count as two.
    RequestedAdd: ($, { product: { name, price, sku, stock } }) => {
      const cart = openCart($.model)
      if (cart === null) return $.model
      const qty = quantityOf(cart.lines, sku)
      if (qty >= stock) return $.model
      const { command, fields } = makeChange(
        $.model,
        CartChange.SetQuantity({ line: { sku, name, price, qty: qty + 1 } })
      )
      return $.evolve({ ...fields, changeError: null }).run(command)
    },
    ClickedStep: ($, { by, sku }) => {
      const line = openCart($.model)?.lines.find((line) => line.sku === sku)
      if (line === undefined) return $.model
      const { command, fields } = makeChange(
        $.model,
        CartChange.SetQuantity({ line: { ...line, qty: line.qty + by } })
      )
      return $.evolve({ ...fields, changeError: null }).run(command)
    },
    ClickedRemove: ($, { sku }) => {
      const line = openCart($.model)?.lines.find((line) => line.sku === sku)
      if (line === undefined) return $.model
      const { command, fields } = makeChange($.model, CartChange.SetQuantity({ line: { ...line, qty: 0 } }))
      return $.evolve({ ...fields, changeError: null }).run(command)
    },

    UpdatedPromoInput: ($, { text }) => $.evolve({ promoInput: text }),
    SubmittedPromoForm: ($) => {
      const code = $.model.promoInput.trim()
      if (code === "" || openCart($.model) === null) return $.model
      const { command, fields } = makeChange($.model, CartChange.ApplyPromo({ code }))
      return $.evolve({ ...fields, promoError: null }).run(command)
    },
    ClickedRemovePromo: ($) => {
      const cart = openCart($.model)
      if (cart === null || cart.promo === null || cart.applying !== null) return $.model
      const { command, fields } = makeChange($.model, CartChange.RemovePromo())
      return $.evolve({ ...fields, promoError: null }).run(command)
    },

    SucceededChangeCart: ($, { cart, pending: { change, id } }) =>
      $.evolve({
        server: ServerCart.Loaded({ cart }),
        pending: (pending) => pending.filter((other) => other.id !== id),
        // A different code typed meanwhile stays.
        promoInput: (text) => change._tag === "ApplyPromo" && text.trim() === change.code ? "" : text
      }),
    FailedChangeCart: ($, { pending: { change, id }, reason }) => {
      const pending = $.model.pending.filter((other) => other.id !== id)
      return CartChange.match(change, {
        SetQuantity: () => $.evolve({ pending, changeError: reason }),
        ApplyPromo: () => $.evolve({ pending, promoError: reason }),
        RemovePromo: () => $.evolve({ pending, promoError: reason }),
        Reorder: ({ orderId }) =>
          $.evolve({
            pending,
            reorderError: (error) => $.model.selectedOrder === orderId ? reason : error
          })
      })
    },

    ClickedPlaceOrder: ($) => {
      const cart = openCart($.model)
      return cart === null || cart.lines.length === 0 || $.model.pending.length > 0
        ? $.model
        : $.evolve({ ordering: Ordering.Placing() }).run(PlaceOrder.make())
    },
    SucceededPlaceOrder: ($, { order }) =>
      $.evolve({ server: ServerCart.Loaded({ cart: emptyCart }), ordering: Ordering.Placed({ order }) }),
    FailedPlaceOrder: ($, { reason }) => $.evolve({ ordering: Ordering.Declined({ reason }) }),

    RequestedSelectOrder: ($, { id }) =>
      id === $.model.selectedOrder ? $.model : $.evolve({ selectedOrder: id, ...noOrderErrors }),
    RequestedCancelOrder: ($, { id }) =>
      $.model.cancelled.includes(id)
        ? $.model
        : $.evolve({ cancelled: (ids) => [...ids, id], ...noOrderErrors }).run(CancelOrder.make({ id })),
    // The order stays in `cancelled`: a list asked for before may still say `placed`.
    SucceededCancelOrder: ($) => $.model,
    FailedCancelOrder: ($, { id, reason }) =>
      $.evolve({
        cancelled: (ids) => ids.filter((other) => other !== id),
        cancelError: (error) => $.model.selectedOrder === id ? reason : error
      }),
    RequestedReorder: ($, { id, lines }) => {
      if (openCart($.model) === null) return $.model
      const { command, fields } = makeChange($.model, CartChange.Reorder({ orderId: id, lines }))
      return $.evolve({ ...fields, ...noOrderErrors }).run(command)
    }
  },

  view: (h, model) => {
    const shown = shownCart(model)
    const lines = shown?.lines ?? []
    const locked = openCart(model) === null
    const key = `${model.visit}`

    return h.div(
      h.header(
        h.nav(Page.literals.map((page) =>
          h.button.key(page)
            .attrs({
              type: "button",
              "data-testid": `tab-${page}`,
              "aria-current": page === model.page ? "page" : undefined
            })
            .on("click", AppMessage.ClickedTab({ page }))
            .children(page)
        )),
        h.span.attrs({ "data-testid": "cart-count", role: "status" }).children(
          shown === null ? "cart" : `cart (${lines.reduce((sum, { qty }) => sum + qty, 0)})`
        )
      ),
      model.changeError !== null &&
        h.p.attrs({ "data-testid": "change-error", role: "alert" }).children(`change error: ${model.changeError}`),
      h.main(
        model.page === "shop" &&
          ShopPage(h, {
            key,
            props: { visit: model.visit, lines, locked },
            onEmit: { RequestedAdd: ({ product }) => AppMessage.RequestedAdd({ product }) }
          }),
        model.page === "cart" && cartPage(h, model),
        model.page === "orders" &&
          OrdersPage(h, {
            key,
            props: {
              visit: model.visit,
              selected: model.selectedOrder,
              cancelled: model.cancelled,
              cancelError: model.cancelError,
              reorderError: model.reorderError,
              locked
            },
            onEmit: {
              RequestedSelect: ({ id }) => AppMessage.RequestedSelectOrder({ id }),
              RequestedCancel: ({ id }) => AppMessage.RequestedCancelOrder({ id }),
              RequestedReorder: ({ id, lines }) => AppMessage.RequestedReorder({ id, lines })
            }
          })
      )
    )
  }
}).pipe(
  Component.provide(Layer.mergeAll(LoadCart.layer, ChangeCart.layer, PlaceOrder.layer, CancelOrder.layer))
)
