import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { request } from "./backend.ts"
import { Aisle, Line, Product, quantityOf, usd } from "./domain.ts"

const Products = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { products: Schema.Array(Product) }
})

const ShopPageMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: { product: Product },
  SucceededLoadProducts: { ask: Schema.Number, products: Schema.Array(Product) },
  FailedLoadProducts: { ask: Schema.Number, message: Schema.String }
})

export const ShopPageEvents = UiSchema.TaggedEnum({ RequestedAdd: { product: Product } })

class LoadProducts extends Command.Service<LoadProducts>()("shop/LoadProducts", {
  args: { aisle: Aisle, ask: Schema.Number },
  success: ShopPageMessage
}) {
  static readonly layer = this.toLayer(({ aisle, ask }) =>
    request(() => Api.fetchProducts(aisle), {
      onSuccess: (products) => ShopPageMessage.SucceededLoadProducts({ ask, products }),
      onFailure: (message) => ShopPageMessage.FailedLoadProducts({ ask, message })
    })
  )
}

const aisles = [["fruit", "Fruit"], ["bakery", "Bakery"], ["dairy", "Dairy"]] as const

const ShopPageDef = Html.component({
  name: "ShopPage",
  props: Schema.Struct({
    lines: Schema.Array(Line),
    /** Nothing may change the cart now. */
    locked: Schema.Boolean
  }),
  model: Schema.Struct({
    aisle: Aisle,
    products: Products,
    /** The latest request. An answer to an earlier one is ignored. */
    ask: Schema.Number
  }),
  message: ShopPageMessage,
  events: ShopPageEvents,
  restore: false
})

export const ShopPage = ShopPageDef.make({
  init: ($) =>
    $.set({ aisle: "fruit", products: Products.Loading(), ask: 0 }).run(LoadProducts.make({ aisle: "fruit", ask: 0 })),
  update: {
    ClickedAisle: ($, { aisle }) => {
      if (aisle === $.model.aisle) return $.model
      const ask = $.model.ask + 1
      return $.evolve({ aisle, ask, products: Products.Loading() }).run(LoadProducts.make({ aisle, ask }))
    },
    ClickedRetry: ($) => {
      if ($.model.products._tag !== "Failed") return $.model
      const ask = $.model.ask + 1
      return $.evolve({ ask, products: Products.Loading() }).run(LoadProducts.make({ aisle: $.model.aisle, ask }))
    },
    ClickedAdd: ($, { product }) => $.emit(ShopPageEvents.RequestedAdd({ product })),
    SucceededLoadProducts: ($, { ask, products }) =>
      ask === $.model.ask ? $.evolve({ products: Products.Loaded({ products }) }) : $.model,
    FailedLoadProducts: ($, { ask, message }) =>
      ask === $.model.ask ? $.evolve({ products: Products.Failed({ message }) }) : $.model
  },
  view: (h, model) =>
    h.section.attr("aria-label", "Shop").children(
      h.div.attrs({ role: "group", "aria-label": "Aisles" }).children(
        aisles.map(([aisle, label]) =>
          h.button.key(aisle)
            .attrs({ type: "button", "data-testid": `aisle-${aisle}`, "aria-pressed": `${model.aisle === aisle}` })
            .on("click", ShopPageMessage.ClickedAisle({ aisle }))
            .children(label)
        )
      ),
      h.div.attrs({ "data-testid": "products", "aria-busy": `${model.products._tag === "Loading"}` }).children(
        Products.match(model.products, {
          Loading: () => h.p("loading"),
          Failed: ({ message }) =>
            h.div(
              h.p.attr("role", "alert").children(`error: ${message}`),
              h.button.attrs({ type: "button", "data-testid": "retry" })
                .on("click", ShopPageMessage.ClickedRetry()).children("Retry")
            ),
          Loaded: ({ products }) =>
            h.ul(products.map((product) => {
              const qty = quantityOf(h.props.lines, product.sku)
              return h.li.key(product.sku).children(
                h.span.attr("data-testid", "product").children(
                  `${product.name} · ${usd(product.price)} · ${product.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`
                ),
                h.button.attrs({ type: "button", "data-testid": "add", "aria-label": `Add ${product.name}` })
                  .disabled(h.props.locked || qty >= product.stock)
                  .on("click", ShopPageMessage.ClickedAdd({ product }))
                  .children("Add")
              )
            }))
        })
      )
    )
}).pipe(Component.provide(LoadProducts.layer))
