import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Cancellations, CancelOrder } from "./Cancellations.ts"
import { Cart, LoadCart, PlaceOrder, SendChange } from "./Cart.ts"
import { CartPage } from "./pages/CartPage.ts"
import { OrdersPage } from "./pages/OrdersPage.ts"
import { ShopPage } from "./pages/ShopPage.ts"

const Page = Schema.Literals(["shop", "cart", "orders"])
const pages: ReadonlyArray<typeof Page.Type> = ["shop", "cart", "orders"]

const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Page } })

const Shell = Html.component({
  name: "App",
  // `visit` counts the pages opened, so each opening is a fresh page.
  model: Schema.Struct({ page: Page, visit: Schema.Number }),
  message: AppMessage,
  reads: { cart: Cart }
}).make({
  init: () => ({ page: "shop", visit: 0 }),
  update: { ClickedTab: ($, { page }) => page === $.model.page ? $.model : $.evolve({ page, visit: (n) => n + 1 }) },
  view: (h, model) => {
    const { cart, changeError } = h.reads.cart
    const visited = { key: `${model.visit}`, props: { visit: model.visit } }
    return h.div(
      h.header(
        h.nav.attr("aria-label", "Pages").children(
          pages.map((page) =>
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
        h.span.attr("data-testid", "cart-count").children(cart === null ? "cart" : `cart (${cart.count})`)
      ),
      changeError !== null &&
        h.p.key("change-error").attrs({ "data-testid": "change-error", role: "alert" })
          .children(`change error: ${changeError}`),
      h.main.key("page").children(
        // Only the open page is mounted, so leaving one discards its state.
        model.page === "shop" ? ShopPage(h, visited) : model.page === "cart" ? CartPage(h, {}) : OrdersPage(h, visited)
      )
    )
  }
})

export const App = Component.provide(Shell, [
  Cart,
  Cancellations,
  Layer.mergeAll(LoadCart.layer, SendChange.layer, PlaceOrder.layer, CancelOrder.layer)
])
