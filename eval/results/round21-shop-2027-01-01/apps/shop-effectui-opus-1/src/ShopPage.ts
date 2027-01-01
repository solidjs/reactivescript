import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { quantityOf } from "./cart.ts"
import { Aisle, ApiError, call, Product, ProductsTag, usd } from "./domain.ts"
import { Store, StoreRequest } from "./store.ts"

// `visit` and `ask` make each opening, choice and retry an entry of its own, so each one loads.
class ListProducts extends Query.Service<ListProducts>()("shop/ListProducts", {
  args: { aisle: Aisle, visit: Schema.Number, ask: Schema.Number },
  success: Schema.Array(Product),
  error: ApiError,
  staleTime: "Infinity",
  idleTimeToLive: 0,
  tags: [ProductsTag]
}) {
  static readonly layer = this.toLayer(({ aisle }) => call(() => api.fetchProducts(aisle)))
}

const ShopPageMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: { product: Product }
})

export const ShopPage = Html.component({
  name: "ShopPage",
  props: Schema.Struct({ visit: Schema.Number }),
  model: Schema.Struct({ aisle: Aisle, ask: Schema.Number }),
  message: ShopPageMessage,
  reads: { store: Store },
  queries: {
    products: {
      query: ListProducts,
      args: ({ props, model }) => ({ aisle: model.aisle, visit: props.visit, ask: model.ask }),
      // Another aisle's products would mislead under the new one's name.
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ aisle: "fruit" as const, ask: 0 }),
  update: {
    ClickedAisle: ($, { aisle }) =>
      aisle === $.model.aisle ? $.model : $.evolve({ aisle, ask: (ask) => ask + 1 }),
    ClickedRetry: ($) => $.evolve({ ask: (ask) => ask + 1 }),
    ClickedAdd: ($, { product }) => $.send(Store, StoreRequest.ClickedAdd({ product }))
  },
  view: (h, model) => {
    const { cart, canChange } = h.reads.store
    const rows = (products: ReadonlyArray<Product>) =>
      h.ul(products.map((product) => {
        const held = quantityOf(cart?.lines ?? [], product.sku)
        return h.li.key(product.sku).children(
          h.span.attr("data-testid", "product").children(
            `${product.name} · ${usd(product.price)} · ${product.stock} left${held > 0 ? ` · in cart: ${held}` : ""}`
          ),
          " ",
          h.button
            .attrs({ type: "button", "data-testid": "add", "aria-label": `add ${product.name}` })
            .disabled(!canChange || held >= product.stock)
            .on("click", ShopPageMessage.ClickedAdd({ product }))
            .children("add")
        )
      }))
    return h.section.attr("aria-label", "Shop").children(
      h.div.attrs({ role: "group", "aria-label": "Aisles" }).children(
        Aisle.literals.map((aisle) =>
          h.button.key(aisle)
            .attrs({ type: "button", "data-testid": `aisle-${aisle}`, "aria-pressed": `${aisle === model.aisle}` })
            .on("click", ShopPageMessage.ClickedAisle({ aisle }))
            .children(aisle)
        )
      ),
      h.div.attr("data-testid", "products").children(
        AsyncResult.matchWithError(h.queries.products, {
          onInitial: () => h.p("loading"),
          onSuccess: ({ value }) => rows(value),
          onError: ({ reason }, { previousSuccess }) =>
            // A reload behind the list failed: the list still stands.
            previousSuccess._tag === "Some" ? rows(previousSuccess.value.value) : failed(reason),
          onDefect: (defect) => failed(String(defect))
        })
      )
    )

    function failed(reason: string) {
      return h.div(
        h.p.attr("role", "alert").children(`error: ${reason}`),
        h.button.attrs({ type: "button", "data-testid": "retry" })
          .on("click", ShopPageMessage.ClickedRetry())
          .children("retry")
      )
    }
  }
}).pipe(Component.provide(ListProducts.layer))
