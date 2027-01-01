import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import * as api from "./api.js"
import { request } from "./api-effect.ts"
import { Cart, CartChange, emptyCart, Line, type Order, Product, quantityOf, showCart } from "./domain.ts"
import { ListOrders } from "./queries.ts"

// The app-wide state: the cart, its unanswered changes, the order being placed
// and the cancellations. It is hosted on the root, so a request outlives the
// page it was made from.

const CartLoad = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  // The cart of the server's last answer. Answers arrive in the order the
  // server handled the changes, so the last one to arrive is the newest.
  Loaded: { cart: Cart }
})

// Every write takes the next number. An error keeps the number that was next
// when it was shown, so a write made after it has that number or a later one.
const WriteError = Schema.Struct({ message: Schema.String, at: Schema.Number })
type WriteError = typeof WriteError.Type

const ShopStoreModel = Schema.Struct({
  load: CartLoad,
  pending: Schema.Array(Schema.Struct({ id: Schema.Number, change: CartChange })),
  nextId: Schema.Number,
  changeError: Schema.NullOr(WriteError),
  promoInput: Schema.String,
  promoError: Schema.NullOr(WriteError),
  placing: Schema.Boolean,
  placed: Schema.NullOr(Schema.Struct({ id: Schema.Number, total: Schema.Number })),
  orderError: Schema.NullOr(WriteError),
  // Orders being cancelled, and those the server has cancelled.
  cancelled: Schema.Array(Schema.Number),
  // The order whose detail was opened last. The two errors below are about it.
  viewedOrder: Schema.NullOr(Schema.Number),
  cancelError: Schema.NullOr(WriteError),
  reorderError: Schema.NullOr(WriteError)
})
type ShopStoreModel = typeof ShopStoreModel.Type

export const ShopStoreMessage = UiSchema.TaggedEnum({
  ClickedRetryCart: {},
  ClickedAdd: { product: Product },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},
  SelectedOrder: { id: Schema.Number },
  ClickedCancelOrder: { id: Schema.Number },
  ClickedReorder: { id: Schema.Number, lines: Schema.Array(Line) },
  SucceededLoadCart: { cart: Cart },
  FailedLoadCart: { message: Schema.String },
  SucceededSendCartChange: { id: Schema.Number, change: CartChange, cart: Cart },
  FailedSendCartChange: { id: Schema.Number, change: CartChange, message: Schema.String },
  SucceededPlaceOrder: { id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { message: Schema.String },
  SucceededCancelOrder: { id: Schema.Number },
  FailedCancelOrder: { orderId: Schema.Number, message: Schema.String }
})

class LoadCart extends Command.Service<LoadCart>()("shop/LoadCart", { success: ShopStoreMessage }) {
  static readonly layer = this.toLayer(() =>
    request(() => api.fetchCart()).pipe(Effect.match({
      onSuccess: (cart) => ShopStoreMessage.SucceededLoadCart({ cart }),
      onFailure: ({ message }) => ShopStoreMessage.FailedLoadCart({ message })
    }))
  )
}

class SendCartChange extends Command.Service<SendCartChange>()("shop/SendCartChange", {
  args: { id: Schema.Number, change: CartChange },
  success: ShopStoreMessage
}) {
  static readonly layer = this.toLayer(({ id, change }) =>
    request(() =>
      CartChange.match(change, {
        SetQuantity: ({ sku, qty }) => api.setQuantity(sku, qty),
        ApplyPromo: ({ code }) => api.applyPromo(code),
        RemovePromo: () => api.removePromo(),
        Reorder: ({ orderId }) => api.reorder(orderId)
      })
    ).pipe(Effect.match({
      onSuccess: (cart) => ShopStoreMessage.SucceededSendCartChange({ id, change, cart }),
      onFailure: ({ message }) => ShopStoreMessage.FailedSendCartChange({ id, change, message })
    }))
  )
}

class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", { success: ShopStoreMessage }) {
  static readonly layer = this.toLayer(() =>
    request(() => api.placeOrder()).pipe(Effect.match({
      onSuccess: ({ id, total }) => ShopStoreMessage.SucceededPlaceOrder({ id, total }),
      onFailure: ({ message }) => ShopStoreMessage.FailedPlaceOrder({ message })
    }))
  )
}

