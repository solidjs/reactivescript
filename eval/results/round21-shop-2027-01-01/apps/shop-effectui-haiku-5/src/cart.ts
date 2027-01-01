// The cart belongs to the whole app: a provider hosted on the root, so its
// Commands outlive the pages that show it. Every change is an optimistic
// operation over the last answer from the server, and a change's answer removes
// that operation.
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { reasonOf } from "./money"

export const Line = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  qty: Schema.Number
})
export type Line = typeof Line.Type

export const CartData = Schema.Struct({
  lines: Schema.Array(Line),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})
export type CartData = typeof CartData.Type

export const Product = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  stock: Schema.Number
})
export type Product = typeof Product.Type

export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type

const EMPTY_CART: CartData = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }

// A change the app has made that the server hasn't answered yet.
const Op = UiSchema.TaggedEnum({
  Quantity: {
    id: Schema.Number,
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  Reorder: { id: Schema.Number, lines: Schema.Array(Line) },
  Promo: { id: Schema.Number, code: Schema.NullOr(Schema.String) }
})
type Op = typeof Op.Type

export const CartModel = Schema.Struct({
  // The last answer from the server, or null until the cart has loaded.
  cart: Schema.NullOr(CartData),
  loadError: Schema.NullOr(Schema.String),
  ops: Schema.Array(Op),
  // The counter every change takes its number from.
  seq: Schema.Number,
  // `after` is the counter when the change was declined: a quantity change
  // with a larger number was made after the decline.
  changeError: Schema.NullOr(Schema.Struct({ reason: Schema.String, after: Schema.Number })),
  promoInput: Schema.String,
  promoError: Schema.NullOr(Schema.String),
  placing: Schema.Boolean,
  placed: Schema.NullOr(Schema.Struct({ id: Schema.Number, total: Schema.Number })),
  orderError: Schema.NullOr(Schema.String),
  reorderError: Schema.NullOr(Schema.Struct({ id: Schema.Number, reason: Schema.String }))
})
export type CartModel = typeof CartModel.Type

// Messages from the pages (the intents) and from the Commands (the results).
const intents = {
  ClickedAdd: { sku: Schema.String, name: Schema.String, price: Schema.Number, stock: Schema.Number },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  RetriedCart: {},
  UpdatedPromoInput: { code: Schema.String },
  ClickedApplyPromo: {},
  ClickedRemovePromo: {},
  ClickedPlaceOrder: {},
  ClickedReorder: { id: Schema.Number, lines: Schema.Array(Line) },
  SelectedOrder: { id: Schema.Number },
  StartedCancelOrder: {}
}

const results = {
  SucceededFetchCart: { cart: CartData },
  FailedFetchCart: { reason: Schema.String },
  SucceededChangeQuantity: { seq: Schema.Number, cart: CartData },
  FailedChangeQuantity: { seq: Schema.Number, reason: Schema.String },
  SucceededApplyPromo: { seq: Schema.Number, code: Schema.String, cart: CartData },
  FailedApplyPromo: { seq: Schema.Number, reason: Schema.String },
  SucceededRemovePromo: { seq: Schema.Number, cart: CartData },
  FailedRemovePromo: { seq: Schema.Number, reason: Schema.String },
  SucceededPlaceOrder: { id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { reason: Schema.String },
  SucceededReorder: { seq: Schema.Number, id: Schema.Number, cart: CartData },
  FailedReorder: { seq: Schema.Number, id: Schema.Number, reason: Schema.String }
}

export const CartMessage = UiSchema.TaggedEnum({ ...intents, ...results })
export type CartMessage = typeof CartMessage.Type

/** The intents a page may send to the cart. */
export const CART_INTENTS = [
  "ClickedAdd",
  "ClickedPlus",
  "ClickedMinus",
  "ClickedRemove",
  "RetriedCart",
  "UpdatedPromoInput",
  "ClickedApplyPromo",
  "ClickedRemovePromo",
  "ClickedPlaceOrder",
  "ClickedReorder",
  "SelectedOrder",
  "StartedCancelOrder"
] as const

// Commands. Each one's body turns the API's answer into the cart's message.
const FetchCart = Command.make("cart/FetchCart", {}, () =>
  Effect.tryPromise({ try: () => Api.fetchCart(), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: (cart) => CartMessage.SucceededFetchCart({ cart }),
      onFailure: (reason) => CartMessage.FailedFetchCart({ reason })
    })
  ))

const SetQuantity = Command.make(
  "cart/SetQuantity",
  { args: { seq: Schema.Number, sku: Schema.String, qty: Schema.Number } },
  ({ seq, sku, qty }) =>
    Effect.tryPromise({ try: () => Api.setQuantity(sku, qty), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (cart) => CartMessage.SucceededChangeQuantity({ seq, cart }),
        onFailure: (reason) => CartMessage.FailedChangeQuantity({ seq, reason })
      })
    )
)

