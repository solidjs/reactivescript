import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import * as api from "./api.js"
import { CartChange, showCart } from "./cartChanges.ts"
import { addFailure, Line, OrderFailure, Product, ServerCart } from "./domain.ts"
import { call } from "./server.ts"

const CartModel = Schema.Struct({
  status: UiSchema.TaggedEnum({
    Loading: {},
    Failed: { message: Schema.String },
    // The server's latest answer. What is on screen is this plus `pending`.
    Ready: { cart: ServerCart }
  }),
  /** Changes the server hasn't answered, in the order they were made. */
  pending: Schema.Array(CartChange),
  nextId: Schema.Number,
  changeError: Schema.NullOr(Schema.String),
  promoInput: Schema.String,
  promoError: Schema.NullOr(Schema.String),
  placing: Schema.Boolean,
  placed: Schema.NullOr(Schema.Struct({ id: Schema.Number, total: Schema.Number })),
  orderError: Schema.NullOr(Schema.String),
  reorderFailures: Schema.Array(OrderFailure),
  failureSeq: Schema.Number
})
type CartModel = typeof CartModel.Type

/** What pages may send. */
const requests = {
  ClickedRetryCart: {},
  ClickedAdd: { product: Product },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},
  ClickedReorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
}
export const CartRequest = UiSchema.TaggedEnum(requests)

const CartMessage = UiSchema.TaggedEnum({
  ...requests,
  SucceededLoadCart: { cart: ServerCart },
  FailedLoadCart: { message: Schema.String },
  SucceededSendChange: { change: CartChange, cart: ServerCart },
  FailedSendChange: { change: CartChange, message: Schema.String },
  SucceededPlaceOrder: { id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { message: Schema.String }
})

export class LoadCart extends Command.Service<LoadCart>()("shop/LoadCart", { success: CartMessage }) {
  static readonly layer = this.toLayer(() =>
    call(() => api.fetchCart()).pipe(Effect.match({
      onSuccess: (cart) => CartMessage.SucceededLoadCart({ cart }),
      onFailure: ({ message }) => CartMessage.FailedLoadCart({ message })
    }))
  )
}

export class SendChange extends Command.Service<SendChange>()("shop/SendChange", {
  args: { change: CartChange },
  success: CartMessage
}) {
  static readonly layer = this.toLayer(({ change }) =>
    call(() =>
      CartChange.match(change, {
        SetQuantity: ({ line }) => api.setQuantity(line.sku, line.qty),
        ApplyPromo: ({ code }) => api.applyPromo(code),
        RemovePromo: () => api.removePromo(),
        Reorder: ({ orderId }) => api.reorder(orderId)
      })
    ).pipe(Effect.match({
      onSuccess: (cart) => CartMessage.SucceededSendChange({ change, cart }),
      onFailure: ({ message }) => CartMessage.FailedSendChange({ change, message })
    }))
  )
}

export class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", { success: CartMessage }) {
  static readonly layer = this.toLayer(() =>
    call(() => api.placeOrder()).pipe(Effect.match({
      onSuccess: ({ id, total }) => CartMessage.SucceededPlaceOrder({ id, total }),
      onFailure: ({ message }) => CartMessage.FailedPlaceOrder({ message })
    }))
  )
}

const emptyCart: ServerCart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

const shown = (model: CartModel) =>
  model.status._tag === "Ready" ? showCart(model.status.cart, model.pending) : null

/** The cart as shown, or `null` while nothing may change it. */
const editable = (model: CartModel) => model.placing ? null : shown(model)

const lineOf = (model: CartModel, sku: string) => editable(model)?.lines.find((line) => line.sku === sku)

// Every change goes through here: it shows at once and is sent at once. An
// error is cleared when a later change of its kind is made, so a change that
// was already in the air when the error appeared can't clear it.
const change = (model: CartModel, make: (id: number) => CartChange, fields: Partial<CartModel>) => {
  const next = make(model.nextId)
  return {
    model: { ...model, ...fields, nextId: model.nextId + 1, pending: [...model.pending, next] },
    command: SendChange.make({ change: next })
  }
}

const quantity = (model: CartModel, line: Line) =>
  change(model, (id) => CartChange.SetQuantity({ id, line }), { changeError: null })

/**
 * The whole app's cart. It is hosted on the root, so it loads once, and a
 * change in the air outlives the page that made it.
 */
