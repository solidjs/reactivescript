// The cart belongs to the app: one provider hosted on the root (main.ts) issues every change to it, so a change goes on
// when the page that asked for it closes (a Command is interrupted when the instance that issued it goes). The cart
// itself is the GetCart query entry: each change lays its guess over it and stores its answer (server.ts), and every
// reader sees the same entry. The provider keeps what the query entry can't: which changes are still out, and their
// errors.
import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Line, PlaceOrder, ApplyPromo, RemovePromo, Reorder, SetQuantity } from "./server.ts"

const Kind = Schema.Literals(["qty", "promo", "unpromo", "reorder"])

export const qtyFields = { sku: Schema.String, name: Schema.String, price: Schema.Number, qty: Schema.Number }
export const reorderFields = { id: Schema.Number, lines: Schema.Array(Line), token: Schema.String }

export const CartMessage = UiSchema.TaggedEnum({
  // what readers send
  ClickedQty: qtyFields,
  TypedPromo: { value: Schema.String },
  ClickedApply: {},
  ClickedRemovePromo: {},
  ClickedReorder: reorderFields,
  ClickedPlaceOrder: {},
  // how the server answered
  Settled: { seq: Schema.Number },
  AppliedPromo: { seq: Schema.Number, code: Schema.String },
  Declined: { seq: Schema.Number, reason: Schema.String },
  Placed: { id: Schema.Number, total: Schema.Number },
  DeclinedOrder: { reason: Schema.String }
})
type CartMessage = typeof CartMessage.Type

const InAir = Schema.Struct({ seq: Schema.Number, kind: Kind, code: Schema.String, token: Schema.String })
type InAir = typeof InAir.Type

const CartModel = Schema.Struct({
  seq: Schema.Number,
  inAir: Schema.Array(InAir),
  promoInput: Schema.String,
  changeError: Schema.String,
  promoError: Schema.String,
  // the reorder's error belongs to the detail that asked for it (its token)
  reorderError: Schema.NullOr(Schema.Struct({ token: Schema.String, message: Schema.String })),
  placing: Schema.Boolean,
  placed: Schema.NullOr(Schema.Struct({ id: Schema.Number, total: Schema.Number })),
  orderError: Schema.String
})
type CartModel = typeof CartModel.Type

/** the code being applied, while the last promo change still out is an apply */
const applyingOf = (inAir: ReadonlyArray<InAir>) => {
  const last = inAir.filter((c) => c.kind === "promo" || c.kind === "unpromo").at(-1)
  return last?.kind === "promo" ? last.code : null
}

export const CartProvider = Component.define({
  name: "CartProvider",
  model: CartModel,
  message: CartMessage,
  restore: false,
  shares: {
    value: ({ model }) => ({
      updating: model.inAir.length > 0,
      applying: applyingOf(model.inAir),
      placing: model.placing,
      placed: model.placed,
      promoInput: model.promoInput,
      changeError: model.changeError,
      promoError: model.promoError,
      reorderError: model.reorderError,
      orderError: model.orderError
    }),
    receives: ["ClickedQty", "TypedPromo", "ClickedApply", "ClickedRemovePromo", "ClickedReorder", "ClickedPlaceOrder"]
  }
}).make({
  init: (): CartModel => ({
    seq: 0,
    inAir: [],
    promoInput: "",
    changeError: "",
    promoError: "",
    reorderError: null,
    placing: false,
    placed: null,
    orderError: ""
  }),
  update: {
    // a change clears its kind's error when it starts, and shows its own if it is declined
    ClickedQty: ($, { sku, name, price, qty }) => {
      const seq = $.model.seq + 1
      return $.evolve({ seq, inAir: (a) => [...a, { seq, kind: "qty" as const, code: "", token: "" }], changeError: "" })
        .run(SetQuantity.make({ sku, name, price, qty }).pipe(answered(seq)))
    },
    TypedPromo: ($, { value }) => $.evolve({ promoInput: value }),
    ClickedApply: ($) => {
      const code = $.model.promoInput
      if (code === "") return $.model
      const seq = $.model.seq + 1
      return $.evolve({ seq, inAir: (a) => [...a, { seq, kind: "promo" as const, code, token: "" }], promoError: "" })
        .run(ApplyPromo.make({ code }).pipe(Command.match({
          onSuccess: () => CartMessage.AppliedPromo({ seq, code }),
          onFailure: (reason: string) => CartMessage.Declined({ seq, reason })
        })))
    },
    ClickedRemovePromo: ($) => {
      const seq = $.model.seq + 1
      return $.evolve({ seq, inAir: (a) => [...a, { seq, kind: "unpromo" as const, code: "", token: "" }], promoError: "" })
        .run(RemovePromo.make().pipe(answered(seq)))
    },
    ClickedReorder: ($, { id, lines, token }) => {
      const seq = $.model.seq + 1
      return $.evolve({ seq, inAir: (a) => [...a, { seq, kind: "reorder" as const, code: "", token }], reorderError: null })
        .run(Reorder.make({ id, lines }).pipe(answered(seq)))
    },
    // the server empties the cart: the order's answer waits for the cart to be asked again, so the lock holds until the
    // empty cart is on screen
    ClickedPlaceOrder: ($) =>
      $.model.placing
        ? $.model
        : $.evolve({ placing: true, orderError: "" }).run(PlaceOrder.make().pipe(
          Command.match({
            onSuccess: ({ id, total }) => CartMessage.Placed({ id, total }),
            onFailure: (reason: string) => CartMessage.DeclinedOrder({ reason })
          }),
          Command.afterRefetch("Infinity")
        )),
    Settled: ($, { seq }) => $.evolve({ inAir: done(seq) }),
    AppliedPromo: ($, { seq, code }) =>
      $.evolve({ inAir: done(seq), promoInput: (now) => (now === code ? "" : now) }),
    Declined: ($, { seq, reason }) => {
      const change = $.model.inAir.find((c) => c.seq === seq)
      const next = { ...$.model, inAir: done(seq)($.model.inAir) }
      if (change === undefined) return next
      switch (change.kind) {
        case "qty": return { ...next, changeError: reason }
        case "promo":
        case "unpromo": return { ...next, promoError: reason }
        case "reorder": return { ...next, reorderError: { token: change.token, message: reason } }
      }
    },
    Placed: ($, { id, total }) => $.evolve({ placing: false, placed: { id, total } }),
    DeclinedOrder: ($, { reason }) => $.evolve({ placing: false, orderError: reason })
  }
})

const done = (seq: number) => (a: ReadonlyArray<InAir>) => a.filter((c) => c.seq !== seq)
const answered = (seq: number) =>
  Command.match({
    onSuccess: () => CartMessage.Settled({ seq }),
    onFailure: (reason: string) => CartMessage.Declined({ seq, reason })
  })

export type { CartMessage as CartMessageType }
