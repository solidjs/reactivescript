// The app's root. The harness mounts `App` with `BrowserHost.mount`.
import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartProvider } from "./cart"
import { CartPage } from "./cartPage"
import { OrdersPage } from "./orders"
import { ShopPage } from "./shop"

const Page = Schema.Literals(["shop", "cart", "orders"])

const AppMessage = UiSchema.TaggedEnum({
  ClickedTab: { page: Page }
})

const AppModel = Schema.Struct({ page: Page })

// The cart badge, on every page.
const CartBadge = Html.component({
  name: "CartBadge",
  model: Schema.Null,
  message: Schema.Never,
  reads: { cart: CartProvider }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.span.attr("data-testid", "cart-count").children(
      h.reads.cart.loaded ? `cart (${h.reads.cart.count})` : "cart"
    )
})

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: () => ({ page: "shop" as const }),
  update: {
    ClickedTab: ($, { page }) => $.evolve({ page })
  },
  view: (h, model) =>
    h.div(
      h.nav(
        h.button.attr("data-testid", "tab-shop").on("click", AppMessage.ClickedTab({ page: "shop" })).children("Shop"),
        h.button.attr("data-testid", "tab-cart").on("click", AppMessage.ClickedTab({ page: "cart" })).children("Cart"),
        h.button.attr("data-testid", "tab-orders").on("click", AppMessage.ClickedTab({ page: "orders" })).children("Orders")
      ),
      CartBadge(h, {}),
      model.page === "shop" && ShopPage(h, {}),
      model.page === "cart" && CartPage(h, {}),
      model.page === "orders" && OrdersPage(h, {})
    )
}).pipe(Component.provide([CartProvider]))
