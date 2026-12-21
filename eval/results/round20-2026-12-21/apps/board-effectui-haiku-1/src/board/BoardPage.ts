import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "../api.js"
import { attempt, COLUMN_LABEL, COLUMNS, ColumnSchema, DIRS, DirSchema, WIP_LIMIT, type Column, type Dir } from "../shared.js"

// ---- Schemas -------------------------------------------------------------

const CardData = Schema.Struct({ id: Schema.Number, title: Schema.String, done: Schema.Number, total: Schema.Number })
const ItemData = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })

// A card on the board. `key` is stable for React-style rows; `id` is null
// while the server has not yet answered an add.
const CardRow = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
type CardRowT = typeof CardRow.Type

const ItemRow = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
type ItemRowT = typeof ItemRow.Type

const LoadState = Schema.Literals(["loading", "error", "ready"])

const ColumnState = Schema.Struct({
  status: LoadState,
  error: Schema.NullOr(Schema.String),
  cards: Schema.Array(CardRow)
})
type ColumnStateT = typeof ColumnState.Type

const Checklist = Schema.Struct({
  status: LoadState,
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(ItemRow)
})
type ChecklistT = typeof Checklist.Type

const BoardModel = Schema.Struct({
  columns: Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState }),
  moveError: Schema.NullOr(Schema.String),
  addDraft: Schema.String,
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  renameDraft: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  checklist: Checklist,
  itemDraft: Schema.String,
  itemError: Schema.NullOr(Schema.String),
  /** Source of unique keys for rows the user adds before the server answers. */
  nextKey: Schema.Number
})
type BoardModel = typeof BoardModel.Type

export const BoardMessage = UiSchema.TaggedEnum({
  /** A server call that succeeded and needs no change to the board. */
  Settled: {},
  LoadedColumn: { column: ColumnSchema, cards: Schema.Array(CardData) },
  FailedColumn: { column: ColumnSchema, reason: Schema.String },
  ClickedRetry: { column: ColumnSchema },

  ClickedMove: { id: Schema.Number, dir: DirSchema },
  FailedMove: { id: Schema.Number, fromColumn: ColumnSchema, fromIndex: Schema.Number, reason: Schema.String },

  ChangedAddDraft: { title: Schema.String },
  SubmittedAdd: {},
  AcceptedAdd: { key: Schema.String, id: Schema.Number },
  FailedAdd: { key: Schema.String, reason: Schema.String },

  ClickedCard: { id: Schema.Number },
  LoadedChecklist: { cardId: Schema.Number, items: Schema.Array(ItemData) },
  FailedChecklist: { cardId: Schema.Number, reason: Schema.String },

  ChangedItemDraft: { text: Schema.String },
  SubmittedItem: {},
  AcceptedAddItem: { cardId: Schema.Number, key: Schema.String, id: Schema.Number },
  FailedAddItem: { cardId: Schema.Number, key: Schema.String, reason: Schema.String },
  ClickedToggle: { key: Schema.String },
  FailedToggle: { cardId: Schema.Number, key: Schema.String, done: Schema.Boolean, reason: Schema.String },

  ChangedRenameDraft: { title: Schema.String },
  SubmittedRename: {},
  FailedRename: { id: Schema.Number, previousTitle: Schema.String, reason: Schema.String },

  ClickedArchive: {},
  FailedArchive: {
    id: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: ColumnSchema,
    index: Schema.Number,
    reason: Schema.String
  }
})
type BoardMsg = typeof BoardMessage.Type

// ---- Commands ------------------------------------------------------------
// Every server call is a Command. A success that needs no change to the board
// ends in `Settled`; declines carry what is needed to put things back.