const ApplyPromo = Command.make(
  "cart/ApplyPromo",
  { args: { seq: Schema.Number, code: Schema.String } },
  ({ seq, code }) =>
    Effect.tryPromise({ try: () => Api.applyPromo(code), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (cart) => CartMessage.SucceededApplyPromo({ seq, code, cart }),
        onFailure: (reason) => CartMessage.FailedApplyPromo({ seq, reason })
      })
    )
)

const RemovePromo = Command.make("cart/RemovePromo", { args: { seq: Schema.Number } }, ({ seq }) =>
  Effect.tryPromise({ try: () => Api.removePromo(), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: (cart) => CartMessage.SucceededRemovePromo({ seq, cart }),
      onFailure: (reason) => CartMessage.FailedRemovePromo({ seq, reason })
    })
  ))

const PlaceOrder = Command.make("cart/PlaceOrder", {}, () =>
  Effect.tryPromise({ try: () => Api.placeOrder(), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: ({ id, total }) => CartMessage.SucceededPlaceOrder({ id, total }),
      onFailure: (reason) => CartMessage.FailedPlaceOrder({ reason })
    })
  ))

const Reorder = Command.make("cart/Reorder", { args: { seq: Schema.Number, id: Schema.Number } }, ({ seq, id }) =>
  Effect.tryPromise({ try: () => Api.reorder(id), catch: reasonOf }).pipe(
    Effect.match({
      onSuccess: (cart) => CartMessage.SucceededReorder({ seq, id, cart }),
      onFailure: (reason) => CartMessage.FailedReorder({ seq, id, reason })
    })
  ))

export const initialCartModel: CartModel = {
  cart: null,
  loadError: null,
  ops: [],
  seq: 0,
  changeError: null,
  promoInput: "",
  promoError: null,
  placing: false,
  placed: null,
  orderError: null,
  reorderError: null
}

/** The lines as shown: the server's lines with every unanswered change applied in order. */
export const shownLines = (cart: CartData | null, ops: ReadonlyArray<Op>): Array<Line> => {
  let lines: Array<Line> = cart === null ? [] : cart.lines.map((line) => ({ ...line }))
  const add = (sku: string, name: string, price: number, qty: number) => {
    if (qty <= 0) return
    const found = lines.some((line) => line.sku === sku)
    lines = found
      ? lines.map((line) => (line.sku === sku ? { ...line, qty: line.qty + qty } : line))
      : [...lines, { sku, name, price, qty }]
  }
  for (const op of ops) {
    if (op._tag === "Quantity") {
      lines = op.qty === 0
        ? lines.filter((line) => line.sku !== op.sku)
        : lines.some((line) => line.sku === op.sku)
        ? lines.map((line) => (line.sku === op.sku ? { ...line, qty: op.qty } : line))
        : [...lines, { sku: op.sku, name: op.name, price: op.price, qty: op.qty }]
    } else if (op._tag === "Reorder") {
      for (const line of op.lines) add(line.sku, line.name, line.price, line.qty)
    }
  }
  return lines
}

const shownQty = (model: CartModel, sku: string): number =>
  shownLines(model.cart, model.ops).find((line) => line.sku === sku)?.qty ?? 0

/** What the pages read: the shown cart, its state and the errors. */
export const cartView = (model: CartModel) => {
  let promoOp: { readonly code: string | null } | undefined
  for (const op of model.ops) if (op._tag === "Promo") promoOp = op
  const shownPromo = promoOp !== undefined ? promoOp.code : (model.cart?.promo ?? null)
  const lines = shownLines(model.cart, model.ops)
  return {
    loaded: model.cart !== null,
    loadError: model.loadError,
    // Nothing can change the cart: while it has not loaded, or an order is placed.
    blocked: model.cart === null || model.placing,
    lines,
    count: lines.reduce((n, line) => n + line.qty, 0),
    updating: model.ops.length > 0,
    // The code shown, and whether it is still being applied.
    promo: shownPromo,
    applying: promoOp !== undefined && promoOp.code !== null,
    // The server's amounts. Shown only while nothing is updating.
    amounts: model.cart,
    promoInput: model.promoInput,
    promoError: model.promoError,
    changeError: model.changeError,
    placing: model.placing,
    placed: model.placed,
    orderError: model.orderError,
    reorderError: model.reorderError,
    shownQty: (sku: string) => shownQty(model, sku)
  }
}

export type CartView = ReturnType<typeof cartView>

const withQuantity = (model: CartModel, sku: string, name: string, price: number, qty: number) => {
  const seq = model.seq + 1
  return {
    model: { ...model, seq, ops: [...model.ops, { _tag: "Quantity" as const, id: seq, sku, name, price, qty }] },
    command: SetQuantity.make({ seq, sku, qty })
  }
}

