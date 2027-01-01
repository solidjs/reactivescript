// The shop's root component. One Model holds the cart, which belongs to the
// whole app, and the open page's state, which starts over when it is opened.
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  CancelOrder,
  ChangeCart,
  CommandsLayer,
  LoadCart,
  LoadOrder,
  LoadOrders,
  LoadProducts,
  PlaceOrder,
  RefreshCart
} from "./commands.ts"
import { CartChange, quantityOf, unitsOf } from "./domain.ts"
import {
  acceptChange,
  acceptOrder,
  addChange,
  AppMessage,
  AppModel,
  canChangeCart,
  canPlaceOrder,
  CartState,
  Checkout,
  clearOrderErrors,
  declineChange,
  DetailState,
  initialModel,
  openOrders,
  openShop,
  OrdersState,
  type Page,
  ProductsState,
  selectedStatus,
  shownCart
} from "./model.ts"
import { cartPage, ordersPage, shopPage } from "./views.ts"

const AppDef = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage,
  // Requests in the air don't survive a reload, so neither does the Model.
  restore: false
})

const TABS: ReadonlyArray<Page> = ["shop", "cart", "orders"]

// Two clicks can arrive before the next render, so each handler checks for
// itself what the disabled buttons show.

/** Sets a cart line's quantity, from the quantity as shown. */
const changeLine = (model: AppModel, sku: string, qty: (shown: number) => number): AppModel => {
  const line = shownCart(model)?.lines.find((line) => line.sku === sku)
  return line === undefined || !canChangeCart(model)
    ? model
    : addChange(model, CartChange.SetQuantity({ ...line, qty: qty(line.qty) }))
}

/** The requests for the changes `next` has and `previous` didn't. */
const newChanges = (previous: AppModel, next: AppModel) =>
  next.pending.filter(({ id }) => id > previous.clock).map((pending) => ChangeCart.make(pending))

