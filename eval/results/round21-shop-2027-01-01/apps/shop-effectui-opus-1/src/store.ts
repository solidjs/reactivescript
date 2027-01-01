// The app's one writer. It holds the cart and every write still waiting for the server, so
// both outlive the page that made them: a Command ends with the component that issued it.
import { Effect, Layer, Schedule, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import * as api from "./api.js"
import { Change, emptyCart, quantityOf, show } from "./cart.ts"
import { call, Cart, Line, OrdersTag, PlacedOrder, Product, ProductsTag } from "./domain.ts"

/** What the pages report to the store. */
const requests = {
  ClickedRetryCart: {},
  ClickedAdd: { product: Product },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromoCode: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},
  ClickedCancel: { orderId: Schema.Number },
  ClickedReorder: { orderId: Schema.Number, lines: Schema.Array(Line) },
  SelectedOrder: {}
}
export const StoreRequest = UiSchema.TaggedEnum(requests)

const StoreMessage = UiSchema.TaggedEnum({
  ...requests,
  SucceededLoadCart: { ask: Schema.Number, cart: Cart },
  FailedLoadCart: { ask: Schema.Number, reason: Schema.String },
  SucceededSendChange: { id: Schema.Number, cart: Cart },
  FailedSendChange: { id: Schema.Number, reason: Schema.String },
  SucceededPlaceOrder: { order: PlacedOrder },
  FailedPlaceOrder: { reason: Schema.String },
  SucceededCancelOrder: { id: Schema.Number },
  FailedCancelOrder: { id: Schema.Number, reason: Schema.String }
})

const CartState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  // `totalsKnown` is false once an order has emptied the cart: the server hasn't said what
  // an empty cart's amounts are.
  Loaded: { server: Cart, totalsKnown: Schema.Boolean }
})

// `at` is the id the next write would get when the error came. A write made after the error
// has an id of at least `at`, and only such a write's acceptance clears it.
const WriteError = Schema.Struct({ reason: Schema.String, at: Schema.Number })
type WriteError = typeof WriteError.Type

const OrderError = Schema.Struct({
  kind: Schema.Literals(["cancel", "reorder"]),
  orderId: Schema.Number,
  reason: Schema.String,
  at: Schema.Number
})
type OrderError = typeof OrderError.Type

const StoreModel = Schema.Struct({
  cart: CartState,
  // The latest `fetchCart`. An answer to an earlier one is ignored.
  ask: Schema.Number,
  nextId: Schema.Number,
  // The changes the server hasn't answered, in the order they were made.
  pending: Schema.Array(Schema.Struct({ id: Schema.Number, change: Change })),
  changeError: Schema.NullOr(WriteError),
  promoInput: Schema.String,
  promoError: Schema.NullOr(WriteError),
  placing: Schema.Boolean,
  placed: Schema.NullOr(PlacedOrder),
  orderError: Schema.NullOr(Schema.String),
  // The cancellations waiting or accepted. Accepted ones stay: a list asked for earlier may
  // still say `placed`.
  cancels: Schema.Array(Schema.Struct({ id: Schema.Number, orderId: Schema.Number })),
  orderErrors: Schema.Array(OrderError)
})
type StoreModel = typeof StoreModel.Type

class LoadCart extends Command.Service<LoadCart>()("shop/LoadCart", {
  // `patient` keeps asking, for a reload behind a cart that is already on screen.
  args: { ask: Schema.Number, patient: Schema.Boolean },
  success: StoreMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ ask, patient }) => {
    const load = call(api.fetchCart)
    return (patient
      ? Effect.retry(load, Schedule.min([Schedule.exponential("1 second"), Schedule.spaced("30 seconds")]))
      : load).pipe(Effect.match({
        onSuccess: (cart) => StoreMessage.SucceededLoadCart({ ask, cart }),
        onFailure: ({ reason }) => StoreMessage.FailedLoadCart({ ask, reason })
      }))
  })
}

// One Command for every change, so that answers reach `update` in the order they arrive.
class SendChange extends Command.Service<SendChange>()("shop/SendChange", {
  args: { id: Schema.Number, change: Change },
  success: StoreMessage
}) {
  static readonly layer = this.toLayer(({ id, change }) =>
    call(() =>
      Change.match(change, {
        SetQuantity: ({ line }) => api.setQuantity(line.sku, line.qty),
        ApplyPromo: ({ code }) => api.applyPromo(code),
        RemovePromo: () => api.removePromo(),
        Reorder: ({ orderId }) => api.reorder(orderId)
      })
    ).pipe(Effect.match({
      onSuccess: (cart) => StoreMessage.SucceededSendChange({ id, cart }),
      onFailure: ({ reason }) => StoreMessage.FailedSendChange({ id, reason })
    }))
  )
}

