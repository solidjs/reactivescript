import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Cart, CartRequest } from "../Cart.ts"
import { Aisle, aisles, Product, usd } from "../domain.ts"
import { GetProducts } from "../server.ts"

const ShopPageMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: { product: Product }
})

export const ShopPage = Html.component({
  name: "ShopPage",
  props: Schema.Struct({ visit: Schema.Number }),
  // `asked` counts the times this visit asked for products.
  model: Schema.Struct({ aisle: Aisle, asked: Schema.Number }),
  message: ShopPageMessage,
  reads: { cart: Cart },
  queries: {
    products: {
      query: GetProducts,
      args: ({ model, props }) => ({ aisle: model.aisle, ask: `${props.visit}.${model.asked}` }),
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ aisle: "fruit", asked: 0 }),
  update: {
    ClickedAisle: ($, { aisle }) =>
      aisle === $.model.aisle ? $.model : $.evolve({ aisle, asked: (n) => n + 1 }),
    ClickedRetry: ($) => $.evolve({ asked: (n) => n + 1 }),
    ClickedAdd: ($, { product }) => $.send(Cart, CartRequest.ClickedAdd({ product }))
  },
  view: (h, model) => {
    const { cart, editable } = h.reads.cart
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
        AsyncResult.builder(h.queries.products)
          .onInitial(() => h.p("loading"))
          .onError((error) => [
            h.p.attr("role", "alert").children(`error: ${error.message}`),
            h.button.attrs({ type: "button", "data-testid": "retry" })
              .on("click", ShopPageMessage.ClickedRetry())
              .children("retry")
          ])
          .onSuccess((products) =>
            h.ul(products.map((product) => {
              const qty = cart?.lines.find((line) => line.sku === product.sku)?.qty ?? 0
              return h.li.key(product.sku).children(
                h.span.attr("data-testid", "product").children(
                  `${product.name} · ${usd(product.price)} · ${product.stock} left${
                    qty > 0 ? ` · in cart: ${qty}` : ""
                  }`
                ),
                h.button.attrs({ type: "button", "data-testid": "add", "aria-label": `add ${product.name}` })
                  .disabled(!editable || qty >= product.stock)
                  .on("click", ShopPageMessage.ClickedAdd({ product }))
                  .children("add")
              )
            }))
          )
          .orNull()
      )
    )
  }
}).pipe(Component.provide(GetProducts.layer))