class LoadColumn extends Command.Service<LoadColumn>()("board/LoadColumn", {
  args: { column: ColumnSchema },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ column }) =>
    attempt(() => api.fetchCards(column)).pipe(Effect.match({
      onSuccess: (cards) => BoardMessage.LoadedColumn({ column, cards }),
      onFailure: (reason) => BoardMessage.FailedColumn({ column, reason })
    }))
  )
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: {
    id: Schema.Number,
    column: ColumnSchema,
    index: Schema.Number,
    fromColumn: ColumnSchema,
    fromIndex: Schema.Number
  },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, column, index, fromColumn, fromIndex }) =>
    attempt(() => api.moveCard(id, column, index)).pipe(Effect.match({
      onSuccess: () => BoardMessage.Settled(),
      onFailure: (reason) => BoardMessage.FailedMove({ id, fromColumn, fromIndex, reason })
    }))
  )
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { key: Schema.String, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ key, title }) =>
    attempt(() => api.addCard("todo", title)).pipe(Effect.match({
      onSuccess: (card) => BoardMessage.AcceptedAdd({ key, id: card.id }),
      onFailure: (reason) => BoardMessage.FailedAdd({ key, reason })
    }))
  )
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String, previousTitle: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, title, previousTitle }) =>
    attempt(() => api.renameCard(id, title)).pipe(Effect.match({
      onSuccess: () => BoardMessage.Settled(),
      onFailure: (reason) => BoardMessage.FailedRename({ id, previousTitle, reason })
    }))
  )
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: {
    id: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: ColumnSchema,
    index: Schema.Number
  },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, title, done, total, column, index }) =>
    attempt(() => api.archiveCard(id)).pipe(Effect.match({
      onSuccess: () => BoardMessage.Settled(),
      onFailure: (reason) => BoardMessage.FailedArchive({ id, title, done, total, column, index, reason })
    }))
  )
}

// Checklist loads are superseded by a later selection, so an older load is
// interrupted rather than left to answer.
class LoadChecklist extends Command.Service<LoadChecklist>()("board/LoadChecklist", {
  args: { cardId: Schema.Number },
  success: BoardMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ cardId }) =>
    attempt(() => api.fetchChecklist(cardId)).pipe(Effect.match({
      onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, items }),
      onFailure: (reason) => BoardMessage.FailedChecklist({ cardId, reason })
    }))
  )
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, key: Schema.String, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ cardId, key, itemId, done }) =>
    attempt(() => api.toggleItem(cardId, itemId, done)).pipe(Effect.match({
      onSuccess: () => BoardMessage.Settled(),
      onFailure: (reason) => BoardMessage.FailedToggle({ cardId, key, done, reason })
    }))
  )
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, key: Schema.String, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ cardId, key, text }) =>
    attempt(() => api.addItem(cardId, text)).pipe(Effect.match({
      onSuccess: (item) => BoardMessage.AcceptedAddItem({ cardId, key, id: item.id }),
      onFailure: (reason) => BoardMessage.FailedAddItem({ cardId, key, reason })
    }))
  )
}

// ---- Pure helpers on the Model --------------------------------------------

const LOADING_COLUMN: ColumnStateT = { status: "loading", error: null, cards: [] }
const LOADING_CHECKLIST: ChecklistT = { status: "loading", error: null, items: [] }
const CLEARED_DETAIL = { renameDraft: "", renameError: null, itemDraft: "", itemError: null } as const

type Loc = { readonly column: Column; readonly index: number }

const locate = (m: BoardModel, id: number): Loc | undefined => {
  for (const column of COLUMNS) {
    const index = m.columns[column].cards.findIndex((card) => card.id === id)
    if (index !== -1) return { column, index }
  }
  return undefined
}

const cardById = (m: BoardModel, id: number): CardRowT | undefined => {
  const loc = locate(m, id)
  return loc === undefined ? undefined : m.columns[loc.column].cards[loc.index]
}

const setColumn = (m: BoardModel, column: Column, state: ColumnStateT): BoardModel =>
  ({ ...m, columns: { ...m.columns, [column]: state } })

const mapCards = (
  m: BoardModel,
  column: Column,
  f: (cards: ReadonlyArray<CardRowT>) => ReadonlyArray<CardRowT>
): BoardModel => setColumn(m, column, { ...m.columns[column], cards: f(m.columns[column].cards) })

const updateCard = (m: BoardModel, id: number, f: (card: CardRowT) => CardRowT): BoardModel => {
  const loc = locate(m, id)
  return loc === undefined ? m : mapCards(m, loc.column, (cards) => cards.map((c) => (c.id === id ? f(c) : c)))
}

const insertAt = (cards: ReadonlyArray<CardRowT>, index: number, card: CardRowT): ReadonlyArray<CardRowT> => {
  const at = Math.max(0, Math.min(index, cards.length))
  return [...cards.slice(0, at), card, ...cards.slice(at)]
}