class PlaceOrder extends Command.Service<PlaceOrder>()("shop/PlaceOrder", {
  success: StoreMessage,
  invalidates: () => [OrdersTag, ProductsTag]
}) {
  static readonly layer = this.toLayer(() =>
    call(api.placeOrder).pipe(Effect.match({
      onSuccess: (order) => StoreMessage.SucceededPlaceOrder({ order }),
      onFailure: ({ reason }) => StoreMessage.FailedPlaceOrder({ reason })
    }))
  )
}

class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { id: Schema.Number, orderId: Schema.Number },
  success: StoreMessage
}) {
  static readonly layer = this.toLayer(({ id, orderId }) =>
    call(() => api.cancelOrder(orderId)).pipe(Effect.match({
      onSuccess: () => StoreMessage.SucceededCancelOrder({ id }),
      onFailure: ({ reason }) => StoreMessage.FailedCancelOrder({ id, reason })
    }))
  )
}

export const StoreLayer = Layer.mergeAll(LoadCart.layer, SendChange.layer, PlaceOrder.layer, CancelOrder.layer)

const shownCart = ({ cart, pending }: StoreModel) =>
  cart._tag === "Loaded" ? show(cart.server, pending.map(({ change }) => change)) : null

const canChange = (model: StoreModel) => model.cart._tag === "Loaded" && !model.placing

const canPlace = (model: StoreModel) =>
  canChange(model) && knownTotals(model) !== null && (shownCart(model)?.lines.length ?? 0) > 0

/** The server's amounts, while they are for the cart on screen. */
const knownTotals = ({ cart, pending }: StoreModel) =>
  cart._tag === "Loaded" && cart.totalsKnown && pending.length === 0 ? cart.server : null

const clearedBy = (id: number, error: WriteError | null) => error !== null && id >= error.at ? null : error

// An accepted cancel or reorder clears the errors that came before it was made. A declined one
// does too, and adds its own.
const orderErrorsAfter = (model: StoreModel, id: number, error?: Omit<OrderError, "at">) => {
  const kept = model.orderErrors.filter((old) =>
    id < old.at && !(old.kind === error?.kind && old.orderId === error.orderId)
  )
  return error === undefined ? kept : [...kept, { ...error, at: model.nextId }]
}

/** What the pages read. */
const shared = (model: StoreModel) => ({
  status: model.cart,
  cart: shownCart(model),
  totals: knownTotals(model),
  canChange: canChange(model),
  canPlace: canPlace(model),
  changeError: model.changeError?.reason ?? null,
  promoInput: model.promoInput,
  promoError: model.promoError?.reason ?? null,
  placing: model.placing,
  placed: model.placed,
  orderError: model.orderError,
  cancelled: model.cancels.map(({ orderId }) => orderId),
  orderErrors: model.orderErrors
})
export type Shared = ReturnType<typeof shared>

const definition = Component.define({
  name: "Store",
  model: StoreModel,
  message: StoreMessage,
  shares: {
    value: ({ model }): Shared => shared(model),
    receives: [
      "ClickedRetryCart",
      "ClickedAdd",
      "ClickedPlus",
      "ClickedMinus",
      "ClickedRemove",
      "UpdatedPromoInput",
      "SubmittedPromoCode",
      "ClickedRemovePromo",
      "ClickedPlaceOrder",
      "ClickedCancel",
      "ClickedReorder",
      "SelectedOrder"
    ]
  },
  // It holds writes in flight, which a restored Model would wait for in vain.
  restore: false
})

