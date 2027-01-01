import { Schema } from "effect"
import { UiSchema } from "effect/ui"

// Schemas for the app's Model and messages. Amounts are cents.

export const Tab = Schema.Literals(["shop", "cart", "orders"])
export type Tab = typeof Tab.Type

export const Aisle = Schema.Literals(["fruit", "bakery", "dairy"])
export type Aisle = typeof Aisle.Type

export const OrderStatus = Schema.Literals(["placed", "cancelled"])

export const Product = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  stock: Schema.Number
})

export const Line = Schema.Struct({
  sku: Schema.String,
  name: Schema.String,
  price: Schema.Number,
  qty: Schema.Number
})

export type Line = typeof Line.Type

export const CartS = Schema.Struct({
  lines: Schema.Array(Line),
  promo: Schema.NullOr(Schema.String),
  subtotal: Schema.Number,
  discount: Schema.Number,
  delivery: Schema.Number,
  total: Schema.Number
})
export type Cart = typeof CartS.Type

export const OrderS = Schema.Struct({
  id: Schema.Number,
  items: Schema.Number,
  total: Schema.Number,
  status: OrderStatus
})

// An error text that stops showing once a later change is accepted. `after` is
// the counter of issued writes when the error was set: only a write issued
// after that point clears it.
export const Stamped = Schema.Struct({ text: Schema.String, after: Schema.Number })
export const OrderStamped = Schema.Struct({
  order: Schema.Number,
  text: Schema.String,
  after: Schema.Number
})

// Cart writes the user has made that the server has not answered yet. They are
// shown on top of the last answer the server gave.
export const Pending = UiSchema.TaggedEnum({
  SetQuantity: {
    id: Schema.Number,
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  AddLines: {
    id: Schema.Number,
    order: Schema.Number,
    lines: Schema.Array(Line)
  },
  ApplyPromo: { id: Schema.Number, code: Schema.String },
  RemovePromo: { id: Schema.Number }
})
export type Pending = typeof Pending.Type

export const CartLoad = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { cart: CartS }
})

export const ProductsLoad = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { items: Schema.Array(Product) }
})

export const OrdersLoad = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { orders: Schema.Array(OrderS) }
})

export const DetailLoad = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { lines: Schema.Array(Line) }
})

export const Model = Schema.Struct({
  tab: Tab,
  // counter for every request and cart write; ids and "after" stamps come from it
  seq: Schema.Number,

  cart: CartLoad,
  pending: Schema.Array(Pending),
  changeError: Schema.NullOr(Stamped),

  promoInput: Schema.String,
  promoError: Schema.NullOr(Stamped),

  placing: Schema.Boolean,
  orderStatus: Schema.NullOr(Schema.String),
  orderError: Schema.NullOr(Stamped),

  aisle: Aisle,
  productsReq: Schema.Number,
  products: ProductsLoad,

  ordersReq: Schema.Number,
  orders: OrdersLoad,
  selected: Schema.NullOr(Schema.Number),
  selectReq: Schema.Number,
  detail: DetailLoad,
  cancelError: Schema.NullOr(OrderStamped),
  reorderError: Schema.NullOr(OrderStamped)
})
export type Model = typeof Model.Type

export const Msg = UiSchema.TaggedEnum({
  ClickedTab: { tab: Tab },

  ClickedAisle: { aisle: Aisle },
  ClickedRetryProducts: {},
  CompletedFetchProducts: { req: Schema.Number, items: Schema.Array(Product) },
  FailedFetchProducts: { req: Schema.Number, reason: Schema.String },

  ClickedChangeQuantity: {
    sku: Schema.String,
    name: Schema.String,
    price: Schema.Number,
    qty: Schema.Number
  },
  SucceededChangeQuantity: { id: Schema.Number, cart: CartS },
  FailedChangeQuantity: { id: Schema.Number, reason: Schema.String },

  CompletedLoadCart: { cart: CartS },
  FailedLoadCart: { reason: Schema.String },
  ClickedRetryCart: {},

  UpdatedPromoInput: { value: Schema.String },
  ClickedApplyPromo: {},
  SucceededApplyPromo: { id: Schema.Number, cart: CartS },
  FailedApplyPromo: { id: Schema.Number, reason: Schema.String },
  ClickedRemovePromo: {},
  SucceededRemovePromo: { id: Schema.Number, cart: CartS },
  FailedRemovePromo: { id: Schema.Number, reason: Schema.String },

  ClickedPlaceOrder: {},
  SucceededPlaceOrder: { id: Schema.Number, order: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { id: Schema.Number, reason: Schema.String },

  CompletedFetchOrders: { req: Schema.Number, orders: Schema.Array(OrderS) },
  FailedFetchOrders: { req: Schema.Number, reason: Schema.String },
  ClickedOrder: { id: Schema.Number },
  CompletedFetchOrder: { req: Schema.Number, lines: Schema.Array(Line) },
  FailedFetchOrder: { req: Schema.Number, reason: Schema.String },
  ClickedCancelOrder: { order: Schema.Number },
  SucceededCancelOrder: { id: Schema.Number, order: Schema.Number },
  FailedCancelOrder: { id: Schema.Number, order: Schema.Number, reason: Schema.String },
  ClickedReorder: {},
  SucceededReorder: { id: Schema.Number, cart: CartS },
  FailedReorder: { id: Schema.Number, order: Schema.Number, reason: Schema.String }
})
export type Msg = typeof Msg.Type