export const Cart = Component.define({
  name: "Cart",
  model: CartModel,
  message: CartMessage,
  shares: {
    value: ({ model }) => ({
      cart: shown(model),
      loadError: model.status._tag === "Failed" ? model.status.message : null,
      editable: editable(model) !== null,
      changeError: model.changeError,
      promoInput: model.promoInput,
      promoError: model.promoError,
      placing: model.placing,
      placed: model.placed,
      orderError: model.orderError,
      reorderFailures: model.reorderFailures,
      failureSeq: model.failureSeq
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
      "ClickedReorder"
    ]
  },
  restore: false
}).make({
  init: ($) =>
    $.set({
      status: { _tag: "Loading" },
      pending: [],
      nextId: 0,
      changeError: null,
      promoInput: "",
      promoError: null,
      placing: false,
      placed: null,
      orderError: null,
      reorderFailures: [],
      failureSeq: 0
    }).run(LoadCart.make()),
  update: {
    ClickedRetryCart: ($) =>
      $.model.status._tag === "Failed"
        ? $.evolve({ status: { _tag: "Loading" } }).run(LoadCart.make())
        : $.model,
    SucceededLoadCart: ($, { cart }) => $.evolve({ status: { _tag: "Ready", cart } }),
    FailedLoadCart: ($, { message }) => $.evolve({ status: { _tag: "Failed", message } }),

    // The quantities are worked out here, from the cart as it is when the
    // click arrives, so quick clicks each count.
    ClickedAdd: ($, { product: { name, price, sku, stock } }) => {
      const cart = editable($.model)
      const qty = cart?.lines.find((line) => line.sku === sku)?.qty ?? 0
      if (cart === null || qty >= stock) return $.model
      const next = quantity($.model, { sku, name, price, qty: qty + 1 })
      return $.set(next.model).run(next.command)
    },
    ClickedPlus: ($, { sku }) => {
      const line = lineOf($.model, sku)
      if (line === undefined) return $.model
      const next = quantity($.model, { ...line, qty: line.qty + 1 })
      return $.set(next.model).run(next.command)
    },
    ClickedMinus: ($, { sku }) => {
      const line = lineOf($.model, sku)
      if (line === undefined) return $.model
      const next = quantity($.model, { ...line, qty: line.qty - 1 })
      return $.set(next.model).run(next.command)
    },
    ClickedRemove: ($, { sku }) => {
      const line = lineOf($.model, sku)
      if (line === undefined) return $.model
      const next = quantity($.model, { ...line, qty: 0 })
      return $.set(next.model).run(next.command)
    },

    UpdatedPromoInput: ($, { value }) => $.evolve({ promoInput: value }),
    SubmittedPromo: ($) => {
      const cart = editable($.model)
      const code = $.model.promoInput.trim()
      // A double click on `apply` is one request.
      if (cart === null || code === "" || cart.applying === code) return $.model
      const next = change($.model, (id) => CartChange.ApplyPromo({ id, code }), { promoError: null })
      return $.set(next.model).run(next.command)
    },
    ClickedRemovePromo: ($) => {
      const cart = editable($.model)
      if (cart === null || cart.promo === null || cart.applying !== null) return $.model
      const next = change($.model, (id) => CartChange.RemovePromo({ id }), { promoError: null })
      return $.set(next.model).run(next.command)
    },

    ClickedReorder: ($, { lines, orderId }) => {
      if (editable($.model) === null) return $.model
      const next = change($.model, (id) => CartChange.Reorder({ id, orderId, lines }), {})
      return $.set(next.model).run(next.command)
    },

    // Answers arrive in the order the server handled the changes, so the
    // latest one is always the newest cart, whichever change it answers.
    SucceededSendChange: ($, { cart, change }) =>
      $.evolve({
        status: { _tag: "Ready", cart },
        pending: (pending) => pending.filter((p) => p.id !== change.id),
        promoInput: (input) => change._tag === "ApplyPromo" && input.trim() === change.code ? "" : input
      }),
    FailedSendChange: ($, { change, message }) => {
      const declined = $.evolve({ pending: (pending) => pending.filter((p) => p.id !== change.id) })
      switch (change._tag) {
        case "SetQuantity":
          return declined.evolve({ changeError: message })
        case "ApplyPromo":
        case "RemovePromo":
          return declined.evolve({ promoError: message })
        case "Reorder": {
          const seq = $.model.failureSeq + 1
          return declined.evolve({
            failureSeq: seq,
            reorderFailures: (failures) => addFailure(failures, { orderId: change.orderId, seq, message })
          })
        }
      }
    },

    ClickedPlaceOrder: ($) => {
      const cart = editable($.model)
      return cart === null || cart.lines.length === 0 || cart.amounts === null
        ? $.model
        : $.evolve({ placing: true, placed: null, orderError: null }).run(PlaceOrder.make())
    },
    SucceededPlaceOrder: ($, { id, total }) =>
      $.evolve({ placing: false, placed: { id, total }, status: { _tag: "Ready", cart: emptyCart } }),
    FailedPlaceOrder: ($, { message }) => $.evolve({ placing: false, orderError: message })
  }
})
