import { Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartPage } from "./CartPage.ts"
import { OrdersPage } from "./OrdersPage.ts"
import { ShopPage } from "./ShopPage.ts"
import { Store, StoreLayer } from "./store.ts"

const Tab = Schema.Literals(["shop", "cart", "orders"])

const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { tab: Tab } })

const CartCount = Html.component({
  name: "CartCount",
  model: Schema.Null,
  message: Schema.Never,
  reads: { store: Store }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { cart } = h.reads.store
    return h.span.attr("data-testid", "cart-count").children(
      cart === null ? "cart" : `cart (${cart.lines.reduce((sum, line) => sum + line.qty, 0)})`
    )
  }
})

const ChangeError = Html.component({
  name: "ChangeError",
  model: Schema.Null,
  message: Schema.Never,
  reads: { store: Store }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { changeError } = h.reads.store
    return h.div.attr("role", "alert").children(
      changeError !== null && h.p.attr("data-testid", "change-error").children(`change error: ${changeError}`)
    )
  }
})

export const App = Html.component({
  name: "App",
  // `visit` counts the pages opened, so that each opening is a new page.
  model: Schema.Struct({ tab: Tab, visit: Schema.Number }),
  message: AppMessage
}).make({
  init: () => ({ tab: "shop" as const, visit: 0 }),
  update: {
    ClickedTab: ($, { tab }) =>
      tab === $.model.tab ? $.model : $.evolve({ tab, visit: (visit) => visit + 1 })
  },
  view: (h, { tab, visit }) =>
    h.div(
      h.header(
        h.nav.attr("aria-label", "Pages").children(
          Tab.literals.map((name) =>
            h.button.key(name)
              .attrs({
                type: "button",
                "data-testid": `tab-${name}`,
                "aria-current": name === tab ? "page" : undefined
              })
              .on("click", AppMessage.ClickedTab({ tab: name }))
              .children(name)
          )
        ),
        CartCount(h, {})
      ),
      ChangeError(h, {}),
      h.main(
        tab === "shop"
          ? ShopPage(h, { key: `${visit}`, props: { visit } })
          : tab === "cart"
          ? CartPage(h, {})
          : OrdersPage(h, { key: `${visit}`, props: { visit } })
      )
    )
}).pipe(Component.provide([Store, StoreLayer]))
