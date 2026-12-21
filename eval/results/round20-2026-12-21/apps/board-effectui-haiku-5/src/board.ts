import { Component, Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Layer, Schema } from "effect"
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api.js"
import {
  COLUMN_LABEL,
  COLUMNS,
  BoardCard,
  Checklist,
  ChecklistItem,
  ColumnName,
  ColumnState,
  Columns,
  Direction,
  ServerCard,
  ServerItem,
  WIP_LIMIT,
  reasonOf
} from "./domain.ts"
import type { ColumnName as Column } from "./domain.ts"

const DIRECTIONS: ReadonlyArray<Direction> = ["left", "right", "up", "down"]
const ARROW: Readonly<Record<Direction, string>> = { left: "←", right: "→", up: "↑", down: "↓" }

// ---- messages: facts about what happened, verb first ----

const BoardMessage = UiSchema.TaggedEnum({
  SucceededLoadColumn: { column: ColumnName, cards: Schema.Array(ServerCard) },
  FailedLoadColumn: { column: ColumnName, reason: Schema.String },
  ClickedRetryColumn: { column: ColumnName },
  ClickedMoveCard: { id: Schema.Number, direction: Direction },
  SucceededMoveCard: {},
  FailedMoveCard: { id: Schema.Number, fromColumn: ColumnName, fromIndex: Schema.Number, reason: Schema.String },
  ClickedSelectCard: { id: Schema.Number },
  UpdatedTitleDraft: { title: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: {},
  FailedRenameCard: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  UpdatedAddDraft: { title: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { key: Schema.String, id: Schema.Number },
  FailedAddCard: { key: Schema.String, reason: Schema.String },
  ClickedArchiveCard: {},
  SucceededArchiveCard: {},
  FailedArchiveCard: { card: ServerCard, column: ColumnName, index: Schema.Number, reason: Schema.String },
  SucceededLoadChecklist: { cardId: Schema.Number, items: Schema.Array(ServerItem) },
  FailedLoadChecklist: { cardId: Schema.Number, reason: Schema.String },
  ClickedToggleItem: { itemId: Schema.Number },
  SucceededToggleItem: {},
  FailedToggleItem: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, reason: Schema.String },
  UpdatedItemDraft: { text: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: { cardId: Schema.Number, key: Schema.String, id: Schema.Number },
  FailedAddItem: { cardId: Schema.Number, key: Schema.String, reason: Schema.String }
})

// ---- Commands: each body returns this component's messages ----

class LoadColumn extends Command.Service<LoadColumn>()("board/LoadColumn", {
  args: { column: ColumnName },
  success: BoardMessage,
  mode: "switch",
  group: ["column"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ column }) =>
    Effect.tryPromise({ try: () => fetchCards(column), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (cards) => BoardMessage.SucceededLoadColumn({ column, cards }),
        onFailure: (reason) => BoardMessage.FailedLoadColumn({ column, reason })
      })
    )
  ))
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { id: Schema.Number, column: ColumnName, index: Schema.Number, fromColumn: ColumnName, fromIndex: Schema.Number },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, column, index, fromColumn, fromIndex }) =>
    Effect.tryPromise({ try: () => moveCard(id, column, index), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: () => BoardMessage.SucceededMoveCard(),
        onFailure: (reason) => BoardMessage.FailedMoveCard({ id, fromColumn, fromIndex, reason })
      })
    )
  ))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, title, previous }) =>
    Effect.tryPromise({ try: () => renameCard(id, title), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: () => BoardMessage.SucceededRenameCard(),
        onFailure: (reason) => BoardMessage.FailedRenameCard({ id, previous, reason })
      })
    )
  ))
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { key: Schema.String, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ key, title }) =>
    Effect.tryPromise({ try: () => addCard("todo", title), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (card) => BoardMessage.SucceededAddCard({ key, id: card.id }),
        onFailure: (reason) => BoardMessage.FailedAddCard({ key, reason })
      })
    )
  ))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { card: ServerCard, column: ColumnName, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ card, column, index }) =>
    Effect.tryPromise({ try: () => archiveCard(card.id), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: () => BoardMessage.SucceededArchiveCard(),
        onFailure: (reason) => BoardMessage.FailedArchiveCard({ card, column, index, reason })
      })
    )
  ))
}

