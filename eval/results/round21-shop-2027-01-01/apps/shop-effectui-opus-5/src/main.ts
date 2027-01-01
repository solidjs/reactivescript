import { Layer, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartPage } from "./CartPage.ts"
import { unitsIn } from "./domain.ts"
import { OrdersPage } from "./OrdersPage.ts"
import { GetOrder, GetProducts, ListOrders } from "./queries.ts"
import { ShopPage } from "./ShopPage.ts"
import { ShopStore, ShopStoreLayer } from "./ShopStore.ts"

const Page = Schema.Literals(["shop", "cart", "orders"])
const pages: ReadonlyArray<typeof Page.Type> = ["shop", "cart", "orders"]

const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Page } })

const AppNoDeps = Html.component({
  name: "App",
  model: Schema.Struct({ page: Page }),
  message: AppMessage,
  reads: { shop: ShopStore }
}).make({
  init: () => ({ page: "shop" as const }),
  update: { ClickedTab: ($, { page }) => $.evolve({ page }) },
  view: (h, model) => {
    const { cart, changeError } = h.reads.shop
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
        h.span.attrs({ "data-testid": "cart-count", role: "status" }).children(
          cart === null ? "cart" : `cart (${unitsIn(cart.lines)})`
        )
      ),
      changeError !== null &&
        h.p.attrs({ "data-testid": "change-error", role: "alert" }).children(`change error: ${changeError}`),
      h.main(
        model.page === "shop" ? ShopPage(h, {}) : model.page === "cart" ? CartPage(h, {}) : OrdersPage(h, {})
      )
    )
  }
})

export const App = AppNoDeps.pipe(
  Component.provide([ShopStore]),
  Component.provide(Layer.mergeAll(ShopStoreLayer, GetProducts.layer, ListOrders.layer, GetOrder.layer))
)
