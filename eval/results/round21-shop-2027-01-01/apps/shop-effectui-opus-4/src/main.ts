import { Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { request } from "./backend.ts"
import {
  Cart,
  CartChange,
  countUnits,
  emptyCart,
  OrderLines,
  PendingChange,
  Product,
  quantityOf,
  showCart,
  type ShownCart,
  usd
} from "./domain.ts"
import { OrdersPage } from "./OrdersPage.ts"
import { ShopPage } from "./ShopPage.ts"

const Tab = Schema.Literals(["shop", "cart", "orders"])

const CartState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  // The server's last answer. What is on screen is `showCart(cart, pending)`.
  Loaded: { cart: Cart }
})

const OrderState = UiSchema.TaggedEnum({
  Idle: {},
  Placing: {},
  Placed: { id: Schema.Number, total: Schema.Number },
  Declined: { message: Schema.String }
})

const AppModel = Schema.Struct({
  tab: Tab,
  cart: CartState,
  /** The changes the server hasn't answered, in the order they were made. */
  pending: Schema.Array(PendingChange),
  nextSeq: Schema.Number,
  // Making a change clears its kind of error, so an accepted change that was
  // made before the decline never does.
  changeError: Schema.NullOr(Schema.String),
  promoError: Schema.NullOr(Schema.String),
  promoInput: Schema.String,
  order: OrderState,
  ordersPlaced: Schema.Number,
  /** Ids of the orders being cancelled, and of those the server has cancelled. */
  cancelling: Schema.Array(Schema.Number),
  cancelled: Schema.Array(Schema.Number),
  /** The order selected on the orders page, the only one whose errors show. */
  selectedOrder: Schema.NullOr(Schema.Number),
  cancelError: Schema.NullOr(Schema.String),
  reorderError: Schema.NullOr(Schema.String)
})
type AppModel = typeof AppModel.Type

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },
  SucceededLoadCart: { cart: Cart },
  FailedLoadCart: { message: Schema.String },
  ClickedRetryCart: {},
  RequestedAddShopPage: { product: Product },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromoForm: {},
  ClickedRemovePromo: {},
  SucceededSendCartChange: { seq: Schema.Number, cart: Cart },
  FailedSendCartChange: { seq: Schema.Number, message: Schema.String },
  ClickedPlaceOrder: {},
  SucceededPlaceOrder: { id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { message: Schema.String },
  SelectedOrdersPage: { id: Schema.Number },
  RequestedCancelOrdersPage: { id: Schema.Number },
  RequestedReorderOrdersPage: { order: OrderLines },
  SucceededCancelOrder: { id: Schema.Number },
  FailedCancelOrder: { id: Schema.Number, message: Schema.String }
})

// The root issues every write, so leaving a page never loses an answer.
class LoadCart extends Command.Service<LoadCart>()("cart/LoadCart", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    request(() => Api.fetchCart(), {
      onSuccess: (cart) => AppMessage.SucceededLoadCart({ cart }),
      onFailure: (message) => AppMessage.FailedLoadCart({ message })
    })
  )
}

// One Command for every change keeps the answers in the order they arrive.
class SendCartChange extends Command.Service<SendCartChange>()("cart/SendCartChange", {
  args: { seq: Schema.Number, change: CartChange },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ seq, change }) =>
    request(
      () =>
        CartChange.match(change, {
          SetQuantity: ({ sku, qty }) => Api.setQuantity(sku, qty),
          ApplyPromo: ({ code }) => Api.applyPromo(code),
          RemovePromo: () => Api.removePromo(),
          Reorder: ({ id }) => Api.reorder(id)
        }),
      {
        onSuccess: (cart) => AppMessage.SucceededSendCartChange({ seq, cart }),
        onFailure: (message) => AppMessage.FailedSendCartChange({ seq, message })
      }
    )
  )
}

class PlaceOrder extends Command.Service<PlaceOrder>()("cart/PlaceOrder", { success: AppMessage }) {
  static readonly layer = this.toLayer(() =>
    request(() => Api.placeOrder(), {
      onSuccess: ({ id, total }) => AppMessage.SucceededPlaceOrder({ id, total }),
      onFailure: (message) => AppMessage.FailedPlaceOrder({ message })
    })
  )
}