class LoadChecklist extends Command.Service<LoadChecklist>()("board/LoadChecklist", {
  args: { cardId: Schema.Number },
  success: BoardMessage,
  mode: "switch",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ cardId }) =>
    Effect.tryPromise({ try: () => fetchChecklist(cardId), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (items) => BoardMessage.SucceededLoadChecklist({ cardId, items }),
        onFailure: (reason) => BoardMessage.FailedLoadChecklist({ cardId, reason })
      })
    )
  ))
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage,
  mode: "queue",
  group: ["itemId"]
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ cardId, itemId, done }) =>
    Effect.tryPromise({ try: () => toggleItem(cardId, itemId, done), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: () => BoardMessage.SucceededToggleItem(),
        onFailure: (reason) => BoardMessage.FailedToggleItem({ cardId, itemId, done, reason })
      })
    )
  ))
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, key: Schema.String, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ cardId, key, text }) =>
    Effect.tryPromise({ try: () => addItem(cardId, text), catch: reasonOf }).pipe(
      Effect.match({
        onSuccess: (item) => BoardMessage.SucceededAddItem({ cardId, key, id: item.id }),
        onFailure: (reason) => BoardMessage.FailedAddItem({ cardId, key, reason })
      })
    )
  ))
}

// ---- model ----

const BoardModel = Schema.Struct({
  columns: Columns,
  selectedId: Schema.NullOr(Schema.Number),
  checklist: Checklist,
  titleDraft: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  itemDraft: Schema.String,
  itemError: Schema.NullOr(Schema.String),
  addDraft: Schema.String,
  addError: Schema.NullOr(Schema.String),
  moveError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  nextKey: Schema.Number
})
type BoardState = typeof BoardModel.Type
type Cols = Columns

const LOADING_COLUMN: ColumnState = { status: "loading", error: null, cards: [] }
const EMPTY_CHECKLIST: Checklist = { status: "loading", error: null, items: [] }

const initial: BoardState = {
  columns: { todo: LOADING_COLUMN, doing: LOADING_COLUMN, done: LOADING_COLUMN },
  selectedId: null,
  checklist: EMPTY_CHECKLIST,
  titleDraft: "",
  renameError: null,
  itemDraft: "",
  itemError: null,
  addDraft: "",
  addError: null,
  moveError: null,
  archiveError: null,
  nextKey: 1
}

// ---- pure helpers over the columns ----