class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { writeId: Schema.Number, orderId: Schema.Number },
  success: ShopStoreMessage
}) {
  static readonly layer = this.toLayer(({ writeId, orderId }) =>
    request(() => api.cancelOrder(orderId)).pipe(Effect.match({
      onSuccess: () => ShopStoreMessage.SucceededCancelOrder({ id: writeId }),
      onFailure: ({ message }) => ShopStoreMessage.FailedCancelOrder({ orderId, message })
    }))
  )
}

// The orders page may be open when an order goes through: its list is then old.
const RefreshOrders = Command.make("RefreshOrders", {}, () => ListOrders.invalidate())

export const ShopStoreLayer = Layer.mergeAll(
  LoadCart.layer,
  SendCartChange.layer,
  PlaceOrder.layer,
  CancelOrder.layer
)

const shownCart = (model: ShopStoreModel) =>
  model.load._tag === "Loaded"
    ? showCart(model.load.cart, model.pending.map(({ change }) => change))
    : null

/** The cart while it may be changed: it has loaded, and no order is being placed. */
const openCart = (model: ShopStoreModel) => model.placing ? null : shownCart(model)

const canPlace = (model: ShopStoreModel): boolean => {
  const cart = openCart(model)
  return cart !== null && cart.lines.length > 0 && cart.amounts !== null
}

/** Clears an error once a write made after it is accepted. */
const settle = (id: number) => (error: WriteError | null) => error !== null && id >= error.at ? null : error

const ShopStoreDef = Component.define({
  name: "ShopStore",
  model: ShopStoreModel,
  message: ShopStoreMessage,
  restore: false,
  shares: {
    value: ({ model }) => ({
      cart: shownCart(model),
      cartError: model.load._tag === "Failed" ? model.load.message : null,
      canChange: openCart(model) !== null,
      canPlace: canPlace(model),
      changeError: model.changeError?.message ?? null,
      promoInput: model.promoInput,
      promoError: model.promoError?.message ?? null,
      placing: model.placing,
      placed: model.placed,
      orderError: model.orderError?.message ?? null,
      cancelled: model.cancelled,
      viewedOrder: model.viewedOrder,
      cancelError: model.cancelError?.message ?? null,
      reorderError: model.reorderError?.message ?? null
    }),
    receives: [
      "ClickedRetryCart",
      "ClickedAdd",
      "ClickedPlus",
      "ClickedMinus",
      "ClickedRemove",
      "UpdatedPromoInput",
      "SubmittedPromo",
      "ClickedRemovePromo",
      "ClickedPlaceOrder",
      "SelectedOrder",
      "ClickedCancelOrder",
      "ClickedReorder"
    ]
  }
})

/** Shows a change at once and sends it. */
const send = (model: ShopStoreModel, change: CartChange) => ({
  fields: { nextId: model.nextId + 1, pending: [...model.pending, { id: model.nextId, change }] },
  command: SendCartChange.make({ id: model.nextId, change })
})

/** The change to a line's quantity, worked out from the cart as shown now, not as last drawn. */
const lineChange = (model: ShopStoreModel, sku: string, qty: (shown: number) => number) => {
  const line = openCart(model)?.lines.find((line) => line.sku === sku)
  return line === undefined
    ? null
    : send(model, CartChange.SetQuantity({ sku, name: line.name, price: line.price, qty: qty(line.qty) }))
}