class CancelOrder extends Command.Service<CancelOrder>()("orders/CancelOrder", {
  args: { id: Schema.Number },
  success: AppMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    request(() => Api.cancelOrder(id), {
      onSuccess: () => AppMessage.SucceededCancelOrder({ id }),
      onFailure: (message) => AppMessage.FailedCancelOrder({ id, message })
    })
  )
}

const shownCart = (model: AppModel): ShownCart | null =>
  model.cart._tag === "Loaded" ? showCart(model.cart.cart, model.pending) : null

/** Whether nothing may change the cart: it isn't loaded, or it is being ordered. */
const isLocked = (model: AppModel): boolean => model.cart._tag !== "Loaded" || model.order._tag === "Placing"

const canPlaceOrder = (model: AppModel): boolean =>
  !isLocked(model) && model.pending.length === 0 && (shownCart(model)?.lines.length ?? 0) > 0

/** The code `apply` would send, or `null` when there is none or it is already on its way. */
const codeToApply = (model: AppModel): string | null => {
  const code = model.promoInput.trim()
  return code === "" || code === shownCart(model)?.applying ? null : code
}

const AppDef = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage,
  // A restored Model would wait for answers to requests that no longer run.
  restore: false
})

/** Adds a change to the cart on screen. `SendCartChange` must follow with the same `seq`. */
const withChange = (model: AppModel, change: CartChange): AppModel => ({
  ...model,
  ...CartChange.match(change, {
    SetQuantity: () => ({ changeError: null }),
    ApplyPromo: () => ({ promoError: null }),
    RemovePromo: () => ({ promoError: null }),
    Reorder: () => ({ cancelError: null, reorderError: null })
  }),
  pending: [...model.pending, { seq: model.nextSeq, change }],
  nextSeq: model.nextSeq + 1
})

const send = (model: AppModel, change: CartChange) => SendCartChange.make({ seq: model.nextSeq, change })

/** The change that sets a shown line's quantity, worked out when the click arrives. */
const lineChange = (model: AppModel, sku: string, qty: (shown: number) => number): CartChange | null => {
  const line = shownCart(model)?.lines.find((line) => line.sku === sku)
  return line === undefined || isLocked(model)
    ? null
    : CartChange.SetQuantity({ sku, name: line.name, price: line.price, qty: qty(line.qty) })
}

const cartPage = AppDef.fragment((h, model: AppModel) =>
  CartState.match(model.cart, {
    Loading: () => h.p("loading cart"),
    Failed: ({ message }) =>
      h.div(
        h.p.attr("role", "alert").children(`cart error: ${message}`),
        h.button.attrs({ type: "button", "data-testid": "retry-cart" })
          .on("click", AppMessage.ClickedRetryCart()).children("Retry")
      ),
    Loaded: ({ cart }) => {
      const shown = showCart(cart, model.pending)
      const locked = isLocked(model)
      const settled = model.pending.length === 0
      const amount = (id: string, cents: number, sign = "") =>
        h.p.key(id).attr("data-testid", id).children(`${id} ${settled ? sign + usd(cents) : "updating…"}`)
      return h.div(
        shown.lines.length === 0
          ? h.p.attr("data-testid", "empty").children("your cart is empty")
          : h.ul(shown.lines.map((line) =>
            h.li.key(line.sku).children(
              h.span.attr("data-testid", "line").children(
                `${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`
              ),
              h.button.attrs({ type: "button", "data-testid": "minus", "aria-label": `One less ${line.name}` })
                .disabled(locked).on("click", AppMessage.ClickedMinus({ sku: line.sku })).children("−"),
              h.button.attrs({ type: "button", "data-testid": "plus", "aria-label": `One more ${line.name}` })
                .disabled(locked).on("click", AppMessage.ClickedPlus({ sku: line.sku })).children("+"),
              h.button.attrs({ type: "button", "data-testid": "remove", "aria-label": `Remove ${line.name}` })
                .disabled(locked).on("click", AppMessage.ClickedRemove({ sku: line.sku })).children("Remove")
            )
          )),
        h.div.attr("aria-busy", `${!settled}`).children(
          amount("subtotal", cart.subtotal),
          shown.promo !== null && amount("discount", cart.discount, "-"),
          amount("delivery", cart.delivery),
          amount("total", cart.total)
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
            h.button.attrs({ type: "button", "data-testid": "remove-promo" })
              .disabled(locked).on("click", AppMessage.ClickedRemovePromo()).children("Remove promo")
        ),
        h.form.on("submit", AppMessage.SubmittedPromoForm()).children(
          h.input.attrs({ type: "text", "data-testid": "promo-input", "aria-label": "Promo code", autocomplete: "off" })
            .value(model.promoInput)
            .on("input", ({ value }) => AppMessage.UpdatedPromoInput({ value })),
          h.button.attrs({ type: "submit", "data-testid": "apply" })
            .disabled(locked || codeToApply(model) === null).children("Apply")
        ),
        model.promoError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "promo-error" }).children(`promo error: ${model.promoError}`),
        h.button.attrs({ type: "button", "data-testid": "place-order" })
          .disabled(!canPlaceOrder(model)).on("click", AppMessage.ClickedPlaceOrder()).children("Place order"),
        OrderState.match(model.order, {
          Idle: () => null,
          Placing: () => h.p.attrs({ role: "status", "data-testid": "order-status" }).children("placing order…"),
          Placed: ({ id, total }) =>
            h.p.attrs({ role: "status", "data-testid": "order-status" }).children(
              `order #${id} placed · ${usd(total)}`
            ),
          Declined: ({ message }) =>
            h.p.attrs({ role: "alert", "data-testid": "order-error" }).children(`order error: ${message}`)
        })
      )
    }
  })
)

