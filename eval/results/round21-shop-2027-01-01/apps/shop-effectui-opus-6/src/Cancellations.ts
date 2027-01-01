import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import * as api from "./api.js"
import { addFailure, OrderFailure } from "./domain.ts"
import { call } from "./server.ts"

const requests = { ClickedCancel: { orderId: Schema.Number } }
export const CancellationsRequest = UiSchema.TaggedEnum(requests)

const CancellationsMessage = UiSchema.TaggedEnum({
  ...requests,
  SucceededCancelOrder: { orderId: Schema.Number },
  FailedCancelOrder: { orderId: Schema.Number, message: Schema.String }
})

export class CancelOrder extends Command.Service<CancelOrder>()("shop/CancelOrder", {
  args: { orderId: Schema.Number },
  success: CancellationsMessage
}) {
  static readonly layer = this.toLayer(({ orderId }) =>
    call(() => api.cancelOrder(orderId)).pipe(Effect.match({
      onSuccess: () => CancellationsMessage.SucceededCancelOrder({ orderId }),
      onFailure: ({ message }) => CancellationsMessage.FailedCancelOrder({ orderId, message })
    }))
  )
}

/**
 * The orders cancelled since the app opened, waiting or accepted. It is hosted
 * on the root: a cancel outlives the orders page, and a list read before the
 * server handled it still shows the order as cancelled.
 */
export const Cancellations = Component.define({
  name: "Cancellations",
  model: Schema.Struct({
    orderIds: Schema.Array(Schema.Number),
    failures: Schema.Array(OrderFailure),
    failureSeq: Schema.Number
  }),
  message: CancellationsMessage,
  shares: { value: ({ model }) => model, receives: ["ClickedCancel"] },
  restore: false
}).make({
  init: () => ({ orderIds: [], failures: [], failureSeq: 0 }),
  update: {
    ClickedCancel: ($, { orderId }) =>
      $.model.orderIds.includes(orderId)
        ? $.model
        : $.evolve({ orderIds: (ids) => [...ids, orderId] }).run(CancelOrder.make({ orderId })),
    SucceededCancelOrder: ($) => $.model,
    FailedCancelOrder: ($, { message, orderId }) => {
      const seq = $.model.failureSeq + 1
      return $.evolve({
        orderIds: (ids) => ids.filter((id) => id !== orderId),
        failureSeq: seq,
        failures: (failures) => addFailure(failures, { orderId, seq, message })
      })
    }
  }
})
