// The app's Model and messages, and the steps `update` is made of.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import {
  Aisle,
  Cart,
  type CartChange,
  emptyCart,
  Line,
  Order,
  type OrderStatus,
  PendingChange,
  Product,
  type ShownCart,
  showCart
} from "./domain.ts"

export const Page = Schema.Literals(["shop", "cart", "orders"])
export type Page = typeof Page.Type

export const CartState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { confirmed: Cart }
})
export const ProductsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { products: Schema.Array(Product) }
})
export const OrdersState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { orders: Schema.Array(Order) }
})
export const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { lines: Schema.Array(Line) }
})
export const Checkout = UiSchema.TaggedEnum({
  Idle: {},
  Placing: {},
  Placed: { id: Schema.Number, total: Schema.Number },
  Declined: { message: Schema.String }
})

/** A declined request's error. `at` is the clock at the decline. */
const Declined = Schema.NullOr(Schema.Struct({ at: Schema.Number, message: Schema.String }))
type Declined = typeof Declined.Type

// `request` is the clock when the latest request was sent. An answer to any
// other request is out of date and is dropped.
const ShopPage = Schema.Struct({ aisle: Aisle, request: Schema.Number, products: ProductsState })
const OrdersPage = Schema.Struct({
  request: Schema.Number,
  list: OrdersState,
  selected: Schema.NullOr(Schema.Struct({ id: Schema.Number, request: Schema.Number, detail: DetailState })),
  cancelError: Declined,
  reorderError: Declined
})

export const AppModel = Schema.Struct({
  page: Page,
  /** counts up with every request and decline, to tell which came first */
  clock: Schema.Number,

  // The cart and what is done with it belong to the whole app.
  cart: CartState,
  pending: Schema.Array(PendingChange),
  /** after an order the server's amounts are unknown until it is asked again */
  amountsUnknown: Schema.Boolean,
  refresh: Schema.NullOr(Schema.Number),
  changeError: Declined,
  promoInput: Schema.String,
  promoError: Declined,
  checkout: Checkout,

  // Cancellations outlive the orders page: a list asked before the server
  // handled one still says `placed`.
  cancelling: Schema.Array(Schema.Number),
  cancelled: Schema.Array(Schema.Number),

  shop: ShopPage,
  orders: OrdersPage
})
export type AppModel = typeof AppModel.Type

export const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page },

  SucceededLoadCart: { cart: Cart },
  FailedLoadCart: { message: Schema.String },
  ClickedRetryCart: {},
  CompletedRefreshCart: { request: Schema.Number, cart: Cart },

  ClickedAdd: { product: Product },
  ClickedPlus: { sku: Schema.String },
  ClickedMinus: { sku: Schema.String },
  ClickedRemove: { sku: Schema.String },
  UpdatedPromoInput: { value: Schema.String },
  SubmittedPromo: {},
  ClickedRemovePromo: {},
  ClickedReorder: {},
  SucceededChangeCart: { id: Schema.Number, cart: Cart },
  FailedChangeCart: { id: Schema.Number, message: Schema.String },

  ClickedPlaceOrder: {},
  SucceededPlaceOrder: { id: Schema.Number, total: Schema.Number },
  FailedPlaceOrder: { message: Schema.String },

  ClickedAisle: { aisle: Aisle },
  ClickedRetryProducts: {},
  SucceededLoadProducts: { request: Schema.Number, products: Schema.Array(Product) },
  FailedLoadProducts: { request: Schema.Number, message: Schema.String },

  SucceededLoadOrders: { request: Schema.Number, orders: Schema.Array(Order) },
  FailedLoadOrders: { request: Schema.Number, message: Schema.String },
  ClickedOrder: { id: Schema.Number },
  SucceededLoadOrder: { request: Schema.Number, lines: Schema.Array(Line) },
  FailedLoadOrder: { request: Schema.Number, message: Schema.String },
  ClickedCancel: {},
  SucceededCancelOrder: { id: Schema.Number, madeAt: Schema.Number },
  FailedCancelOrder: { id: Schema.Number, madeAt: Schema.Number, message: Schema.String }
})
export type AppMessage = typeof AppMessage.Type

export const openShop = (request: number, aisle: Aisle = "fruit"): AppModel["shop"] => ({
  aisle,
  request,
  products: ProductsState.Loading()
})
export const openOrders = (request: number): AppModel["orders"] => ({
  request,
  list: OrdersState.Loading(),
  selected: null,
  cancelError: null,
  reorderError: null
})

