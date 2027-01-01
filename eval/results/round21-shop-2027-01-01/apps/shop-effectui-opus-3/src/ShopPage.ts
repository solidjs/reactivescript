import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Aisle, aisles, Line, Product, quantityOf, usd } from "./domain.ts"
import { failureMessage, ListProducts } from "./queries.ts"

const ShopPageMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: { product: Product }
})

export const ShopPageEvents = UiSchema.TaggedEnum({
  RequestedAdd: { product: Product }
})

export const ShopPage = Html.component({
  name: "ShopPage",
  props: Schema.Struct({
    visit: Schema.Number,
    /** The cart's lines as shown. */
    lines: Schema.Array(Line),
    /** Whether nothing may change the cart. */
    locked: Schema.Boolean
  }),
  model: Schema.Struct({ aisle: Aisle, attempt: Schema.Number }),
  message: ShopPageMessage,
  events: ShopPageEvents,
  queries: {
    products: {
      query: ListProducts,
      args: ({ model, props }) => ({ visit: props.visit, attempt: model.attempt, aisle: model.aisle }),
      // Another aisle's products never stand under this aisle's name.
      dropPrevious: true
    }
  }
}).make({
  init: () => ({ aisle: "fruit" as const, attempt: 0 }),
  update: {
    // A failed load isn't kept: coming back to its aisle is a fresh attempt.
    // Without it, the old error would stand until the new answer.
    ClickedAisle: ($, { aisle }) =>
      aisle === $.model.aisle ? $.model : $.evolve({
        aisle,
        attempt: (n) => AsyncResult.isFailure($.queries.products) ? n + 1 : n
      }),
    ClickedRetry: ($) => $.evolve({ attempt: (n) => n + 1 }),
    ClickedAdd: ($, { product }) => $.emit(ShopPageEvents.RequestedAdd({ product }))
  },
  view: (h, model) => {
    const row = (product: Product) => {
      const qty = quantityOf(h.props.lines, product.sku)
      return h.li.key(product.sku).children(
        h.span.attr("data-testid", "product").children(
          `${product.name} · ${usd(product.price)} · ${product.stock} left${qty > 0 ? ` · in cart: ${qty}` : ""}`
        ),
        h.button
          .attrs({ type: "button", "data-testid": "add", "aria-label": `add ${product.name}` })
          .disabled(h.props.locked || qty >= product.stock)
          .on("click", ShopPageMessage.ClickedAdd({ product }))
          .children("add")
      )
    }
    return h.section(
      h.div.attrs({ role: "group", "aria-label": "Aisles" }).children(
        aisles.map((aisle) =>
          h.button.key(aisle)
            .attrs({ type: "button", "data-testid": `aisle-${aisle}`, "aria-pressed": `${aisle === model.aisle}` })
            .on("click", ShopPageMessage.ClickedAisle({ aisle }))
            .children(aisle)
        )
      ),
      h.div.attr("data-testid", "products").children(
        AsyncResult.match(h.queries.products, {
          onInitial: () => h.p("loading"),
          onFailure: ({ cause, waiting }) =>
            waiting ? h.p("loading") : h.div(
              h.p.attr("role", "alert").children(`error: ${failureMessage(cause)}`),
              h.button
                .attrs({ type: "button", "data-testid": "retry" })
                .on("click", ShopPageMessage.ClickedRetry())
                .children("retry")
            ),
          onSuccess: ({ value, waiting }) => h.div(waiting && h.p("loading"), h.ul(value.map(row)))
        })
      )
    )
  }
}).pipe(Component.provide(ListProducts.layer))
