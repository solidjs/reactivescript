// The shop page: the aisles' products, and adding one to the cart. It is
// discarded when the page is left, so its Commands are its own.
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { Aisle, CartMessage, CartProvider, Product } from "./cart"
import { reasonOf, usd } from "./money"

const AISLES: ReadonlyArray<readonly [Aisle, string]> = [
  ["fruit", "Fruit"],
  ["bakery", "Bakery"],
  ["dairy", "Dairy"]
]

const ShopMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  SucceededFetchProducts: { aisle: Aisle, products: Schema.Array(Product) },
  FailedFetchProducts: { aisle: Aisle, reason: Schema.String },
  ClickedAdd: { sku: Schema.String, name: Schema.String, price: Schema.Number, stock: Schema.Number }
})

const ShopModel = Schema.Struct({
  aisle: Aisle,
  loading: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  products: Schema.Array(Product)
})

// A new aisle interrupts the list still loading for the last one.
const FetchProducts = Command.make(
  "shop/FetchProducts",
  { args: { aisle: Aisle }, mode: "switch" },
  ({ aisle }) =>
    Effect.tryPromise({ try: () => Api.fetchProducts(aisle), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (products) => ShopMessage.SucceededFetchProducts({ aisle, products }),
        onFailure: (reason) => ShopMessage.FailedFetchProducts({ aisle, reason })
      })
    )
)

export const ShopPage = Html.component({
  name: "ShopPage",
  model: ShopModel,
  message: ShopMessage,
  reads: { cart: CartProvider }
}).make({
  init: ($) => $.set({ aisle: "fruit", loading: true, error: null, products: [] }).run(FetchProducts.make({ aisle: "fruit" })),
  update: {
    ClickedAisle: ($, { aisle }) =>
      $.set({ aisle, loading: true, error: null, products: [] }).run(FetchProducts.make({ aisle })),
    ClickedRetry: ($) =>
      $.set({ ...$.model, loading: true, error: null }).run(FetchProducts.make({ aisle: $.model.aisle })),
    SucceededFetchProducts: ($, { aisle, products }) =>
      aisle === $.model.aisle ? { ...$.model, loading: false, products } : $.model,
    FailedFetchProducts: ($, { aisle, reason }) =>
      aisle === $.model.aisle ? { ...$.model, loading: false, error: reason } : $.model,
    ClickedAdd: ($, { sku, name, price, stock }) =>
      $.send(CartProvider, CartMessage.ClickedAdd({ sku, name, price, stock }))
  },
  view: (h, model) => {
    const cart = h.reads.cart
    return h.section(
      h.nav(
        AISLES.map(([aisle, label]) =>
          h.button
            .attr("data-testid", `aisle-${aisle}`)
            .attr("aria-pressed", `${model.aisle === aisle}`)
            .on("click", ShopMessage.ClickedAisle({ aisle }))
            .children(label)
        )
      ),
      h.div.attr("data-testid", "products").children(
        model.loading
          ? h.p("loading")
          : model.error !== null
          ? h.div(
            h.p(`error: ${model.error}`),
            h.button.attr("data-testid", "retry").on("click", ShopMessage.ClickedRetry()).children("retry")
          )
          : h.ul(
            model.products.map((product) => {
              const qty = cart.shownQty(product.sku)
              return h.li.key(product.sku).children(
                h.span.attr("data-testid", "product").children(
                  `${product.name} · ${usd(product.price)} · ${product.stock} left` +
                    (qty > 0 ? ` · in cart: ${qty}` : "")
                ),
                h.button
                  .attr("data-testid", "add")
                  .disabled(cart.blocked || qty >= product.stock)
                  .on(
                    "click",
                    ShopMessage.ClickedAdd({
                      sku: product.sku,
                      name: product.name,
                      price: product.price,
                      stock: product.stock
                    })
                  )
                  .children("add")
              )
            })
          )
      ),
      cart.changeError !== null &&
        h.p.attr("data-testid", "change-error").attr("role", "alert").children(
          `change error: ${cart.changeError.reason}`
        )
    )
  }
})