export const CartProvider = Html.component({
  name: "CartProvider",
  model: CartModel,
  message: CartMessage,
  shares: {
    value: ({ model }) => cartView(model),
    receives: [...CART_INTENTS]
  }
}).make({
  init: ($) => $.set(initialCartModel).run(FetchCart.make()),
  update: {
    ClickedAdd: ($, { sku, name, price, stock }) => {
      const model = $.model
      if (cartView(model).blocked || shownQty(model, sku) >= stock) return model
      const next = withQuantity(model, sku, name, price, shownQty(model, sku) + 1)
      return $.set(next.model).run(next.command)
    },
    ClickedPlus: ($, { sku }) => {
      const model = $.model
      const line = cartView(model).lines.find((l) => l.sku === sku)
      if (line === undefined || cartView(model).blocked) return model
      const next = withQuantity(model, sku, line.name, line.price, line.qty + 1)
      return $.set(next.model).run(next.command)
    },
    ClickedMinus: ($, { sku }) => {
      const model = $.model
      const line = cartView(model).lines.find((l) => l.sku === sku)
      if (line === undefined || cartView(model).blocked) return model
      const next = withQuantity(model, sku, line.name, line.price, line.qty - 1)
      return $.set(next.model).run(next.command)
    },
    ClickedRemove: ($, { sku }) => {
      const model = $.model
      const line = cartView(model).lines.find((l) => l.sku === sku)
      if (line === undefined || cartView(model).blocked) return model
      const next = withQuantity(model, sku, line.name, line.price, 0)
      return $.set(next.model).run(next.command)
    },
    RetriedCart: ($) => {
      const model = $.model
      if (model.cart !== null) return model
      return $.set({ ...model, loadError: null }).run(FetchCart.make())
    },
    UpdatedPromoInput: ($, { code }) => ({ ...$.model, promoInput: code }),
    ClickedApplyPromo: ($) => {
      const model = $.model
      const code = model.promoInput.trim()
      if (cartView(model).blocked || code === "") return model
      const seq = model.seq + 1
      return $.set({
        ...model,
        seq,
        promoError: null,
        ops: [...model.ops, { _tag: "Promo" as const, id: seq, code }]
      }).run(ApplyPromo.make({ seq, code }))
    },
    ClickedRemovePromo: ($) => {
      const model = $.model
      if (cartView(model).blocked) return model
      const seq = model.seq + 1
      return $.set({
        ...model,
        seq,
        promoError: null,
        ops: [...model.ops, { _tag: "Promo" as const, id: seq, code: null }]
      }).run(RemovePromo.make({ seq }))
    },
    ClickedPlaceOrder: ($) => {
      const model = $.model
      const view = cartView(model)
      if (view.blocked || view.updating || view.lines.length === 0) return model
      return $.set({ ...model, placing: true, orderError: null, placed: null }).run(PlaceOrder.make())
    },
    ClickedReorder: ($, { id, lines }) => {
      const model = $.model
      if (cartView(model).blocked || lines.length === 0) return model
      const seq = model.seq + 1
      return $.set({
        ...model,
        seq,
        reorderError: null,
        ops: [...model.ops, { _tag: "Reorder" as const, id: seq, lines }]
      }).run(Reorder.make({ seq, id }))
    },
    SelectedOrder: ($) => ({ ...$.model, reorderError: null }),
    StartedCancelOrder: ($) => ({ ...$.model, reorderError: null }),
    SucceededFetchCart: ($, { cart }) => ({ ...$.model, cart, loadError: null }),
    FailedFetchCart: ($, { reason }) => ({ ...$.model, loadError: reason }),
    SucceededChangeQuantity: ($, { seq, cart }) => {
      const model = $.model
      // An accepted change made after a decline clears that decline's error.
      const changeError = model.changeError !== null && seq > model.changeError.after ? null : model.changeError
      return { ...model, cart, changeError, ops: model.ops.filter((op) => op.id !== seq) }
    },
    FailedChangeQuantity: ($, { seq, reason }) => ({
      ...$.model,
      changeError: { reason, after: $.model.seq },
      ops: $.model.ops.filter((op) => op.id !== seq)
    }),
    SucceededApplyPromo: ($, { seq, code, cart }) => {
      const model = $.model
      return {
        ...model,
        cart,
        promoInput: model.promoInput.trim() === code ? "" : model.promoInput,
        ops: model.ops.filter((op) => op.id !== seq)
      }
    },
    FailedApplyPromo: ($, { seq, reason }) => ({
      ...$.model,
      promoError: reason,
      ops: $.model.ops.filter((op) => op.id !== seq)
    }),
    SucceededRemovePromo: ($, { seq, cart }) => ({
      ...$.model,
      cart,
      ops: $.model.ops.filter((op) => op.id !== seq)
    }),
    FailedRemovePromo: ($, { seq, reason }) => ({
      ...$.model,
      promoError: reason,
      ops: $.model.ops.filter((op) => op.id !== seq)
    }),
    SucceededPlaceOrder: ($, { id, total }) => ({
      ...$.model,
      placing: false,
      cart: EMPTY_CART,
      placed: { id, total }
    }),
    FailedPlaceOrder: ($, { reason }) => ({ ...$.model, placing: false, orderError: reason }),
    SucceededReorder: ($, { seq, cart }) => ({
      ...$.model,
      cart,
      ops: $.model.ops.filter((op) => op.id !== seq)
    }),
    FailedReorder: ($, { seq, id, reason }) => ({
      ...$.model,
      reorderError: { id, reason },
      ops: $.model.ops.filter((op) => op.id !== seq)
    })
  }
})
