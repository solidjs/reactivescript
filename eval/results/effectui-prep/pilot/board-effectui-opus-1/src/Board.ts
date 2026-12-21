import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import {
  ApiError,
  call,
  CardData,
  Column,
  columnName,
  columns,
  countAdd,
  countToggle,
  editCard,
  GetArchived,
  GetChecklist,
  GetColumn,
  type Item,
  putAt,
  type Row,
  type ShownCard,
  shownRows,
  takeOff,
  toggleItemOf
} from "./domain.ts"

export const BoardMessage = UiSchema.TaggedEnum({
  ClickedCard: { id: Schema.Number },
  ClickedRetryColumn: { column: Column },
  ClickedRetryChecklist: { id: Schema.Number },
  ClickedMove: { id: Schema.Number, from: Column, to: Column, index: Schema.Number, card: CardData },
  SucceededMoveCard: {},
  FailedMoveCard: { reason: Schema.String },
  UpdatedNewCard: { title: Schema.String },
  SubmittedNewCard: {},
  SucceededAddCard: {},
  FailedAddCard: { reason: Schema.String },
  UpdatedTitleInput: { title: Schema.String },
  SubmittedRename: {},
  SucceededRenameCard: {},
  FailedRenameCard: { id: Schema.Number, reason: Schema.String },
  ClickedArchive: {},
  SucceededArchiveCard: {},
  FailedArchiveCard: { reason: Schema.String },
  ClickedToggle: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, server: Schema.Boolean },
  SucceededItemWrite: {},
  FailedItemWrite: { cardId: Schema.Number, reason: Schema.String },
  UpdatedItemInput: { text: Schema.String },
  SubmittedItem: {}
})
type BoardMessage = typeof BoardMessage.Type

// -- Commands ------------------------------------------------------------------
//
// Every write shows at once through its optimistic patches. A body fails with
// the server's `ApiError` (matched to messages where it is issued), because only
// a failed run drops its patches at once: a declined write drops only its own, so other writes still out stay on screen. A patch
// implies its entries are invalidated, so the board asks the server again once
// no other write on that entry is out (others share the board too).

class RetryColumn extends Command.Service<RetryColumn>()("board/RetryColumn", {
  args: { column: Column },
  invalidates: ({ column }) => [GetColumn.entry({ column })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

class RetryChecklist extends Command.Service<RetryChecklist>()("board/RetryChecklist", {
  args: { id: Schema.Number },
  invalidates: ({ id }) => [GetChecklist.entry({ id })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { id: Schema.Number, from: Column, to: Column, index: Schema.Number, card: CardData },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ card, from, id, index, to }) =>
    from === to
      ? [GetColumn.patch({ column: to }, putAt(id, index, card))]
      : [
        GetColumn.patch({ column: from }, takeOff(id)),
        GetColumn.patch({ column: to }, putAt(id, index, card))
      ]
}) {
  static readonly layer = this.toLayer(({ id, index, to }) =>
    call(() => Api.moveCard(id, to, index)).pipe(Effect.asVoid)
  )
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { tempId: Schema.Number, title: Schema.String },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ tempId, title }) => [
    GetColumn.patch(
      { column: "todo" },
      (rows): ReadonlyArray<Row> => [...rows, { id: tempId, title, done: 0, total: 0, adding: true }]
    )
  ]
}) {
  static readonly layer = this.toLayer(({ title }) =>
    call(() => Api.addCard("todo", title)).pipe(Effect.asVoid)
  )
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ id, title }) => [GetColumn.patchAll(editCard(id, (row) => ({ ...row, title })))]
}) {
  static readonly layer = this.toLayer(({ id, title }) =>
    call(() => Api.renameCard(id, title)).pipe(Effect.asVoid)
  )
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { id: Schema.Number },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ id }) => [GetColumn.patchAll(takeOff(id))],
  invalidates: () => [GetArchived]
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.archiveCard(id)).pipe(Effect.asVoid)
  )
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  // `server` is the item's value on the server when the toggle was issued, so
  // the card's count follows the item whatever other toggles of it do.
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, server: Schema.Boolean },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ cardId, done, itemId, server }) => [
    GetChecklist.patch({ id: cardId }, toggleItemOf(itemId, done)),
    GetColumn.patchAll(editCard(cardId, countToggle(itemId, done, server)))
  ]
}) {
  static readonly layer = this.toLayer(({ cardId, done, itemId }) =>
    call(() => Api.toggleItem(cardId, itemId, done)).pipe(Effect.asVoid)
  )
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, tempId: Schema.Number, text: Schema.String },
  success: Schema.Void,
  error: ApiError,
  optimistic: ({ cardId, tempId, text }) => [
    GetChecklist.patch(
      { id: cardId },
      (items): ReadonlyArray<Item> => [...items, { id: tempId, text, done: false, adding: true }]
    ),
    GetColumn.patchAll(editCard(cardId, countAdd))
  ]
}) {
  static readonly layer = this.toLayer(({ cardId, text }) =>
    call(() => Api.addItem(cardId, text)).pipe(Effect.asVoid)
  )
}