export const ShopStore = ShopStoreDef.make({
  init: ($) =>
    $.set({
      load: CartLoad.Loading(),
      pending: [],
      nextId: 0,
      changeError: null,
      promoInput: "",
      promoError: null,
      placing: false,
      placed: null,
      orderError: null,
      cancelled: [],
      viewedOrder: null,
      cancelError: null,
      reorderError: null
    }).run(LoadCart.make()),
  // The view disables what can't be done, and the guards here cover a click
  // that arrives before the next draw.
  update: {
    ClickedRetryCart: ($) =>
      $.model.load._tag === "Failed"
        ? $.evolve({ load: CartLoad.Loading() }).run(LoadCart.make())
        : $.model,
    SucceededLoadCart: ($, { cart }) => $.evolve({ load: CartLoad.Loaded({ cart }) }),
    FailedLoadCart: ($, { message }) => $.evolve({ load: CartLoad.Failed({ message }) }),

    ClickedAdd: ($, { product: { sku, name, price, stock } }) => {
      const cart = openCart($.model)
      if (cart === null) return $.model
      const qty = quantityOf(cart, sku)
      if (qty >= stock) return $.model
      const { fields, command } = send($.model, CartChange.SetQuantity({ sku, name, price, qty: qty + 1 }))
      return $.evolve(fields).run(command)
    },
    ClickedPlus: ($, { sku }) => {
      const sent = lineChange($.model, sku, (qty) => qty + 1)
      return sent === null ? $.model : $.evolve(sent.fields).run(sent.command)
    },
    ClickedMinus: ($, { sku }) => {
      const sent = lineChange($.model, sku, (qty) => qty - 1)
      return sent === null ? $.model : $.evolve(sent.fields).run(sent.command)
    },
    ClickedRemove: ($, { sku }) => {
      const sent = lineChange($.model, sku, () => 0)
      return sent === null ? $.model : $.evolve(sent.fields).run(sent.command)
    },

    UpdatedPromoInput: ($, { value }) => $.evolve({ promoInput: value }),
    SubmittedPromo: ($) => {
      const code = $.model.promoInput.trim()
      if (code === "" || openCart($.model) === null) return $.model
      const { fields, command } = send($.model, CartChange.ApplyPromo({ code }))
      return $.evolve(fields).run(command)
    },
    ClickedRemovePromo: ($) => {
      const cart = openCart($.model)
      if (cart === null || cart.promo === null || cart.applying !== null) return $.model
      const { fields, command } = send($.model, CartChange.RemovePromo())
      return $.evolve(fields).run(command)
    },
    ClickedReorder: ($, { id, lines }) => {
      if (openCart($.model) === null) return $.model
      const { fields, command } = send($.model, CartChange.Reorder({ orderId: id, lines }))
      return $.evolve(fields).run(command)
    },

    SucceededSendCartChange: ($, { id, change, cart }) => {
      const answered = $.evolve({
        load: CartLoad.Loaded({ cart }),
        pending: (pending) => pending.filter((entry) => entry.id !== id)
      })
      return CartChange.match(change, {
        SetQuantity: () => answered.evolve({ changeError: settle(id) }),
        ApplyPromo: ({ code }) =>
          answered.evolve({
            promoError: settle(id),
            // A different code typed meanwhile stays.
            promoInput: (value) => value.trim() === code ? "" : value
          }),
        RemovePromo: () => answered.evolve({ promoError: settle(id) }),
        Reorder: () => answered.evolve({ cancelError: settle(id), reorderError: settle(id) })
      })
    },
    FailedSendCartChange: ($, { id, change, message }) => {
      const error = { message, at: $.model.nextId }
      const declined = $.evolve({ pending: (pending) => pending.filter((entry) => entry.id !== id) })
      return CartChange.match(change, {
        SetQuantity: () => declined.evolve({ changeError: error }),
        ApplyPromo: () => declined.evolve({ promoError: error }),
        RemovePromo: () => declined.evolve({ promoError: error }),
        Reorder: ({ orderId }) =>
          orderId === $.model.viewedOrder
            ? declined.evolve({ reorderError: error, cancelError: settle(id) })
            : declined
      })
    },

    ClickedPlaceOrder: ($) =>
      canPlace($.model)
        ? $.evolve({ placing: true, placed: null, orderError: null }).run(PlaceOrder.make())
        : $.model,
    SucceededPlaceOrder: ($, { id, total }) =>
      $.evolve({
        placing: false,
        placed: { id, total },
        load: CartLoad.Loaded({ cart: emptyCart })
      }).run(RefreshOrders.make().pipe(Command.asNoop)),
    FailedPlaceOrder: ($, { message }) =>
      $.evolve({ placing: false, orderError: { message, at: $.model.nextId } }),

    SelectedOrder: ($, { id }) =>
      $.evolve({ viewedOrder: id, cancelError: null, reorderError: null }),
    ClickedCancelOrder: ($, { id }) =>
      $.model.cancelled.includes(id)
        ? $.model
        : $.evolve({ nextId: $.model.nextId + 1, cancelled: [...$.model.cancelled, id] })
          .run(CancelOrder.make({ writeId: $.model.nextId, orderId: id })),
    SucceededCancelOrder: ($, { id }) => $.evolve({ cancelError: settle(id), reorderError: settle(id) }),
    FailedCancelOrder: ($, { orderId, message }) => {
      const declined = $.evolve({ cancelled: (ids) => ids.filter((id) => id !== orderId) })
      return orderId === $.model.viewedOrder
        ? declined.evolve({ cancelError: { message, at: $.model.nextId } })
        : declined
    }
  }
})

/** An order's status as shown: a cancellation counts from the click on. */
export const statusOf = (order: Order, cancelled: ReadonlyArray<number>): Order["status"] =>
  cancelled.includes(order.id) ? "cancelled" : order.status
