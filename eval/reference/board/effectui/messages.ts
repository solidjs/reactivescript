import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Column } from "./server.ts"

export const BoardMessage = UiSchema.TaggedEnum({
  ClickedCard: { id: Schema.Number },
  ClickedMove: { id: Schema.Number, to: Column, index: Schema.Number },
  ClickedRetry: { column: Column },
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  UpdatedTitle: { value: Schema.String },
  ClickedRename: {},
  ClickedArchive: {},
  ClickedToggle: { itemId: Schema.Number, done: Schema.Boolean },
  UpdatedItem: { value: Schema.String },
  ClickedAddItem: {},
  // a write the server accepted: its guess stays until the answers it invalidated come back
  Settled: {},
  FailedMove: { reason: Schema.String },
  FailedAddCard: { reason: Schema.String },
  FailedArchive: { reason: Schema.String },
  // `visit` is the selection the write was made in: an error belongs to that selection only
  FailedRename: { visit: Schema.Number, reason: Schema.String },
  FailedItem: { visit: Schema.Number, reason: Schema.String }
})
