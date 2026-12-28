import { Layer, Schema } from "effect"
import { Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartProvider } from "./cart.ts"
import { CartCount, ChangeError } from "./CartBits.ts"
import { CartPage } from "./CartPage.ts"
import { OrdersPage } from "./OrdersPage.ts"
import { ApplyPromo, GetCart, PlaceOrder, RemovePromo, Reorder, SetQuantity } from "./server.ts"
import { ShopPage } from "./ShopPage.ts"

const Page = Schema.Literals(["shop", "cart", "orders"])
const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Page } })

const Shell = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage
}).make({
  init: () => ({ page: "shop" as const }),
  update: { ClickedTab: ($, { page }) => $.evolve({ page }) },
  view: (h, model) =>
    h.div(
      h.nav(
        h.button.attr("data-testid", "tab-shop").on("click", AppMessage.ClickedTab({ page: "shop" })).children("Shop"),
        " ",
        h.button.attr("data-testid", "tab-cart").on("click", AppMessage.ClickedTab({ page: "cart" })).children("Cart"),
        " ",
        h.button.attr("data-testid", "tab-orders").on("click", AppMessage.ClickedTab({ page: "orders" })).children("Orders"),
        " ",
        CartCount(h, {})
      ),
      // a page's key changes with the page, so opening it again starts it fresh
      model.page === "shop" ? ShopPage(h, { key: "shop" }) : model.page === "cart" ? CartPage(h, { key: "cart" }) : OrdersPage(h, { key: "orders" }),
      ChangeError(h, {})
    )
})

// One query cache for the app: the cart's entry lives as long as the app (the badge always watches it). The cart's
// provider is hosted here, so the changes it issues outlive the page that asked for them.
export const App = Shell.pipe(Component.provide([
  CartProvider,
  Layer.mergeAll(GetCart.layer, SetQuantity.layer, ApplyPromo.layer, RemovePromo.layer, Reorder.layer, PlaceOrder.layer, Query.layer())
]))
