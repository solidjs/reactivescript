import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Aisle, Product, quantityOf, usd } from "./domain.ts"
import { GetProducts, matchResult } from "./queries.ts"
import { ShopStore } from "./ShopStore.ts"

const aisles: ReadonlyArray<Aisle> = ["fruit", "bakery", "dairy"]

const ShopPageMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: { product: Product }
})

const ReloadProducts = Command.make(
  "ReloadProducts",
  { args: { aisle: Aisle, choice: Schema.Number } },
  (args) => GetProducts.invalidate(args)
)

export const ShopPage = Html.component({
  name: "ShopPage",
  model: Schema.Struct({ aisle: Aisle, choice: Schema.Number }),
  message: ShopPageMessage,
  restore: false,
  reads: { shop: ShopStore },
  queries: {
    products: { query: GetProducts, args: ({ model }) => model, dropPrevious: true }
  }
}).make({
  init: () => ({ aisle: "fruit" as const, choice: 0 }),
  update: {
    ClickedAisle: ($, { aisle }) =>
      aisle === $.model.aisle ? $.model : $.evolve({ aisle, choice: (choice) => choice + 1 }),
    ClickedRetry: ($) => $.run(ReloadProducts.make($.model).pipe(Command.asNoop)),
    ClickedAdd: ($, message) => $.send(ShopStore, message)
  },
  view: (h, model) => {
    const { cart, canChange } = h.reads.shop
    return h.section.attr("aria-label", "Shop").children(
      h.div.attrs({ role: "group", "aria-label": "Aisles" }).children(
        aisles.map((aisle) =>
          h.button.key(aisle)
            .attrs({ type: "button", "data-testid": `aisle-${aisle}`, "aria-pressed": `${aisle === model.aisle}` })
            .on("click", ShopPageMessage.ClickedAisle({ aisle }))
            .children(aisle)
        )
      ),
      h.div.attr("data-testid", "products").children(
        matchResult(h.queries.products, {
          loading: () => h.p("loading"),
          failed: (message) =>
            h.div(
              h.p.attr("role", "alert").children(`error: ${message}`),
              h.button.attrs({ type: "button", "data-testid": "retry" })
                .on("click", ShopPageMessage.ClickedRetry())
                .children("retry")
            ),
          ready: (products) =>
            h.ul(products.map((product) => {
              const qty = cart === null ? 0 : quantityOf(cart, product.sku)
              return h.li.key(product.sku).children(
                h.span.attr("data-testid", "product").children(
                  `${product.name} · ${usd(product.price)} · ${product.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`
                ),
                h.button.attrs({ type: "button", "data-testid": "add", "aria-label": `add ${product.name}` })
                  .disabled(!canChange || qty >= product.stock)
                  .on("click", ShopPageMessage.ClickedAdd({ product }))
                  .children("add")
              )
            }))
        })
      )
    )
  }
})