const tabs = [["shop", "Shop"], ["cart", "Cart"], ["orders", "Orders"]] as const

export const App = AppDef.make({
  init: ($) =>
    $.set({
      tab: "shop",
      cart: CartState.Loading(),
      pending: [],
      nextSeq: 0,
      changeError: null,
      promoError: null,
      promoInput: "",
      order: OrderState.Idle(),
      ordersPlaced: 0,
      cancelling: [],
      cancelled: [],
      selectedOrder: null,
      cancelError: null,
      reorderError: null
    }).run(LoadCart.make()),
  update: {
    ClickedTab: ($, { tab }) =>
      tab === $.model.tab
        ? $.model
        : $.evolve({ tab, selectedOrder: null, cancelError: null, reorderError: null }),

    SucceededLoadCart: ($, { cart }) => $.evolve({ cart: CartState.Loaded({ cart }) }),
    FailedLoadCart: ($, { message }) => $.evolve({ cart: CartState.Failed({ message }) }),
    ClickedRetryCart: ($) =>
      $.model.cart._tag === "Failed" ? $.evolve({ cart: CartState.Loading() }).run(LoadCart.make()) : $.model,

    // The quantity comes from the Model rather than from the click, so two
    // clicks before a render still ask for one more each.
    RequestedAddShopPage: ($, { product }) => {
      const shown = shownCart($.model)
      if (shown === null || isLocked($.model)) return $.model
      const qty = quantityOf(shown.lines, product.sku)
      if (qty >= product.stock) return $.model
      const { sku, name, price } = product
      const change = CartChange.SetQuantity({ sku, name, price, qty: qty + 1 })
      return $.set(withChange($.model, change)).run(send($.model, change))
    },
    ClickedPlus: ($, { sku }) => {
      const change = lineChange($.model, sku, (qty) => qty + 1)
      return change === null ? $.model : $.set(withChange($.model, change)).run(send($.model, change))
    },
    ClickedMinus: ($, { sku }) => {
      const change = lineChange($.model, sku, (qty) => qty - 1)
      return change === null ? $.model : $.set(withChange($.model, change)).run(send($.model, change))
    },
    ClickedRemove: ($, { sku }) => {
      const change = lineChange($.model, sku, () => 0)
      return change === null ? $.model : $.set(withChange($.model, change)).run(send($.model, change))
    },

    UpdatedPromoInput: ($, { value }) => $.evolve({ promoInput: value }),
    SubmittedPromoForm: ($) => {
      const code = codeToApply($.model)
      if (code === null || isLocked($.model)) return $.model
      const change = CartChange.ApplyPromo({ code })
      return $.set(withChange($.model, change)).run(send($.model, change))
    },
    ClickedRemovePromo: ($) => {
      const shown = shownCart($.model)
      if (isLocked($.model) || shown === null || shown.promo === null || shown.applying !== null) return $.model
      const change = CartChange.RemovePromo()
      return $.set(withChange($.model, change)).run(send($.model, change))
    },

    SucceededSendCartChange: ($, { seq, cart }) => {
      const change = $.model.pending.find((pending) => pending.seq === seq)?.change
      return $.evolve({
        cart: CartState.Loaded({ cart }),
        pending: (pending) => pending.filter((other) => other.seq !== seq),
        // A different code typed meanwhile stays.
        promoInput: (input) => change?._tag === "ApplyPromo" && input.trim() === change.code ? "" : input
      })
    },
    FailedSendCartChange: ($, { seq, message }) => {
      const change = $.model.pending.find((pending) => pending.seq === seq)?.change
      if (change === undefined) return $.model
      return $.set({
        ...$.model,
        pending: $.model.pending.filter((other) => other.seq !== seq),
        ...CartChange.match(change, {
          SetQuantity: () => ({ changeError: message }),
          ApplyPromo: () => ({ promoError: message }),
          RemovePromo: () => ({ promoError: message }),
          Reorder: ({ id }) => id === $.model.selectedOrder ? { reorderError: message } : {}
        })
      })
    },

    ClickedPlaceOrder: ($) =>
      canPlaceOrder($.model) ? $.evolve({ order: OrderState.Placing() }).run(PlaceOrder.make()) : $.model,
    SucceededPlaceOrder: ($, { id, total }) =>
      $.evolve({
        cart: CartState.Loaded({ cart: emptyCart }),
        order: OrderState.Placed({ id, total }),
        ordersPlaced: (n) => n + 1
      }),
    FailedPlaceOrder: ($, { message }) => $.evolve({ order: OrderState.Declined({ message }) }),

    SelectedOrdersPage: ($, { id }) => $.evolve({ selectedOrder: id, cancelError: null, reorderError: null }),
    RequestedCancelOrdersPage: ($, { id }) =>
      $.model.cancelling.includes(id) || $.model.cancelled.includes(id)
        ? $.model
        : $.evolve({ cancelling: (ids) => [...ids, id], cancelError: null, reorderError: null })
          .run(CancelOrder.make({ id })),
    RequestedReorderOrdersPage: ($, { order }) => {
      if (isLocked($.model)) return $.model
      const change = CartChange.Reorder({ id: order.id, lines: order.lines })
      return $.set(withChange($.model, change)).run(send($.model, change))
    },
    SucceededCancelOrder: ($, { id }) =>
      $.evolve({
        cancelling: (ids) => ids.filter((other) => other !== id),
        cancelled: (ids) => [...ids, id]
      }),
    FailedCancelOrder: ($, { id, message }) =>
      $.evolve({
        cancelling: (ids) => ids.filter((other) => other !== id),
        cancelError: (error) => id === $.model.selectedOrder ? message : error
      })
  },
  view: (h, model) => {
    const shown = shownCart(model)
    const locked = isLocked(model)
    return h.div(
      h.header(
        h.nav.attr("aria-label", "Pages").children(
          tabs.map(([tab, label]) =>
            h.button.key(tab)
              .attrs({
                type: "button",
                "data-testid": `tab-${tab}`,
                "aria-current": model.tab === tab ? "page" : undefined
              })
              .on("click", AppMessage.ClickedTab({ tab }))
              .children(label)
          )
        ),
        h.span.attr("data-testid", "cart-count").children(
          shown === null ? "cart" : `cart (${countUnits(shown.lines)})`
        )
      ),
      model.changeError !== null &&
        h.p.attrs({ role: "alert", "data-testid": "change-error" }).children(`change error: ${model.changeError}`),
      h.main(
        model.tab === "shop"
          ? ShopPage(h, {
            props: { lines: shown?.lines ?? [], locked },
            onEmit: { RequestedAdd: ({ product }) => AppMessage.RequestedAddShopPage({ product }) }
          })
          : model.tab === "cart"
          ? h.section.key("cart").attr("aria-label", "Cart").children(cartPage(h, model))
          : OrdersPage(h, {
            props: {
              cancelled: [...model.cancelling, ...model.cancelled],
              cancelError: model.cancelError,
              reorderError: model.reorderError,
              ordersPlaced: model.ordersPlaced,
              locked
            },
            onEmit: {
              Selected: ({ id }) => AppMessage.SelectedOrdersPage({ id }),
              RequestedCancel: ({ id }) => AppMessage.RequestedCancelOrdersPage({ id }),
              RequestedReorder: ({ order }) => AppMessage.RequestedReorderOrdersPage({ order })
            }
          })
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(LoadCart.layer, SendCartChange.layer, PlaceOrder.layer, CancelOrder.layer)))