export const initialModel: AppModel = {
  page: "shop",
  clock: 1,
  cart: CartState.Loading(),
  pending: [],
  amountsUnknown: false,
  refresh: null,
  changeError: null,
  promoInput: "",
  promoError: null,
  checkout: Checkout.Idle(),
  cancelling: [],
  cancelled: [],
  shop: openShop(1),
  orders: openOrders(0)
}

// Reading the Model

/** the cart as shown, or `null` while there is none */
export const shownCart = (model: AppModel): ShownCart | null =>
  model.cart._tag === "Ready" ? showCart(model.cart.confirmed, model.pending) : null

export const canChangeCart = (model: AppModel): boolean =>
  model.cart._tag === "Ready" && model.checkout._tag !== "Placing"

export const isUpdating = (model: AppModel): boolean => model.pending.length > 0 || model.amountsUnknown

export const canPlaceOrder = (model: AppModel): boolean =>
  canChangeCart(model) && !isUpdating(model) && (shownCart(model)?.lines.length ?? 0) > 0

export const statusOf = (model: AppModel, order: Order): OrderStatus =>
  model.cancelling.includes(order.id) || model.cancelled.includes(order.id) ? "cancelled" : order.status

/** the selected order's status as shown, or `null` when it isn't in the list */
export const selectedStatus = (model: AppModel): OrderStatus | null => {
  const { list, selected } = model.orders
  const order = list._tag === "Ready" ? list.orders.find(({ id }) => id === selected?.id) : undefined
  return order === undefined ? null : statusOf(model, order)
}

// Changing the Model

/** An accepted request clears an error only if it was made after that decline. */
const clearedBy = (error: Declined, madeAt: number): Declined => error !== null && madeAt > error.at ? null : error

export const clearOrderErrors = (orders: AppModel["orders"], madeAt: number): AppModel["orders"] => ({
  ...orders,
  cancelError: clearedBy(orders.cancelError, madeAt),
  reorderError: clearedBy(orders.reorderError, madeAt)
})

/** Puts `change` in the cart as shown. Its id is the new `clock`. */
export const addChange = (model: AppModel, change: CartChange): AppModel => ({
  ...model,
  clock: model.clock + 1,
  pending: [...model.pending, { id: model.clock + 1, change }]
})

export const acceptChange = (model: AppModel, id: number, cart: Cart): AppModel => {
  const change = model.pending.find((pending) => pending.id === id)?.change
  if (change === undefined) return model
  const next: AppModel = {
    ...model,
    cart: CartState.Ready({ confirmed: cart }),
    pending: model.pending.filter((pending) => pending.id !== id),
    amountsUnknown: false,
    refresh: null
  }
  switch (change._tag) {
    case "SetQuantity":
      return { ...next, changeError: clearedBy(model.changeError, id) }
    case "ApplyPromo":
      return {
        ...next,
        promoError: clearedBy(model.promoError, id),
        promoInput: model.promoInput.trim() === change.code ? "" : model.promoInput
      }
    case "RemovePromo":
      return { ...next, promoError: clearedBy(model.promoError, id) }
    case "Reorder":
      return { ...next, orders: clearOrderErrors(model.orders, id) }
  }
}

export const declineChange = (model: AppModel, id: number, message: string): AppModel => {
  const change = model.pending.find((pending) => pending.id === id)?.change
  if (change === undefined) return model
  const at = model.clock + 1
  const next: AppModel = {
    ...model,
    clock: at,
    pending: model.pending.filter((pending) => pending.id !== id)
  }
  const error = { at, message }
  switch (change._tag) {
    case "SetQuantity":
      return { ...next, changeError: error }
    case "ApplyPromo":
    case "RemovePromo":
      return { ...next, promoError: error }
    case "Reorder":
      // Never beside another order.
      return model.orders.selected?.id === change.orderId
        ? { ...next, orders: { ...clearOrderErrors(model.orders, id), reorderError: error } }
        : next
  }
}

export const acceptOrder = (model: AppModel, id: number, total: number): AppModel => ({
  ...model,
  clock: model.clock + 1,
  cart: CartState.Ready({ confirmed: emptyCart }),
  amountsUnknown: true,
  refresh: model.clock + 1,
  checkout: Checkout.Placed({ id, total })
})