export const Store = definition.make({
  init: ($) =>
    $.set({
      cart: CartState.Loading(),
      ask: 0,
      nextId: 0,
      pending: [],
      changeError: null,
      promoInput: "",
      promoError: null,
      placing: false,
      placed: null,
      orderError: null,
      cancels: [],
      orderErrors: []
    }).run(LoadCart.make({ ask: 0, patient: false })),
  update: ($, message) => {
    const model = $.model

    const change = (change: Change) =>
      canChange(model)
        ? $.evolve({
          nextId: model.nextId + 1,
          pending: [...model.pending, { id: model.nextId, change }]
        }).run(SendChange.make({ id: model.nextId, change }))
        : $.set(model)

    const changeLine = (sku: string, quantity: (shown: number) => number) => {
      const line = shownCart(model)?.lines.find((line) => line.sku === sku)
      return line === undefined
        ? $.set(model)
        : change(Change.SetQuantity({ line: { ...line, qty: quantity(line.qty) } }))
    }

    // Asks for the amounts of a cart they aren't known for, once no change's answer will bring
    // them. The answer counts only if nothing has changed the cart since.
    const settled = (next: StoreModel) =>
      next.cart._tag === "Loaded" && !next.cart.totalsKnown && next.pending.length === 0
        ? $.set({ ...next, ask: next.ask + 1 }).run(LoadCart.make({ ask: next.ask + 1, patient: true }))
        : $.set(next)

    return StoreMessage.match(message, {
      ClickedRetryCart: () =>
        model.cart._tag === "Failed"
          ? $.evolve({ cart: CartState.Loading(), ask: model.ask + 1 })
            .run(LoadCart.make({ ask: model.ask + 1, patient: false }))
          : $.set(model),
      SucceededLoadCart: ({ ask, cart }) =>
        ask !== model.ask || model.pending.length > 0 || (model.cart._tag === "Loaded" && model.cart.totalsKnown)
          ? $.set(model)
          : $.evolve({ cart: CartState.Loaded({ server: cart, totalsKnown: true }) }),
      FailedLoadCart: ({ ask, reason }) =>
        ask === model.ask && model.cart._tag === "Loading"
          ? $.evolve({ cart: CartState.Failed({ reason }) })
          : $.set(model),

      ClickedAdd: ({ product: { sku, name, price, stock } }) => {
        const shown = quantityOf(shownCart(model)?.lines ?? [], sku)
        return shown < stock
          ? change(Change.SetQuantity({ line: { sku, name, price, qty: shown + 1 } }))
          : $.set(model)
      },
      ClickedPlus: ({ sku }) => changeLine(sku, (shown) => shown + 1),
      ClickedMinus: ({ sku }) => changeLine(sku, (shown) => shown - 1),
      ClickedRemove: ({ sku }) => changeLine(sku, () => 0),
      UpdatedPromoInput: ({ value }) => $.evolve({ promoInput: value }),
      SubmittedPromoCode: () => {
        const code = model.promoInput.trim()
        return code === "" ? $.set(model) : change(Change.ApplyPromo({ code }))
      },
      ClickedRemovePromo: () =>
        shownCart(model)?.promo == null ? $.set(model) : change(Change.RemovePromo()),
      ClickedReorder: ({ orderId, lines }) => change(Change.Reorder({ orderId, lines })),

      SucceededSendChange: ({ id, cart }) => {
        const answered = model.pending.find((entry) => entry.id === id)
        if (answered === undefined) return $.set(model)
        const next: StoreModel = {
          ...model,
          // Answers arrive in the order the server made the changes, so the last one is the
          // server's cart.
          cart: CartState.Loaded({ server: cart, totalsKnown: true }),
          pending: model.pending.filter((entry) => entry !== answered)
        }
        return $.set(Change.match(answered.change, {
          SetQuantity: (): StoreModel => ({ ...next, changeError: clearedBy(id, model.changeError) }),
          ApplyPromo: ({ code }): StoreModel => ({
            ...next,
            promoError: clearedBy(id, model.promoError),
            promoInput: model.promoInput.trim() === code ? "" : model.promoInput
          }),
          RemovePromo: (): StoreModel => ({ ...next, promoError: clearedBy(id, model.promoError) }),
          Reorder: (): StoreModel => ({ ...next, orderErrors: orderErrorsAfter(model, id) })
        }))
      },
      FailedSendChange: ({ id, reason }) => {
        const answered = model.pending.find((entry) => entry.id === id)
        if (answered === undefined) return $.set(model)
        const next: StoreModel = { ...model, pending: model.pending.filter((entry) => entry !== answered) }
        const error: WriteError = { reason, at: model.nextId }
        return settled(Change.match(answered.change, {
          SetQuantity: (): StoreModel => ({ ...next, changeError: error }),
          ApplyPromo: (): StoreModel => ({ ...next, promoError: error }),
          RemovePromo: (): StoreModel => ({ ...next, promoError: error }),
          Reorder: ({ orderId }): StoreModel => ({
            ...next,
            orderErrors: orderErrorsAfter(model, id, { kind: "reorder", orderId, reason })
          })
        }))
      },

      ClickedPlaceOrder: () =>
        canPlace(model) ? $.evolve({ placing: true, placed: null }).run(PlaceOrder.make()) : $.set(model),
      SucceededPlaceOrder: ({ order }) =>
        settled({
          ...model,
          placing: false,
          placed: order,
          orderError: null,
          cart: CartState.Loaded({ server: emptyCart, totalsKnown: false })
        }),
      FailedPlaceOrder: ({ reason }) => $.evolve({ placing: false, orderError: reason }),

      ClickedCancel: ({ orderId }) =>
        model.cancels.some((cancel) => cancel.orderId === orderId)
          ? $.set(model)
          : $.evolve({
            nextId: model.nextId + 1,
            cancels: [...model.cancels, { id: model.nextId, orderId }]
          }).run(CancelOrder.make({ id: model.nextId, orderId })),
      SucceededCancelOrder: ({ id }) => $.evolve({ orderErrors: orderErrorsAfter(model, id) }),
      FailedCancelOrder: ({ id, reason }) => {
        const declined = model.cancels.find((cancel) => cancel.id === id)
        return declined === undefined ? $.set(model) : $.evolve({
          cancels: model.cancels.filter((cancel) => cancel !== declined),
          orderErrors: orderErrorsAfter(model, id, { kind: "cancel", orderId: declined.orderId, reason })
        })
      },
      SelectedOrder: () => $.evolve({ orderErrors: [] })
    })
  }
})