const toBoardCard = (card: ServerCard): BoardCard => ({
  key: `c${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total
})

const withColumn = (cols: Cols, column: Column, next: ColumnState): Cols => {
  switch (column) {
    case "todo": return { ...cols, todo: next }
    case "doing": return { ...cols, doing: next }
    case "done": return { ...cols, done: next }
  }
}

const mapCards = (cols: Cols, f: (card: BoardCard) => BoardCard): Cols => ({
  todo: { ...cols.todo, cards: cols.todo.cards.map(f) },
  doing: { ...cols.doing, cards: cols.doing.cards.map(f) },
  done: { ...cols.done, cards: cols.done.cards.map(f) }
})

const filterCards = (cols: Cols, keep: (card: BoardCard) => boolean): Cols => ({
  todo: { ...cols.todo, cards: cols.todo.cards.filter(keep) },
  doing: { ...cols.doing, cards: cols.doing.cards.filter(keep) },
  done: { ...cols.done, cards: cols.done.cards.filter(keep) }
})

const locate = (cols: Cols, id: number): { column: Column; index: number; card: BoardCard } | undefined => {
  for (const column of COLUMNS) {
    const index = cols[column].cards.findIndex((card) => card.id === id)
    if (index !== -1) return { column, index, card: cols[column].cards[index]! }
  }
  return undefined
}

const putCard = (cols: Cols, column: Column, index: number, card: BoardCard): Cols => {
  const list = [...cols[column].cards]
  list.splice(Math.min(Math.max(index, 0), list.length), 0, card)
  return withColumn(cols, column, { ...cols[column], cards: list })
}

const takeCard = (cols: Cols, id: number): Cols => {
  const loc = locate(cols, id)
  if (loc === undefined) return cols
  return withColumn(cols, loc.column, { ...cols[loc.column], cards: cols[loc.column].cards.filter((_, i) => i !== loc.index) })
}

/** where a move button sends the card, ignoring the work-in-progress limit; undefined when there is nowhere to go */
const targetOf = (cols: Cols, column: Column, index: number, direction: Direction): { column: Column; index: number } | undefined => {
  if (direction === "left" || direction === "right") {
    const at = COLUMNS.indexOf(column) + (direction === "left" ? -1 : 1)
    if (at < 0 || at >= COLUMNS.length) return undefined
    const target = COLUMNS[at]!
    return { column: target, index: cols[target].cards.length }
  }
  const to = index + (direction === "up" ? -1 : 1)
  if (to < 0 || to >= cols[column].cards.length) return undefined
  // a card whose add is still in the air is not on the server, so it has no position to swap with
  if (cols[column].cards[to]!.id === null) return undefined
  return { column, index: to }
}

/**
 * A move that cannot be sent now: into a column that is not ready, into a column with adds still in the air (the
 * server does not have those cards, so the index would be wrong), or into a full Doing from elsewhere.
 */
const blockedMove = (cols: Cols, from: Column, to: Column): boolean =>
  cols[to].status !== "ready" ||
  (from !== to && cols[to].cards.some((card) => card.id === null)) ||
  (to === "doing" && from !== "doing" && cols.doing.cards.length >= WIP_LIMIT)

interface Plan {
  readonly id: number
  readonly fromColumn: Column
  readonly fromIndex: number
  readonly toColumn: Column
  readonly toIndex: number
}

const planMove = (cols: Cols, id: number, direction: Direction): Plan | undefined => {
  const loc = locate(cols, id)
  if (loc === undefined || loc.card.id === null) return undefined
  const target = targetOf(cols, loc.column, loc.index, direction)
  if (target === undefined || blockedMove(cols, loc.column, target.column)) return undefined
  return { id, fromColumn: loc.column, fromIndex: loc.index, toColumn: target.column, toIndex: target.index }
}

const applyMove = (cols: Cols, plan: Plan): Cols => {
  const loc = locate(cols, plan.id)
  if (loc === undefined) return cols
  return putCard(takeCard(cols, plan.id), plan.toColumn, plan.toIndex, loc.card)
}

const ITEM_ADDED_SUFFIX = " (adding…)"

// ---- the component ----

export const Board = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: ($) =>
    $.set(initial).run(
      LoadColumn.make({ column: "todo" }),
      LoadColumn.make({ column: "doing" }),
      LoadColumn.make({ column: "done" })
    ),
  update: {
    SucceededLoadColumn: ($, { column, cards }) =>
      $.set({ ...$.model, columns: withColumn($.model.columns, column, { status: "ready", error: null, cards: cards.map(toBoardCard) }) }),
    FailedLoadColumn: ($, { column, reason }) =>
      $.set({ ...$.model, columns: withColumn($.model.columns, column, { status: "failed", error: reason, cards: [] }) }),
    ClickedRetryColumn: ($, { column }) =>
      $.set({ ...$.model, columns: withColumn($.model.columns, column, { status: "loading", error: null, cards: [] }) })
        .run(LoadColumn.make({ column })),

    ClickedMoveCard: ($, { id, direction }) => {
      const plan = planMove($.model.columns, id, direction)
      if (plan === undefined) return $.set($.model)
      return $.set({ ...$.model, columns: applyMove($.model.columns, plan), moveError: null })
        .run(MoveCard.make({ id, column: plan.toColumn, index: plan.toIndex, fromColumn: plan.fromColumn, fromIndex: plan.fromIndex }))
    },
    SucceededMoveCard: ($) => $.set($.model),
    FailedMoveCard: ($, { id, fromColumn, fromIndex, reason }) => {
      const cols = $.model.columns
      const loc = locate(cols, id)
      const back = loc === undefined ? cols : putCard(takeCard(cols, id), fromColumn, fromIndex, loc.card)
      return $.set({ ...$.model, columns: back, moveError: reason })
    },

    ClickedSelectCard: ($, { id }) => {
      if (id === $.model.selectedId) return $.set($.model)
      return $.set({
        ...$.model,
        selectedId: id,
        titleDraft: "",
        renameError: null,
        itemDraft: "",
        itemError: null,
        checklist: { status: "loading", error: null, items: [] }
      }).run(LoadChecklist.make({ cardId: id }))
    },

    UpdatedTitleDraft: ($, { title }) => $.set({ ...$.model, titleDraft: title }),
    ClickedRename: ($) => {
      const title = $.model.titleDraft.trim()
      const loc = $.model.selectedId === null ? undefined : locate($.model.columns, $.model.selectedId)
      if (loc === undefined || loc.card.id === null || title === "") return $.set($.model)
      const id = loc.card.id
      const previous = loc.card.title
      return $.set({
        ...$.model,
        columns: mapCards($.model.columns, (card) => card.id === id ? { ...card, title } : card),
        titleDraft: "",
        renameError: null
      }).run(RenameCard.make({ id, title, previous }))
    },
    SucceededRenameCard: ($) => $.set($.model),
    FailedRenameCard: ($, { id, previous, reason }) =>
      $.set({
        ...$.model,
        columns: mapCards($.model.columns, (card) => card.id === id ? { ...card, title: previous } : card),
        renameError: $.model.selectedId === id ? reason : $.model.renameError
      }),

    UpdatedAddDraft: ($, { title }) => $.set({ ...$.model, addDraft: title }),
    ClickedAddCard: ($) => {
      const title = $.model.addDraft.trim()
      const cols = $.model.columns
      if (title === "" || cols.todo.status !== "ready") return $.set($.model)
      const key = `n${$.model.nextKey}`
      const card: BoardCard = { key, id: null, title, done: 0, total: 0 }
      return $.set({
        ...$.model,
        columns: withColumn(cols, "todo", { ...cols.todo, cards: [...cols.todo.cards, card] }),
        addDraft: "",
        addError: null,
        nextKey: $.model.nextKey + 1
      }).run(AddCard.make({ key, title }))
    },
    SucceededAddCard: ($, { key, id }) =>
      $.set({ ...$.model, columns: mapCards($.model.columns, (card) => card.key === key ? { ...card, id } : card) }),
    FailedAddCard: ($, { key, reason }) =>
      $.set({ ...$.model, columns: filterCards($.model.columns, (card) => card.key !== key), addError: reason }),

    ClickedArchiveCard: ($) => {
      const m = $.model
      const loc = m.selectedId === null ? undefined : locate(m.columns, m.selectedId)
      if (loc === undefined || loc.card.id === null) return $.set(m)
      const card = loc.card
      return $.set({
        ...m,
        columns: takeCard(m.columns, card.id!),
        selectedId: null,
        checklist: EMPTY_CHECKLIST,
        titleDraft: "",
        renameError: null,
        itemDraft: "",
        itemError: null,
        archiveError: null
      }).run(ArchiveCard.make({
        card: { id: card.id!, title: card.title, done: card.done, total: card.total },
        column: loc.column,
        index: loc.index
      }))
    },
    SucceededArchiveCard: ($) => $.set($.model),
    FailedArchiveCard: ($, { card, column, index, reason }) => {
      const cols = $.model.columns
      const back = locate(cols, card.id) === undefined
        ? putCard(cols, column, index, toBoardCard(card))
        : cols
      return $.set({ ...$.model, columns: back, archiveError: reason })
    },

    SucceededLoadChecklist: ($, { cardId, items }) => {
      if (cardId !== $.model.selectedId) return $.set($.model)
      return $.set({
        ...$.model,
        checklist: {
          status: "ready",
          error: null,
          items: items.map((item) => ({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done }))
        }
      })
    },
    FailedLoadChecklist: ($, { cardId, reason }) => {
      if (cardId !== $.model.selectedId) return $.set($.model)
      return $.set({ ...$.model, checklist: { status: "failed", error: reason, items: [] } })
    },

    ClickedToggleItem: ($, { itemId }) => {
      const m = $.model
      const cardId = m.selectedId
      if (cardId === null || m.checklist.status !== "ready") return $.set(m)
      const item = m.checklist.items.find((i) => i.id === itemId)
      if (item === undefined) return $.set(m)
      const done = !item.done
      return $.set({
        ...m,
        columns: mapCards(m.columns, (card) => card.id === cardId ? { ...card, done: card.done + (done ? 1 : -1) } : card),
        checklist: { ...m.checklist, items: m.checklist.items.map((i) => i.id === itemId ? { ...i, done } : i) },
        itemError: null
      }).run(ToggleItem.make({ cardId, itemId, done }))
    },
    SucceededToggleItem: ($) => $.set($.model),
    FailedToggleItem: ($, { cardId, itemId, done, reason }) => {
      const m = $.model
      const selected = m.selectedId === cardId
      return $.set({
        ...m,
        columns: mapCards(m.columns, (card) => card.id === cardId ? { ...card, done: card.done + (done ? -1 : 1) } : card),
        checklist: selected && m.checklist.status === "ready"
          ? { ...m.checklist, items: m.checklist.items.map((i) => i.id === itemId ? { ...i, done: !done } : i) }
          : m.checklist,
        itemError: selected ? reason : m.itemError
      })
    },

    UpdatedItemDraft: ($, { text }) => $.set({ ...$.model, itemDraft: text }),
    ClickedAddItem: ($) => {
      const m = $.model
      const text = m.itemDraft.trim()
      const cardId = m.selectedId
      if (cardId === null || m.checklist.status !== "ready" || text === "") return $.set(m)
      const key = `n${m.nextKey}`
      const item: typeof ChecklistItem.Type = { key, id: null, text, done: false }
      return $.set({
        ...m,
        columns: mapCards(m.columns, (card) => card.id === cardId ? { ...card, total: card.total + 1 } : card),
        checklist: { ...m.checklist, items: [...m.checklist.items, item] },
        itemDraft: "",
        itemError: null,
        nextKey: m.nextKey + 1
      }).run(AddItem.make({ cardId, key, text }))
    },
    SucceededAddItem: ($, { cardId, key, id }) => {
      const m = $.model
      if (m.selectedId !== cardId || m.checklist.status !== "ready") return $.set(m)
      return $.set({
        ...m,
        checklist: { ...m.checklist, items: m.checklist.items.map((i) => i.key === key ? { ...i, id } : i) }
      })
    },
    FailedAddItem: ($, { cardId, key, reason }) => {
      const m = $.model
      const selected = m.selectedId === cardId
      return $.set({
        ...m,
        columns: mapCards(m.columns, (card) => card.id === cardId ? { ...card, total: card.total - 1 } : card),
        checklist: selected && m.checklist.status === "ready"
          ? { ...m.checklist, items: m.checklist.items.filter((i) => i.key !== key) }
          : m.checklist,
        itemError: selected ? reason : m.itemError
      })
    }
  },
  view: (h, model) => {
    const cols = model.columns

    const moveButton = (column: Column, index: number, id: number, direction: Direction) => {
      const target = targetOf(cols, column, index, direction)
      if (target === undefined) return false
      return h.button
        .attr("data-testid", direction)
        .attr("aria-label", direction)
        .disabled(blockedMove(cols, column, target.column))
        .on("click", BoardMessage.ClickedMoveCard({ id, direction }))
        .children(ARROW[direction])
    }

    const cardRow = (column: Column, index: number, card: BoardCard) => {
      if (card.id === null) {
        return h.li.key(card.key).children(
          h.span.attr("data-testid", "card").children(`${card.title}${ITEM_ADDED_SUFFIX}`)
        )
      }
      const id = card.id
      return h.li.key(card.key).children(
        h.button.attr("data-testid", "card")
          .on("click", BoardMessage.ClickedSelectCard({ id }))
          .children(`#${id} ${card.title} · ${card.done}/${card.total}`),
        h.span.class("moves").children(DIRECTIONS.map((direction) => moveButton(column, index, id, direction)))
      )
    }

    const columnView = (column: Column) => {
      const state = cols[column]
      const label = COLUMN_LABEL[column]
      const body = state.status === "loading"
        ? h.p("loading")
        : state.status === "failed"
        ? h.div.children(
          h.p(`error: ${state.error}`),
          h.button.attr("data-testid", `retry-${column}`).on("click", BoardMessage.ClickedRetryColumn({ column })).children("Retry")
        )
        : h.ul.children(state.cards.map((card, index) => cardRow(column, index, card)))
      return h.section.attr("data-testid", `col-${column}`).children(
        h.h2.attr("data-testid", `head-${column}`).children(
          state.status === "ready" ? `${label} (${state.cards.length})` : label
        ),
        body,
        column === "todo" && h.div.class("add").children(
          h.input.attrs({ type: "text", "aria-label": "New card title" })
            .attr("data-testid", "new-card")
            .value(model.addDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedAddDraft({ title: value })),
          h.button.attr("data-testid", "add-card")
            .disabled(state.status !== "ready")
            .on("click", BoardMessage.ClickedAddCard())
            .children("Add"),
          model.addError !== null && h.p.attr("data-testid", "add-error").attr("role", "alert").children(`add error: ${model.addError}`)
        )
      )
    }

    const detail = () => {
      const loc = model.selectedId === null ? undefined : locate(cols, model.selectedId)
      if (loc === undefined || loc.card.id === null) {
        return h.section.attr("data-testid", "detail").children(h.p("select a card"))
      }
      const id = loc.card.id
      const cl = model.checklist
      const doneCount = cl.items.filter((i) => i.done).length
      const checklistView = cl.status === "loading"
        ? h.p("loading checklist")
        : cl.status === "failed"
        ? h.p(`checklist error: ${cl.error}`)
        : h.div.children(
          h.ul.children(cl.items.map((item) =>
            h.li.key(item.key).children(
              h.span.attr("data-testid", "item").children(
                `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? ITEM_ADDED_SUFFIX : ""}`
              ),
              item.id !== null && h.button.attr("data-testid", "toggle")
                .on("click", BoardMessage.ClickedToggleItem({ itemId: item.id }))
                .children("Toggle")
            )
          )),
          h.p.attr("data-testid", "progress").children(`${doneCount}/${cl.items.length} done`)
        )
      return h.section.attr("data-testid", "detail").children(
        h.h2(`#${id} ${loc.card.title}`),
        h.p(`in ${COLUMN_LABEL[loc.column]}`),
        h.div.children(
          h.input.attrs({ type: "text", "aria-label": "Card title" })
            .attr("data-testid", "title-input")
            .value(model.titleDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleDraft({ title: value })),
          h.button.attr("data-testid", "rename").on("click", BoardMessage.ClickedRename()).children("Rename"),
          h.button.attr("data-testid", "archive").on("click", BoardMessage.ClickedArchiveCard()).children("Archive")
        ),
        model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
        h.section.attr("data-testid", "checklist").children(checklistView),
        model.itemError !== null && h.p.attr("role", "alert").children(`item error: ${model.itemError}`),
        h.div.children(
          h.input.attrs({ type: "text", "aria-label": "New checklist item" })
            .attr("data-testid", "item-input")
            .value(model.itemDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedItemDraft({ text: value })),
          h.button.attr("data-testid", "add-item").on("click", BoardMessage.ClickedAddItem()).children("Add item")
        )
      )
    }

    return h.div.class("board").children(
      model.moveError !== null && h.p.attr("data-testid", "move-error").attr("role", "alert").children(`move error: ${model.moveError}`),
      model.archiveError !== null && h.p.attr("data-testid", "archive-error").attr("role", "alert").children(`archive error: ${model.archiveError}`),
      h.div.class("columns").children(columnView("todo"), columnView("doing"), columnView("done")),
      detail()
    )
  }
}).pipe(
  Component.provide(Layer.mergeAll(
    LoadColumn.layer,
    MoveCard.layer,
    RenameCard.layer,
    AddCard.layer,
    ArchiveCard.layer,
    LoadChecklist.layer,
    ToggleItem.layer,
    AddItem.layer
  ))
)