/** Takes the card out of wherever it is and puts it at `index` of `column`. */
const relocate = (m: BoardModel, id: number, column: Column, index: number): BoardModel => {
  const loc = locate(m, id)
  if (loc === undefined) return m
  const card = m.columns[loc.column].cards[loc.index]!
  const removed = mapCards(m, loc.column, (cards) => cards.filter((c) => c.id !== id))
  return mapCards(removed, column, (cards) => insertAt(cards, index, card))
}

type Plan = { readonly id: number; readonly from: Loc; readonly to: Column; readonly toIndex: number }

/** Where a move button sends a card, or undefined when the button has nowhere to go. */
const planMove = (m: BoardModel, id: number, dir: Dir): Plan | undefined => {
  const from = locate(m, id)
  if (from === undefined) return undefined
  const cards = m.columns[from.column].cards
  // A row still being added has no id on the server, so a swap with it has no server index.
  const neighbour = (index: number) => (index >= 0 && index < cards.length && cards[index]!.id !== null)
  if (dir === "up") return neighbour(from.index - 1) ? { id, from, to: from.column, toIndex: from.index - 1 } : undefined
  if (dir === "down") return neighbour(from.index + 1) ? { id, from, to: from.column, toIndex: from.index + 1 } : undefined
  const to: Column | undefined = dir === "left"
    ? (from.column === "done" ? "doing" : from.column === "doing" ? "todo" : undefined)
    : (from.column === "todo" ? "doing" : from.column === "doing" ? "done" : undefined)
  if (to === undefined) return undefined
  // Appended below the server's cards: pending adds sit at the bottom and are not on the server yet.
  const serverCards = m.columns[to].cards.filter((c) => c.id !== null).length
  return { id, from, to, toIndex: serverCards }
}

/** A side move needs its target loaded, and Doing below its limit. */
const canMove = (m: BoardModel, plan: Plan): boolean => {
  if (plan.to === plan.from.column) return true
  const target = m.columns[plan.to]
  return target.status === "ready" && (plan.to !== "doing" || target.cards.length < WIP_LIMIT)
}

const toCardRow = (card: { readonly id: number; readonly title: string; readonly done: number; readonly total: number }): CardRowT =>
  ({ key: `id:${card.id}`, id: card.id, title: card.title, done: card.done, total: card.total })

const toItemRow = (item: { readonly id: number; readonly text: string; readonly done: boolean }): ItemRowT =>
  ({ key: `id:${item.id}`, id: item.id, text: item.text, done: item.done })

const updateItem = (items: ReadonlyArray<ItemRowT>, key: string, f: (item: ItemRowT) => ItemRowT) =>
  items.map((item) => (item.key === key ? f(item) : item))

// ---- The component --------------------------------------------------------