export const App = AppDef.make({
  init: ($) =>
    $.set(initialModel).run(
      LoadCart.make(),
      LoadProducts.make({ request: initialModel.shop.request, aisle: initialModel.shop.aisle })
    ),
  update: {
    ClickedTab: ($, { page }) => {
      if (page === $.model.page) return $.model
      const request = $.model.clock + 1
      switch (page) {
        case "shop": {
          const shop = openShop(request)
          return $.evolve({ page, clock: request, shop }).run(LoadProducts.make({ request, aisle: shop.aisle }))
        }
        case "cart":
          return $.evolve({ page })
        case "orders":
          return $.evolve({ page, clock: request, orders: openOrders(request) }).run(LoadOrders.make({ request }))
      }
    },

    // The cart
    SucceededLoadCart: ($, { cart }) => $.evolve({ cart: CartState.Ready({ confirmed: cart }) }),
    FailedLoadCart: ($, { message }) => $.evolve({ cart: CartState.Failed({ message }) }),
    ClickedRetryCart: ($) =>
      $.model.cart._tag === "Failed"
        ? $.evolve({ cart: CartState.Loading() }).run(LoadCart.make())
        : $.model,
    // With a change in the air, whether this cart already holds it is unknown.
    // The change's own answer has the amounts; a decline asks again.
    CompletedRefreshCart: ($, { request, cart }) => {
      if (request !== $.model.refresh) return $.model
      return $.model.pending.length > 0
        ? $.evolve({ refresh: null })
        : $.evolve({ refresh: null, amountsUnknown: false, cart: CartState.Ready({ confirmed: cart }) })
    },

    ClickedAdd: ($, { product: { sku, name, price, stock } }) => {
      const cart = shownCart($.model)
      if (cart === null || !canChangeCart($.model)) return $.model
      const qty = quantityOf(cart.lines, sku) + 1
      if (qty > stock) return $.model
      const next = addChange($.model, CartChange.SetQuantity({ sku, name, price, qty }))
      return $.set(next).run(...newChanges($.model, next))
    },
    ClickedPlus: ($, { sku }) => {
      const next = changeLine($.model, sku, (qty) => qty + 1)
      return $.set(next).run(...newChanges($.model, next))
    },
    ClickedMinus: ($, { sku }) => {
      const next = changeLine($.model, sku, (qty) => qty - 1)
      return $.set(next).run(...newChanges($.model, next))
    },
    ClickedRemove: ($, { sku }) => {
      const next = changeLine($.model, sku, () => 0)
      return $.set(next).run(...newChanges($.model, next))
    },
    UpdatedPromoInput: ($, { value }) => $.evolve({ promoInput: value }),
    SubmittedPromo: ($) => {
      const code = $.model.promoInput.trim()
      if (code === "" || !canChangeCart($.model)) return $.model
      const next = addChange($.model, CartChange.ApplyPromo({ code }))
      return $.set(next).run(...newChanges($.model, next))
    },
    ClickedRemovePromo: ($) => {
      if (shownCart($.model)?.promo._tag !== "Applied" || !canChangeCart($.model)) return $.model
      const next = addChange($.model, CartChange.RemovePromo())
      return $.set(next).run(...newChanges($.model, next))
    },
    ClickedReorder: ($) => {
      const { selected } = $.model.orders
      if (selected === null || selected.detail._tag !== "Ready" || !canChangeCart($.model)) return $.model
      const next = addChange(
        $.model,
        CartChange.Reorder({ orderId: selected.id, lines: selected.detail.lines })
      )
      return $.set(next).run(...newChanges($.model, next))
    },
    SucceededChangeCart: ($, { id, cart }) => acceptChange($.model, id, cart),
    FailedChangeCart: ($, { id, message }) => {
      const next = declineChange($.model, id, message)
      if (!next.amountsUnknown || next.refresh !== null || next.pending.length > 0) return next
      const request = next.clock + 1
      return $.set({ ...next, clock: request, refresh: request }).run(RefreshCart.make({ request }))
    },

    // Placing the order
    ClickedPlaceOrder: ($) =>
      canPlaceOrder($.model)
        ? $.evolve({ checkout: Checkout.Placing() }).run(PlaceOrder.make())
        : $.model,
    SucceededPlaceOrder: ($, { id, total }) => {
      const next = acceptOrder($.model, id, total)
      const request = next.clock
      const refresh = RefreshCart.make({ request })
      // An open orders page doesn't list the new order yet.
      return next.page === "orders"
        ? $.set({ ...next, orders: { ...next.orders, request } }).run(refresh, LoadOrders.make({ request }))
        : $.set(next).run(refresh)
    },
    FailedPlaceOrder: ($, { message }) => $.evolve({ checkout: Checkout.Declined({ message }) }),

    // The shop page
    ClickedAisle: ($, { aisle }) => {
      if (aisle === $.model.shop.aisle) return $.model
      const request = $.model.clock + 1
      return $.evolve({ clock: request, shop: openShop(request, aisle) }).run(LoadProducts.make({ request, aisle }))
    },
    ClickedRetryProducts: ($) => {
      const { aisle, products } = $.model.shop
      if (products._tag !== "Failed") return $.model
      const request = $.model.clock + 1
      return $.evolve({ clock: request, shop: openShop(request, aisle) }).run(LoadProducts.make({ request, aisle }))
    },
    SucceededLoadProducts: ($, { request, products }) =>
      request === $.model.shop.request
        ? $.evolve({ shop: (shop) => ({ ...shop, products: ProductsState.Ready({ products }) }) })
        : $.model,
    FailedLoadProducts: ($, { request, message }) =>
      request === $.model.shop.request
        ? $.evolve({ shop: (shop) => ({ ...shop, products: ProductsState.Failed({ message }) }) })
        : $.model,

    // The orders page
    SucceededLoadOrders: ($, { request, orders: list }) =>
      request === $.model.orders.request
        ? $.evolve({ orders: (orders) => ({ ...orders, list: OrdersState.Ready({ orders: list }) }) })
        : $.model,
    // A list already on screen stays when asking again for it fails.
    FailedLoadOrders: ($, { request, message }) =>
      request === $.model.orders.request && $.model.orders.list._tag !== "Ready"
        ? $.evolve({ orders: (orders) => ({ ...orders, list: OrdersState.Failed({ message }) }) })
        : $.model,
    ClickedOrder: ($, { id }) => {
      const { selected } = $.model.orders
      const same = selected?.id === id
      // Clicking the selected order again only asks again for lines that failed.
      if (same && selected.detail._tag !== "Failed") return $.model
      const request = $.model.clock + 1
      return $.evolve({
        clock: request,
        orders: (orders) => ({
          ...orders,
          selected: { id, request, detail: DetailState.Loading() },
          cancelError: same ? orders.cancelError : null,
          reorderError: same ? orders.reorderError : null
        })
      }).run(LoadOrder.make({ request, id }))
    },
    SucceededLoadOrder: ($, { request, lines }) => {
      const { selected } = $.model.orders
      return selected?.request === request
        ? $.evolve({
          orders: (orders) => ({ ...orders, selected: { ...selected, detail: DetailState.Ready({ lines }) } })
        })
        : $.model
    },
    FailedLoadOrder: ($, { request, message }) => {
      const { selected } = $.model.orders
      return selected?.request === request
        ? $.evolve({
          orders: (orders) => ({ ...orders, selected: { ...selected, detail: DetailState.Failed({ message }) } })
        })
        : $.model
    },
    ClickedCancel: ($) => {
      const { selected } = $.model.orders
      if (selected === null || selectedStatus($.model) !== "placed") return $.model
      const madeAt = $.model.clock + 1
      return $.evolve({ clock: madeAt, cancelling: (ids) => [...ids, selected.id] })
        .run(CancelOrder.make({ id: selected.id, madeAt }))
    },
    SucceededCancelOrder: ($, { id, madeAt }) =>
      $.evolve({
        cancelling: (ids) => ids.filter((other) => other !== id),
        cancelled: (ids) => [...ids, id],
        orders: (orders) => clearOrderErrors(orders, madeAt)
      }),
    FailedCancelOrder: ($, { id, madeAt, message }) => {
      const at = $.model.clock + 1
      return $.evolve({
        clock: at,
        cancelling: (ids) => ids.filter((other) => other !== id),
        // Never beside another order.
        orders: (orders) =>
          orders.selected?.id === id
            ? { ...clearOrderErrors(orders, madeAt), cancelError: { at, message } }
            : orders
      })
    }
  },
  view: (h, model) => {
    const cart = shownCart(model)
    return h.div(
      h.header(
        h.nav.attr("aria-label", "Pages").children(
          TABS.map((page) =>
            h.button.key(page)
              .attrs({
                type: "button",
                "data-testid": `tab-${page}`,
                "aria-current": page === model.page ? "page" : undefined
              })
              .on("click", AppMessage.ClickedTab({ page }))
              .children(page)
          )
        ),
        h.span.attrs({ "data-testid": "cart-count", role: "status" }).children(
          cart === null ? "cart" : `cart (${unitsOf(cart.lines)})`
        )
      ),
      model.changeError !== null &&
        h.p.attrs({ "data-testid": "change-error", role: "alert" })
          .children(`change error: ${model.changeError.message}`),
      h.main(
        model.page === "shop" && shopPage(h, model),
        model.page === "cart" && cartPage(h, model),
        model.page === "orders" && ordersPage(h, model)
      )
    )
  }
}).pipe(Component.provide(CommandsLayer))