const itemResult = (cardId: number) =>
  Command.match({
    onSuccess: () => BoardMessage.SucceededItemWrite(),
    onFailure: ({ reason }: ApiError) => BoardMessage.FailedItemWrite({ cardId, reason })
  })

export const BoardCommandsLayers = [
  RetryColumn.layer,
  RetryChecklist.layer,
  MoveCard.layer,
  AddCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  ToggleItem.layer,
  AddItem.layer
] as const

// -- the board as shown ------------------------------------------------------------

type ColumnResult = AsyncResult.AsyncResult<ReadonlyArray<Row>, ApiError>

type ColumnView =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Failed"; readonly reason: string }
  | { readonly _tag: "Loaded"; readonly cards: ReadonlyArray<ShownCard> }

const reasonOf = <A>(result: AsyncResult.AsyncResult<A, ApiError>): string =>
  Option.match(AsyncResult.error(result), {
    onNone: () => "something went wrong",
    onSome: (error) => error.reason
  })

const shownBoard = (results: Record<Column, ColumnResult>): Record<Column, ColumnView> => {
  const loaded = columns.flatMap((c) => {
    const r = results[c]
    return AsyncResult.isSuccess(r) ? [r.value] : []
  })
  const view = (c: Column): ColumnView => {
    const r = results[c]
    if (AsyncResult.isSuccess(r)) return { _tag: "Loaded", cards: shownRows(loaded, r.value) }
    if (AsyncResult.isFailure(r) && !r.waiting) return { _tag: "Failed", reason: reasonOf(r) }
    return { _tag: "Loading" }
  }
  return { todo: view("todo"), doing: view("doing"), done: view("done") }
}

const WIP_LIMIT = 3