const BoardPageComponent = Html.component({
  name: "BoardPage",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: ($) =>
    $.set({
      columns: { todo: LOADING_COLUMN, doing: LOADING_COLUMN, done: LOADING_COLUMN },
      moveError: null,
      addDraft: "",
      addError: null,
      archiveError: null,
      selected: null,
      ...CLEARED_DETAIL,
      checklist: LOADING_CHECKLIST,
      nextKey: 0
    }).run(
      LoadColumn.make({ column: "todo" }),
      LoadColumn.make({ column: "doing" }),
      LoadColumn.make({ column: "done" })
    ),

  update: {
    Settled: ($) => $.model,

    LoadedColumn: ($, { column, cards }) =>
      setColumn($.model, column, { status: "ready", error: null, cards: cards.map(toCardRow) }),

    FailedColumn: ($, { column, reason }) =>
      setColumn($.model, column, { status: "error", error: reason, cards: [] }),

    ClickedRetry: ($, { column }) =>
      $.set(setColumn($.model, column, LOADING_COLUMN)).run(LoadColumn.make({ column })),

    ClickedMove: ($, { id, dir }) => {
      const m = $.model
      const plan = planMove(m, id, dir)
      if (plan === undefined || !canMove(m, plan)) return m
      return $.set({ ...relocate(m, id, plan.to, plan.toIndex), moveError: null }).run(
        MoveCard.make({
          id,
          column: plan.to,
          index: plan.toIndex,
          fromColumn: plan.from.column,
          fromIndex: plan.from.index
        })
      )
    },

    FailedMove: ($, { id, fromColumn, fromIndex, reason }) =>
      $.set({ ...relocate($.model, id, fromColumn, fromIndex), moveError: `move error: ${reason}` }),

    ChangedAddDraft: ($, { title }) => $.set({ ...$.model, addDraft: title }),

    SubmittedAdd: ($) => {
      const m = $.model
      const title = m.addDraft.trim()
      if (title === "" || m.columns.todo.status !== "ready") return m
      const key = `new:${m.nextKey}`
      const row: CardRowT = { key, id: null, title, done: 0, total: 0 }
      return $.set({
        ...mapCards(m, "todo", (cards) => [...cards, row]),
        nextKey: m.nextKey + 1,
        addDraft: "",
        addError: null
      }).run(AddCard.make({ key, title }))
    },

    AcceptedAdd: ($, { key, id }) =>
      mapCards($.model, "todo", (cards) => cards.map((c) => (c.key === key ? { ...c, id } : c))),

    FailedAdd: ($, { key, reason }) =>
      $.set({
        ...mapCards($.model, "todo", (cards) => cards.filter((c) => c.key !== key)),
        addError: `add error: ${reason}`
      }),

    ClickedCard: ($, { id }) => {
      const m = $.model
      // Selecting the open card again only retries a checklist that failed.
      if (m.selected === id && m.checklist.status !== "error") return m
      return $.set({ ...m, ...CLEARED_DETAIL, selected: id, checklist: LOADING_CHECKLIST })
        .run(LoadChecklist.make({ cardId: id }))
    },

    LoadedChecklist: ($, { cardId, items }) => {
      const m = $.model
      if (m.selected !== cardId) return m
      return $.set({ ...m, checklist: { status: "ready", error: null, items: items.map(toItemRow) } })
    },

    FailedChecklist: ($, { cardId, reason }) => {
      const m = $.model
      if (m.selected !== cardId) return m
      return $.set({ ...m, checklist: { status: "error", error: reason, items: [] } })
    },

    ChangedItemDraft: ($, { text }) => $.set({ ...$.model, itemDraft: text }),

    SubmittedItem: ($) => {
      const m = $.model
      const text = m.itemDraft.trim()
      if (m.selected === null || m.checklist.status !== "ready" || text === "") return m
      const cardId = m.selected
      const key = `new:${m.nextKey}`
      const item: ItemRowT = { key, id: null, text, done: false }
      return $.set({
        ...updateCard(m, cardId, (c) => ({ ...c, total: c.total + 1 })),
        nextKey: m.nextKey + 1,
        itemDraft: "",
        itemError: null,
        checklist: { ...m.checklist, items: [...m.checklist.items, item] }
      }).run(AddItem.make({ cardId, key, text }))
    },

    AcceptedAddItem: ($, { cardId, key, id }) => {
      const m = $.model
      if (m.selected !== cardId) return m
      return $.set({ ...m, checklist: { ...m.checklist, items: updateItem(m.checklist.items, key, (i) => ({ ...i, id })) } })
    },

    FailedAddItem: ($, { cardId, key, reason }) => {
      const m = $.model
      const counted = updateCard(m, cardId, (c) => ({ ...c, total: c.total - 1 }))
      if (m.selected !== cardId) return $.set(counted)
      return $.set({
        ...counted,
        checklist: { ...m.checklist, items: m.checklist.items.filter((i) => i.key !== key) },
        itemError: `item error: ${reason}`
      })
    },

    ClickedToggle: ($, { key }) => {
      const m = $.model
      if (m.selected === null || m.checklist.status !== "ready") return m
      const item = m.checklist.items.find((i) => i.key === key)
      if (item === undefined || item.id === null) return m
      const cardId = m.selected
      const itemId = item.id
      const done = !item.done
      return $.set({
        ...updateCard(m, cardId, (c) => ({ ...c, done: c.done + (done ? 1 : -1) })),
        checklist: { ...m.checklist, items: updateItem(m.checklist.items, key, (i) => ({ ...i, done })) },
        itemError: null
      }).run(ToggleItem.make({ cardId, key, itemId, done }))
    },

    FailedToggle: ($, { cardId, key, done, reason }) => {
      const m = $.model
      const counted = updateCard(m, cardId, (c) => ({ ...c, done: c.done + (done ? -1 : 1) }))
      if (m.selected !== cardId) return $.set(counted)
      return $.set({
        ...counted,
        checklist: { ...m.checklist, items: updateItem(m.checklist.items, key, (i) => ({ ...i, done: !done })) },
        itemError: `item error: ${reason}`
      })
    },

    ChangedRenameDraft: ($, { title }) => $.set({ ...$.model, renameDraft: title }),

    SubmittedRename: ($) => {
      const m = $.model
      const title = m.renameDraft.trim()
      if (m.selected === null || title === "") return m
      const id = m.selected
      const card = cardById(m, id)
      if (card === undefined) return m
      return $.set({ ...updateCard(m, id, (c) => ({ ...c, title })), renameError: null }).run(
        RenameCard.make({ id, title, previousTitle: card.title })
      )
    },

    FailedRename: ($, { id, previousTitle, reason }) => {
      const m = $.model
      const reverted = updateCard(m, id, (c) => ({ ...c, title: previousTitle }))
      return $.set(m.selected === id ? { ...reverted, renameError: `rename error: ${reason}` } : reverted)
    },

    ClickedArchive: ($) => {
      const m = $.model
      if (m.selected === null) return m
      const id = m.selected
      const loc = locate(m, id)
      const card = cardById(m, id)
      if (loc === undefined || card === undefined) return m
      const removed = mapCards(m, loc.column, (cards) => cards.filter((c) => c.id !== id))
      return $.set({
        ...removed,
        selected: null,
        ...CLEARED_DETAIL,
        checklist: LOADING_CHECKLIST,
        archiveError: null
      }).run(ArchiveCard.make({
        id,
        title: card.title,
        done: card.done,
        total: card.total,
        column: loc.column,
        index: loc.index
      }))
    },

    FailedArchive: ($, { id, title, done, total, column, index, reason }) => {
      const m = $.model
      const back = locate(m, id) === undefined
        ? mapCards(m, column, (cards) => insertAt(cards, index, { key: `id:${id}`, id, title, done, total }))
        : m
      return $.set({ ...back, archiveError: `archive error: ${reason}` })
    }
  },

  view: (h, m) =>
    h.div.attrs({ "data-testid": "board" }).children(
      h.div.attrs({ style: "display:flex;gap:1rem;align-items:flex-start;flex-wrap:wrap" }).children(
        ...COLUMNS.map((column) => ColumnView(h, m, column))
      ),
      m.moveError !== null && h.p.attrs({ "data-testid": "move-error", role: "alert" }).children(m.moveError),
      m.archiveError !== null && h.p.attrs({ "data-testid": "archive-error", role: "alert" }).children(m.archiveError),
      DetailView(h, m)
    )
}).pipe(Component.provide(Layer.mergeAll(
  LoadColumn.layer,
  MoveCard.layer,
  AddCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  LoadChecklist.layer,
  ToggleItem.layer,
  AddItem.layer
)))

