import { Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CartMessage, CartProvider, qtyFields } from "./cart.ts"
import { cartOf } from "./CartBits.ts"
import { Aisle, GetCart, GetProducts, usd } from "./server.ts"

const AISLES = ["fruit", "bakery", "dairy"] as const

class RetryProducts extends Command.Service<RetryProducts>()("shop/RetryProducts", {
  args: { aisle: Aisle },
  invalidates: ({ aisle }) => [GetProducts.entry({ aisle })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

const ShopMessage = UiSchema.TaggedEnum({
  ClickedAisle: { aisle: Aisle },
  ClickedRetry: {},
  ClickedAdd: qtyFields
})

const ShopPageNoDeps = Html.component({
  name: "ShopPage",
  model: Schema.Struct({ aisle: Aisle }),
  message: ShopMessage,
  reads: { cart: CartProvider },
  queries: {
    cart: { query: GetCart, args: () => ({}) },
    // another aisle's list would mislead while the chosen one loads
    products: { query: GetProducts, args: ({ model }) => ({ aisle: model.aisle }), dropPrevious: true }
  }
}).make({
  init: () => ({ aisle: "fruit" as const }),
  update: {
    ClickedAisle: ($, { aisle }) => $.evolve({ aisle }),
    ClickedRetry: ($) => $.run(RetryProducts.make({ aisle: $.model.aisle })),
    ClickedAdd: ($, { sku, name, price, qty }) => $.send(CartProvider, CartMessage.ClickedQty({ sku, name, price, qty }))
  },
  view: (h) => {
    const cart = cartOf(h.queries.cart)
    const canChange = cart !== undefined && !h.reads.cart.placing
    const r = h.queries.products
    const list = Option.getOrUndefined(AsyncResult.value(r))
    return h.section(
      h.div(AISLES.map((a) => h.button.key(a).attr("data-testid", `aisle-${a}`).on("click", ShopMessage.ClickedAisle({ aisle: a })).children(a))),
      h.div.attr("data-testid", "products").children(
        list !== undefined && AsyncResult.isSuccess(r)
          ? h.ul(list.map((p) => {
            const qty = cart?.lines.find((l) => l.sku === p.sku)?.qty ?? 0
            return h.li.key(p.sku).children(
              h.span.attr("data-testid", "product").children(`${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`),
              " ",
              h.button.attr("data-testid", "add").disabled(!canChange || qty >= p.stock)
                .on("click", ShopMessage.ClickedAdd({ sku: p.sku, name: p.name, price: p.price, qty: qty + 1 })).children("add")
            )
          }))
          : AsyncResult.isFailure(r) && !r.waiting
          ? h.p(`error: ${Option.getOrElse(AsyncResult.error(r), () => "failed")} `,
            h.button.attr("data-testid", "retry").on("click", ShopMessage.ClickedRetry()).children("retry"))
          : h.p("loading")
      )
    )
  }
})

export const ShopPage = ShopPageNoDeps.pipe(Component.provide(Layer.mergeAll(GetProducts.layer, RetryProducts.layer)))