const cardText = (card: ShownCard) =>
  card.adding ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`

const trimmed = (s: string) => s.trim()

// -- the component -----------------------------------------------------------------

export const BoardModel = Schema.Struct({
  selected: Schema.NullOr(Schema.Number),
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  /** The next temporary id, for rows the server hasn't numbered yet. Always negative. */
  nextTempId: Schema.Number,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String)
})

export const BoardNoDeps = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage,
  queries: {
    todo: { query: GetColumn, args: () => ({ column: "todo" as const }) },
    doing: { query: GetColumn, args: () => ({ column: "doing" as const }) },
    done: { query: GetColumn, args: () => ({ column: "done" as const }) },
    checklist: {
      query: GetChecklist,
      args: ({ model }) => model.selected === null ? undefined : { id: model.selected },
      dropPrevious: true
    }
  }
}).make({
  init: () => ({
    selected: null,
    newCard: "",
    titleInput: "",
    itemInput: "",
    nextTempId: -1,
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null
  }),
  update: {
    ClickedCard: ($, { id }) =>
      $.model.selected === id
        ? $.model
        : $.evolve({ selected: id, titleInput: "", itemInput: "", renameError: null, itemError: null }),
    ClickedRetryColumn: ($, { column }) => $.run(RetryColumn.make({ column })),
    ClickedRetryChecklist: ($, { id }) => $.run(RetryChecklist.make({ id })),

    ClickedMove: ($, args) => $.evolve({ moveError: null }).run(MoveCard.make(args).pipe(Command.match({
        onSuccess: () => BoardMessage.SucceededMoveCard(),
        onFailure: ({ reason }) => BoardMessage.FailedMoveCard({ reason })
      }))),
    SucceededMoveCard: ($) => $.model,
    FailedMoveCard: ($, { reason }) => $.evolve({ moveError: reason }),

    UpdatedNewCard: ($, { title }) => $.evolve({ newCard: title }),
    SubmittedNewCard: ($) => {
      const title = trimmed($.model.newCard)
      if (title === "") return $.model
      const tempId = $.model.nextTempId
      return $.evolve({ newCard: "", addError: null, nextTempId: tempId - 1 })
        .run(AddCard.make({ tempId, title }).pipe(Command.match({
          onSuccess: () => BoardMessage.SucceededAddCard(),
          onFailure: ({ reason }) => BoardMessage.FailedAddCard({ reason })
        })))
    },
    SucceededAddCard: ($) => $.model,
    FailedAddCard: ($, { reason }) => $.evolve({ addError: reason }),

    UpdatedTitleInput: ($, { title }) => $.evolve({ titleInput: title }),
    SubmittedRename: ($) => {
      const title = trimmed($.model.titleInput)
      const id = $.model.selected
      if (title === "" || id === null) return $.model
      return $.evolve({ titleInput: "", renameError: null }).run(RenameCard.make({ id, title }).pipe(Command.match({
        onSuccess: () => BoardMessage.SucceededRenameCard(),
        onFailure: ({ reason }) => BoardMessage.FailedRenameCard({ id, reason })
      })))
    },
    SucceededRenameCard: ($) => $.model,
    FailedRenameCard: ($, { id, reason }) => $.model.selected === id ? $.evolve({ renameError: reason }) : $.model,

    ClickedArchive: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ selected: null, titleInput: "", itemInput: "", renameError: null, itemError: null, archiveError: null })
        .run(ArchiveCard.make({ id }).pipe(Command.match({
          onSuccess: () => BoardMessage.SucceededArchiveCard(),
          onFailure: ({ reason }) => BoardMessage.FailedArchiveCard({ reason })
        })))
    },
    SucceededArchiveCard: ($) => $.model,
    FailedArchiveCard: ($, { reason }) => $.evolve({ archiveError: reason }),

    ClickedToggle: ($, args) => $.evolve({ itemError: null }).run(ToggleItem.make(args).pipe(itemResult(args.cardId))),
    UpdatedItemInput: ($, { text }) => $.evolve({ itemInput: text }),
    SubmittedItem: ($) => {
      const text = trimmed($.model.itemInput)
      const cardId = $.model.selected
      if (text === "" || cardId === null) return $.model
      const tempId = $.model.nextTempId
      return $.evolve({ itemInput: "", itemError: null, nextTempId: tempId - 1 })
        .run(AddItem.make({ cardId, tempId, text }).pipe(itemResult(cardId)))
    },
    SucceededItemWrite: ($) => $.model,
    FailedItemWrite: ($, { cardId, reason }) => $.model.selected === cardId ? $.evolve({ itemError: reason }) : $.model
  },
  view: (h, model) => {
    const board = shownBoard({ todo: h.queries.todo, doing: h.queries.doing, done: h.queries.done })
    const loadedCards = (c: Column) => {
      const v = board[c]
      return v._tag === "Loaded" ? v.cards : undefined
    }
    const doingCount = loadedCards("doing")?.length ?? 0

    const where = (id: number): { column: Column; card: ShownCard } | undefined => {
      for (const c of columns) {
        const card = loadedCards(c)?.find((card) => card.id === id && !card.adding)
        if (card !== undefined) return { column: c, card }
      }
      return undefined
    }

    const moveButton = (
      dir: "left" | "right" | "up" | "down",
      label: string,
      message: BoardMessage,
      disabled: boolean
    ) =>
      h.button.attrs({ type: "button", "data-testid": dir, "aria-label": `Move ${dir}` })
        .disabled(disabled)
        .on("click", message)
        .children(label)

    const cardRow = (c: Column, card: ShownCard, index: number, settled: ReadonlyArray<ShownCard>) => {
      const ci = columns.indexOf(c)
      const left = columns[ci - 1]
      const right = columns[ci + 1]
      const sideways = (to: Column) => {
        const target = loadedCards(to)
        const blocked = target === undefined || (to === "doing" && doingCount >= WIP_LIMIT)
        const index = target === undefined ? 0 : target.filter((t) => !t.adding).length
        return { blocked, message: BoardMessage.ClickedMove({ id: card.id, from: c, to, index, card: cardOf(card) }) }
      }
      const within = (index: number) =>
        BoardMessage.ClickedMove({ id: card.id, from: c, to: c, index, card: cardOf(card) })
      const selected = model.selected === card.id
      return h.li.key(`card-${card.id}`).class(selected ? "card selected" : "card").children(
        card.adding
          ? h.span.attrs({ "data-testid": "card", "aria-busy": "true" }).children(cardText(card))
          : h.button.attrs({ type: "button", "data-testid": "card", "aria-pressed": selected ? "true" : "false" })
            .on("click", BoardMessage.ClickedCard({ id: card.id }))
            .children(cardText(card)),
        !card.adding && h.span.class("moves").children(
          left !== undefined && (() => {
            const m = sideways(left)
            return moveButton("left", "←", m.message, m.blocked)
          })(),
          right !== undefined && (() => {
            const m = sideways(right)
            return moveButton("right", "→", m.message, m.blocked)
          })(),
          index > 0 && moveButton("up", "↑", within(index - 1), false),
          index < settled.length - 1 && moveButton("down", "↓", within(index + 1), false)
        )
      )
    }

    const columnView = (c: Column) => {
      const v = board[c]
      const settled = v._tag === "Loaded" ? v.cards.filter((card) => !card.adding) : []
      return h.section.attrs({ "data-testid": `col-${c}`, "aria-labelledby": `head-${c}` }).class("column").children(
        h.h2.attrs({ id: `head-${c}`, "data-testid": `head-${c}` }).children(
          v._tag === "Loaded" ? `${columnName[c]} (${v.cards.length})` : columnName[c]
        ),
        v._tag === "Loading" && h.p.attr("aria-busy", "true").children("loading"),
        v._tag === "Failed" && h.div.attr("role", "alert").children(
          h.span(`error: ${v.reason}`),
          " ",
          h.button.attrs({ type: "button", "data-testid": `retry-${c}` })
            .on("click", BoardMessage.ClickedRetryColumn({ column: c }))
            .children("retry")
        ),
        v._tag === "Loaded" && h.ul.class("cards").children(
          v.cards.map((card) => cardRow(c, card, settled.indexOf(card), settled))
        ),
        c === "todo" && h.form.class("add-card").on("submit", BoardMessage.SubmittedNewCard()).children(
          h.input.attrs({ "data-testid": "new-card", "aria-label": "New card title", placeholder: "New card" })
            .value(model.newCard)
            .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ title: value })),
          h.button.attrs({ type: "submit", "data-testid": "add-card" }).children("Add card")
        ),
        c === "todo" && model.addError !== null &&
          h.p.attrs({ "data-testid": "add-error", role: "alert" }).children(`add error: ${model.addError}`)
      )
    }

    const checklistView = (id: number) => {
      const result = h.queries.checklist
      if (AsyncResult.isSuccess(result)) {
        const items = result.value
        const done = items.filter((item) => item.done).length
        return h.div.attr("data-testid", "checklist").children(
          h.ul.class("items").children(items.map((item) =>
            h.li.key(`item-${item.id}`).children(
              h.span.attr("data-testid", "item").children(
                `${item.done ? "[x]" : "[ ]"} ${item.text}${item.adding === true ? " (adding…)" : ""}`
              ),
              item.adding !== true && h.button.attrs({ type: "button", "data-testid": "toggle" })
                .on("click", BoardMessage.ClickedToggle({
                  cardId: id,
                  itemId: item.id,
                  done: !item.done,
                  server: item.server ?? item.done
                }))
                .children(item.done ? "Undo" : "Done")
            )
          )),
          h.p.attr("data-testid", "progress").children(`${done}/${items.length} done`)
        )
      }
      if (AsyncResult.isFailure(result) && !result.waiting) {
        return h.div.attr("data-testid", "checklist").children(
          h.span.attr("role", "alert").children(`checklist error: ${reasonOf(result)}`),
          " ",
          h.button.attrs({ type: "button", "data-testid": "retry-checklist" })
            .on("click", BoardMessage.ClickedRetryChecklist({ id }))
            .children("retry")
        )
      }
      return h.div.attrs({ "data-testid": "checklist", "aria-busy": "true" }).children("loading checklist")
    }

    const found = model.selected === null ? undefined : where(model.selected)
    const detail = found === undefined
      ? h.aside.attrs({ "data-testid": "detail", class: "detail" }).children(h.p("select a card"))
      : h.aside.attrs({ "data-testid": "detail", class: "detail" }).children(
        h.h2(`#${found.card.id} ${found.card.title}`),
        h.p(`in ${columnName[found.column]}`),
        h.form.on("submit", BoardMessage.SubmittedRename()).children(
          h.input.attrs({ "data-testid": "title-input", "aria-label": "New title", placeholder: "New title" })
            .value(model.titleInput)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ title: value })),
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("Rename")
        ),
        model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
        h.button.attrs({ type: "button", "data-testid": "archive" })
          .on("click", BoardMessage.ClickedArchive())
          .children("Archive"),
        h.h3("Checklist"),
        checklistView(found.card.id),
        h.form.on("submit", BoardMessage.SubmittedItem()).children(
          h.input.attrs({ "data-testid": "item-input", "aria-label": "New item", placeholder: "New item" })
            .value(model.itemInput)
            .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ text: value })),
          h.button.attrs({ type: "submit", "data-testid": "add-item" }).children("Add item")
        ),
        model.itemError !== null && h.p.attr("role", "alert").children(`item error: ${model.itemError}`)
      )

    return h.div.class("board-page").children(
      model.moveError !== null &&
        h.p.attrs({ "data-testid": "move-error", role: "alert" }).children(`move error: ${model.moveError}`),
      model.archiveError !== null &&
        h.p.attrs({ "data-testid": "archive-error", role: "alert" }).children(`archive error: ${model.archiveError}`),
      h.div.class("board").children(columns.map(columnView)),
      detail
    )
  }
})

const cardOf = (card: ShownCard): CardData => ({ id: card.id, title: card.title, done: card.done, total: card.total })