export const BoardPage = BoardPageComponent

// ---- Views ----------------------------------------------------------------

type H = Html.H<BoardMsg>

const ColumnView = (h: H, m: BoardModel, column: Column) => {
  const state = m.columns[column]
  const label = COLUMN_LABEL[column]
  const heading = state.status === "ready" ? `${label} (${state.cards.length})` : label
  return h.section.attrs({ "data-testid": `col-${column}`, style: "flex:1 1 14rem;min-width:14rem" }).children(
    h.h2.attrs({ "data-testid": `head-${column}` }).children(heading),
    state.status === "loading" && h.p.children("loading"),
    state.status === "error" && h.div.children(
      h.p.attrs({ role: "alert" }).children(`error: ${state.error}`),
      h.button.attrs({ "data-testid": `retry-${column}`, type: "button" })
        .on("click", BoardMessage.ClickedRetry({ column }))
        .children("Retry")
    ),
    h.ul.attrs({ style: "list-style:none;padding:0" }).children(
      state.cards.map((card) => CardView(h, m, card))
    ),
    column === "todo" && AddForm(h, m)
  )
}

const CardView = (h: H, m: BoardModel, card: CardRowT) => {
  const id = card.id
  const text = id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`
  const body = h.button.attrs({ "data-testid": "card", type: "button" }).disabled(id === null)
  return h.li.key(card.key).attrs({ style: "display:flex;gap:0.25rem;align-items:center;margin:0.25rem 0" }).children(
    id === null ? body.children(text) : body.on("click", BoardMessage.ClickedCard({ id })).children(text),
    id === null ? null : DIRS.map((dir) => MoveButton(h, m, id, dir))
  )
}

const MoveButton = (h: H, m: BoardModel, id: number, dir: Dir) => {
  const plan = planMove(m, id, dir)
  if (plan === undefined) return null
  return h.button.attrs({ "data-testid": dir, type: "button" })
    .disabled(!canMove(m, plan))
    .on("click", BoardMessage.ClickedMove({ id, dir }))
    .children(dir)
}

const AddForm = (h: H, m: BoardModel) =>
  h.form.attrs({ "data-testid": "add-form" }).on("submit", BoardMessage.SubmittedAdd()).children(
    h.input.attrs({ "data-testid": "new-card", "aria-label": "New card title", type: "text" })
      .value(m.addDraft)
      .on("input", ({ value }) => BoardMessage.ChangedAddDraft({ title: value })),
    h.button.attrs({ "data-testid": "add-card", type: "submit" })
      .disabled(m.columns.todo.status !== "ready")
      .children("Add card"),
    m.addError !== null && h.p.attrs({ "data-testid": "add-error", role: "alert" }).children(m.addError)
  )

const DetailView = (h: H, m: BoardModel) => {
  const id = m.selected
  const loc = id === null ? undefined : locate(m, id)
  const card = id === null ? undefined : cardById(m, id)
  if (id === null || loc === undefined || card === undefined) {
    return h.section.attrs({ "data-testid": "detail" }).children("select a card")
  }
  const checklist = m.checklist
  const doneCount = checklist.items.filter((i) => i.done).length
  return h.section.attrs({ "data-testid": "detail" }).children(
    h.h2.children(`#${id} ${card.title}`),
    h.p.children(`in ${COLUMN_LABEL[loc.column]}`),
    h.form.on("submit", BoardMessage.SubmittedRename()).children(
      h.input.attrs({ "data-testid": "title-input", "aria-label": "Card title", type: "text" })
        .value(m.renameDraft)
        .on("input", ({ value }) => BoardMessage.ChangedRenameDraft({ title: value })),
      h.button.attrs({ "data-testid": "rename", type: "submit" }).children("Rename")
    ),
    m.renameError !== null && h.p.attrs({ role: "alert" }).children(m.renameError),
    h.button.attrs({ "data-testid": "archive", type: "button" })
      .on("click", BoardMessage.ClickedArchive())
      .children("Archive"),
    h.section.attrs({ "data-testid": "checklist" }).children(
      checklist.status === "loading" && "loading checklist",
      checklist.status === "error" && `checklist error: ${checklist.error}`,
      checklist.status === "ready" && h.ul.attrs({ style: "list-style:none;padding:0" }).children(
        checklist.items.map((item) => ItemView(h, item))
      )
    ),
    checklist.status === "ready" && h.p.attrs({ "data-testid": "progress" }).children(`${doneCount}/${checklist.items.length} done`),
    h.form.on("submit", BoardMessage.SubmittedItem()).children(
      h.input.attrs({ "data-testid": "item-input", "aria-label": "New checklist item", type: "text" })
        .value(m.itemDraft)
        .on("input", ({ value }) => BoardMessage.ChangedItemDraft({ text: value })),
      h.button.attrs({ "data-testid": "add-item", type: "submit" })
        .disabled(checklist.status !== "ready")
        .children("Add item")
    ),
    m.itemError !== null && h.p.attrs({ role: "alert" }).children(m.itemError)
  )
}

const ItemView = (h: H, item: ItemRowT) =>
  h.li.key(item.key).attrs({ style: "display:flex;gap:0.25rem;align-items:center" }).children(
    h.span.attrs({ "data-testid": "item" }).children(
      `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`
    ),
    item.id === null
      ? null
      : h.button.attrs({ "data-testid": "toggle", type: "button" })
        .on("click", BoardMessage.ClickedToggle({ key: item.key }))
        .children("toggle")
  )
