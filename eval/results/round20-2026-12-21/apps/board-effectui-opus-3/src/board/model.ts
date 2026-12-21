import { Schema } from "effect"
import { UiSchema } from "effect/ui"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type
export const columns: ReadonlyArray<Column> = ["todo", "doing", "done"]
export const columnName: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

export const Direction = Schema.Literals(["left", "right", "up", "down"])
export type Direction = typeof Direction.Type

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type Card = typeof Card.Type

export const Item = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })
export type Item = typeof Item.Type

/** A column as the server last answered it. */
export const ColumnState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { cards: Schema.Array(Card) }
})
export type ColumnState = typeof ColumnState.Type

export const Columns = Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState })
export type Columns = typeof Columns.Type

/**
 * A write the page has shown before the server confirmed it. The screen is
 * the server's answers with every op still listed laid over them, in the
 * order they were issued. A declined op is dropped; a confirmed one is folded
 * into the server state once every op before it has settled.
 */
export const Op = UiSchema.TaggedEnum({
  Move: { opId: Schema.Number, id: Schema.Number, column: Column, index: Schema.Number, confirmed: Schema.Boolean },
  Add: {
    opId: Schema.Number,
    title: Schema.String,
    added: Schema.NullOr(Schema.Struct({ id: Schema.Number, title: Schema.String }))
  },
  Archive: { opId: Schema.Number, id: Schema.Number, confirmed: Schema.Boolean },
  Rename: { opId: Schema.Number, id: Schema.Number, title: Schema.String, confirmed: Schema.Boolean },
  Toggle: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    confirmed: Schema.Boolean
  },
  AddItem: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String, added: Schema.NullOr(Item) }
})
export type Op = typeof Op.Type

/** A card's checklist as the server last answered it. */
export const Checklist = Schema.Struct({ cardId: Schema.Number, items: Schema.Array(Item) })
export type Checklist = typeof Checklist.Type

export const ChecklistState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {}
})

export const Selection = Schema.Struct({
  cardId: Schema.Number,
  /** Tells this selection's checklist answer from an earlier one's. */
  request: Schema.Number,
  checklist: ChecklistState,
  titleInput: Schema.String,
  itemInput: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String)
})
export type Selection = typeof Selection.Type

export const BoardModel = Schema.Struct({
  columns: Columns,
  /** Tells a column's latest request from earlier ones. */
  requests: Schema.Struct({ todo: Schema.Number, doing: Schema.Number, done: Schema.Number }),
  ops: Schema.Array(Op),
  checklists: Schema.Array(Checklist),
  nextId: Schema.Number,
  selection: Schema.NullOr(Selection),
  newCard: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String)
})
export type BoardModel = typeof BoardModel.Type
