import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem
} from "./api.js"
import type { Archived as ApiArchived, Card as ApiCard, Item as ApiItem } from "./api.js"

// ---------------------------------------------------------------- shared shapes

const COLUMNS = ["todo", "doing", "done"] as const
const Column = Schema.Literals(COLUMNS)
type Column = typeof Column.Type
const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

const DIRS = ["left", "right", "up", "down"] as const
const Dir = Schema.Literals(DIRS)
type Dir = typeof Dir.Type
const DIR_LABEL: Record<Dir, string> = { left: "←", right: "→", up: "↑", down: "↓" }

const WIP_LIMIT = 3

const Status = Schema.Literals(["loading", "ok", "failed"])

// A card on the board. `key` is local and never changes; `id` is null until the server answers an add.
const Card = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
type Card = typeof Card.Type

const Item = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
type Item = typeof Item.Type

const ColumnState = Schema.Struct({
  status: Status,
  error: Schema.NullOr(Schema.String),
  cards: Schema.Array(Card)
})
type ColumnState = typeof ColumnState.Type

const ChecklistState = Schema.Struct({
  status: Status,
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(Item)
})

const ArchivedRow = Schema.Struct({ key: Schema.String, id: Schema.Number, title: Schema.String })
type ArchivedRow = typeof ArchivedRow.Type

const BoardModel = Schema.Struct({
  todo: ColumnState,
  doing: ColumnState,
  done: ColumnState,
  selected: Schema.NullOr(Schema.String),
  checklist: ChecklistState,
  newCard: Schema.String,
  draftTitle: Schema.String,
  newItem: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  seq: Schema.Number
})
type Model = typeof BoardModel.Type

// ---------------------------------------------------------------- messages

const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { column: Column, cards: Schema.Array(Card) },
  FailedColumn: { column: Column, reason: Schema.String },
  ClickedRetry: { column: Column },

  ClickedCard: { key: Schema.String },
  ClickedMove: { key: Schema.String, dir: Dir },
  SucceededMove: {},
  FailedMove: { key: Schema.String, from: Column, fromIndex: Schema.Number, reason: Schema.String },

  UpdatedNewCard: { title: Schema.String },
  SubmittedNewCard: {},
  AddedCard: { key: Schema.String, id: Schema.Number },
  FailedAddCard: { key: Schema.String, reason: Schema.String },

  UpdatedDraftTitle: { title: Schema.String },
  SubmittedRename: {},
  SucceededRename: {},
  FailedRename: { key: Schema.String, previous: Schema.String, reason: Schema.String },

  ClickedArchive: {},
  SucceededArchive: {},
  FailedArchive: { card: Card, column: Column, index: Schema.Number, reason: Schema.String },

  LoadedChecklist: { key: Schema.String, items: Schema.Array(Item) },
  FailedChecklist: { key: Schema.String, reason: Schema.String },

  ClickedToggle: { key: Schema.String },
  SucceededToggle: {},
  FailedToggle: { cardKey: Schema.String, key: Schema.String, done: Schema.Boolean, reason: Schema.String },

  UpdatedNewItem: { text: Schema.String },
  SubmittedNewItem: {},
  AddedItem: { key: Schema.String, id: Schema.Number },
  FailedAddItem: { key: Schema.String, cardKey: Schema.String, reason: Schema.String }
})
type BoardMsg = typeof BoardMessage.Type

const ArchiveMessage = UiSchema.TaggedEnum({
  LoadedArchive: { rows: Schema.Array(ArchivedRow) },
  FailedLoadArchive: { reason: Schema.String },
  ClickedRestore: { key: Schema.String },
  SucceededRestore: {},
  FailedRestore: { row: ArchivedRow, index: Schema.Number, reason: Schema.String }
})
type ArchiveMsg = typeof ArchiveMessage.Type

const AppMessage = UiSchema.TaggedEnum({ ClickedTab: { page: Schema.Literals(["board", "archive"]) } })

// ---------------------------------------------------------------- helpers

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const call = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })

const toCard = (c: ApiCard): Card => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total })
const toItem = (i: ApiItem): Item => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done })

const insertAt = <A>(items: ReadonlyArray<A>, index: number, item: A): ReadonlyArray<A> =>
  [...items.slice(0, index), item, ...items.slice(index)]

const withColumn = (m: Model, column: Column, state: ColumnState): Model => {
  switch (column) {
    case "todo": return { ...m, todo: state }
    case "doing": return { ...m, doing: state }
    case "done": return { ...m, done: state }
  }
}
const withCards = (m: Model, column: Column, cards: ReadonlyArray<Card>): Model =>
  withColumn(m, column, { ...m[column], cards })

const findCard = (m: Model, key: string) => {
  for (const column of COLUMNS) {
    const index = m[column].cards.findIndex((c) => c.key === key)
    if (index >= 0) return { column, index, card: m[column].cards[index] }
  }
  return undefined
}

const mapCard = (m: Model, key: string, f: (card: Card) => Card): Model =>
  COLUMNS.reduce<Model>((acc, column) => withCards(acc, column, acc[column].cards.map((c) => (c.key === key ? f(c) : c))), m)

const dropCard = (m: Model, key: string): Model =>
  COLUMNS.reduce<Model>((acc, column) => withCards(acc, column, acc[column].cards.filter((c) => c.key !== key)), m)

const insertCardAt = (m: Model, column: Column, index: number, card: Card): Model =>
  withCards(m, column, insertAt(m[column].cards, index, card))

const neighbour = (column: Column, dir: "left" | "right"): Column | undefined => {
  const i = COLUMNS.indexOf(column) + (dir === "left" ? -1 : 1)
  return i < 0 || i >= COLUMNS.length ? undefined : COLUMNS[i]
}

// A column takes cards only once it has loaded, and Doing holds WIP_LIMIT cards.
const canEnter = (m: Model, to: Column): boolean =>
  m[to].status === "ok" && !(to === "doing" && m.doing.cards.length >= WIP_LIMIT)

type Plan = {
  readonly key: string
  readonly id: number
  readonly card: Card
  readonly from: Column
  readonly fromIndex: number
  readonly to: Column
  readonly index: number
}

// Where a move would put the card, or undefined when the move is blocked.
const planMove = (m: Model, key: string, dir: Dir): Plan | undefined => {
  const found = findCard(m, key)
  if (found === undefined) return undefined
  const { column, index, card } = found
  if (card.id === null) return undefined
  const id = card.id
  if (dir === "up" || dir === "down") {
    const to = dir === "up" ? index - 1 : index + 1
    if (to < 0 || to >= m[column].cards.length) return undefined
    return { key, id, card, from: column, fromIndex: index, to: column, index: to }
  }
  const target = neighbour(column, dir)
  if (target === undefined || !canEnter(m, target)) return undefined
  return { key, id, card, from: column, fromIndex: index, to: target, index: m[target].cards.length }
}

// ---------------------------------------------------------------- Commands

class LoadColumn extends Command.Service<LoadColumn>()("board/LoadColumn", {
  args: { column: Column },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ column }) =>
    call(() => fetchCards(column)).pipe(Effect.match({
      onSuccess: (cards) => BoardMessage.LoadedColumn({ column, cards: cards.map(toCard) }),
      onFailure: (reason) => BoardMessage.FailedColumn({ column, reason })
    }))
  )
}

class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { key: Schema.String, id: Schema.Number },
  success: BoardMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ key, id }) =>
    call(() => fetchChecklist(id)).pipe(Effect.match({
      onSuccess: (items) => BoardMessage.LoadedChecklist({ key, items: items.map(toItem) }),
      onFailure: (reason) => BoardMessage.FailedChecklist({ key, reason })
    }))
  )
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: {
    key: Schema.String,
    id: Schema.Number,
    to: Column,
    index: Schema.Number,
    from: Column,
    fromIndex: Schema.Number
  },
  success: BoardMessage,
  mode: "queue"
}) {
  static readonly layer = this.toLayer(({ key, id, to, index, from, fromIndex }) =>
    call(() => moveCard(id, to, index)).pipe(Effect.match({
      onSuccess: () => BoardMessage.SucceededMove(),
      onFailure: (reason) => BoardMessage.FailedMove({ key, from, fromIndex, reason })
    }))
  )
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { key: Schema.String, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ key, title }) =>
    call(() => addCard("todo", title)).pipe(Effect.match({
      onSuccess: (card) => BoardMessage.AddedCard({ key, id: card.id }),
      onFailure: (reason) => BoardMessage.FailedAddCard({ key, reason })
    }))
  )
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { key: Schema.String, id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["key"]
}) {
  static readonly layer = this.toLayer(({ key, id, title, previous }) =>
    call(() => renameCard(id, title)).pipe(Effect.match({
      onSuccess: () => BoardMessage.SucceededRename(),
      onFailure: (reason) => BoardMessage.FailedRename({ key, previous, reason })
    }))
  )
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { key: Schema.String, id: Schema.Number, card: Card, column: Column, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, card, column, index }) =>
    call(() => archiveCard(id)).pipe(Effect.match({
      onSuccess: () => BoardMessage.SucceededArchive(),
      onFailure: (reason) => BoardMessage.FailedArchive({ card, column, index, reason })
    }))
  )
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: {
    key: Schema.String,
    cardKey: Schema.String,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean
  },
  success: BoardMessage,
  mode: "queue",
  group: ["key"]
}) {
  static readonly layer = this.toLayer(({ key, cardKey, cardId, itemId, done }) =>
    call(() => toggleItem(cardId, itemId, done)).pipe(Effect.match({
      onSuccess: () => BoardMessage.SucceededToggle(),
      onFailure: (reason) => BoardMessage.FailedToggle({ cardKey, key, done, reason })
    }))
  )
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { key: Schema.String, cardKey: Schema.String, cardId: Schema.Number, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ key, cardKey, cardId, text }) =>
    call(() => addItem(cardId, text)).pipe(Effect.match({
      onSuccess: (item) => BoardMessage.AddedItem({ key, id: item.id }),
      onFailure: (reason) => BoardMessage.FailedAddItem({ key, cardKey, reason })
    }))
  )
}

class LoadArchive extends Command.Service<LoadArchive>()("archive/LoadArchive", {
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(() =>
    call(() => fetchArchived()).pipe(Effect.match({
      onSuccess: (cards: ReadonlyArray<ApiArchived>) =>
        ArchiveMessage.LoadedArchive({ rows: cards.map((c) => ({ key: `a${c.id}`, id: c.id, title: c.title })) }),
      onFailure: (reason) => ArchiveMessage.FailedLoadArchive({ reason })
    }))
  )
}

class RestoreCard extends Command.Service<RestoreCard>()("archive/RestoreCard", {
  args: { row: ArchivedRow, index: Schema.Number },
  success: ArchiveMessage
}) {
  static readonly layer = this.toLayer(({ row, index }) =>
    call(() => restoreCard(row.id)).pipe(Effect.match({
      onSuccess: () => ArchiveMessage.SucceededRestore(),
      onFailure: (reason) => ArchiveMessage.FailedRestore({ row, index, reason })
    }))
  )
}

// ---------------------------------------------------------------- Board page

const loadingColumn: ColumnState = { status: "loading", error: null, cards: [] }

const BoardInitial: Model = {
  todo: loadingColumn,
  doing: loadingColumn,
  done: loadingColumn,
  selected: null,
  checklist: { status: "ok", error: null, items: [] },
  newCard: "",
  draftTitle: "",
  newItem: "",
  moveError: null,
  addError: null,
  renameError: null,
  itemError: null,
  archiveError: null,
  seq: 0
}

const CardRow = (h: Html.H<BoardMsg>, m: Model, column: Column, card: Card, index: number) => {
  const count = m[column].cards.length
  const hidden = (dir: Dir): boolean => {
    if (card.id === null) return true
    if (dir === "left" || dir === "right") return neighbour(column, dir) === undefined
    return dir === "up" ? index === 0 : index === count - 1
  }
  const label = card.id === null
    ? `${card.title} (adding…)`
    : `#${card.id} ${card.title} · ${card.done}/${card.total}`
  return h.li.key(card.key).children(
    h.div.attr("data-testid", "card").on("click", BoardMessage.ClickedCard({ key: card.key })).children(label),
    ...DIRS.filter((dir) => !hidden(dir)).map((dir) =>
      h.button
        .attr("data-testid", dir)
        .attr("aria-label", `Move ${dir}`)
        .disabled(planMove(m, card.key, dir) === undefined)
        .on("click", BoardMessage.ClickedMove({ key: card.key, dir }))
        .children(DIR_LABEL[dir])
    )
  )
}

const ColumnView = (h: Html.H<BoardMsg>, m: Model, column: Column) => {
  const col = m[column]
  return h.section.attr("data-testid", `col-${column}`).children(
    h.h2.attr("data-testid", `head-${column}`).children(
      col.status === "ok" ? `${COLUMN_NAME[column]} (${col.cards.length})` : COLUMN_NAME[column]
    ),
    col.status === "loading" ? h.p.children("loading") : null,
    col.status === "failed"
      ? h.p.children(`error: ${col.error ?? ""}`)
      : null,
    col.status === "failed"
      ? h.button.attr("data-testid", `retry-${column}`).on("click", BoardMessage.ClickedRetry({ column })).children("Retry")
      : null,
    h.ul.children(col.cards.map((card, index) => CardRow(h, m, column, card, index))),
    column === "todo"
      ? h.form.on("submit", BoardMessage.SubmittedNewCard()).children(
        h.input
          .attr("data-testid", "new-card")
          .attr("aria-label", "New card title")
          .value(m.newCard)
          .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ title: value })),
        h.button.attr("data-testid", "add-card").children("Add card"),
        m.addError === null ? null : h.p.attr("data-testid", "add-error").children(`add error: ${m.addError}`)
      )
      : null
  )
}

const ItemRow = (h: Html.H<BoardMsg>, item: Item) =>
  h.li.key(item.key).children(
    h.span.attr("data-testid", "item").children(
      `[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`
    ),
    item.id === null
      ? null
      : h.button.attr("data-testid", "toggle").on("click", BoardMessage.ClickedToggle({ key: item.key })).children("Toggle")
  )

const ChecklistView = (h: Html.H<BoardMsg>, m: Model) => {
  const cl = m.checklist
  const done = cl.items.filter((i) => i.done).length
  return h.section.attr("data-testid", "checklist").children(
    cl.status === "loading" ? h.p.children("loading checklist") : null,
    cl.status === "failed" ? h.p.children(`checklist error: ${cl.error ?? ""}`) : null,
    cl.status === "ok" ? h.ul.children(cl.items.map((item) => ItemRow(h, item))) : null,
    cl.status === "ok" ? h.p.attr("data-testid", "progress").children(`${done}/${cl.items.length} done`) : null,
    cl.status === "ok"
      ? h.form.on("submit", BoardMessage.SubmittedNewItem()).children(
        h.input
          .attr("data-testid", "item-input")
          .attr("aria-label", "New checklist item")
          .value(m.newItem)
          .on("input", ({ value }) => BoardMessage.UpdatedNewItem({ text: value })),
        h.button.attr("data-testid", "add-item").children("Add item")
      )
      : null
  )
}

const DetailView = (h: Html.H<BoardMsg>, m: Model) => {
  const found = m.selected === null ? undefined : findCard(m, m.selected)
  if (found === undefined) {
    return h.section.attr("data-testid", "detail").children(h.p.children("select a card"))
  }
  const { card, column } = found
  return h.section.attr("data-testid", "detail").children(
    h.h2.children(`#${card.id ?? ""} ${card.title}`),
    h.p.children(`in ${COLUMN_NAME[column]}`),
    h.form.on("submit", BoardMessage.SubmittedRename()).children(
      h.input
        .attr("data-testid", "title-input")
        .attr("aria-label", "Card title")
        .value(m.draftTitle)
        .on("input", ({ value }) => BoardMessage.UpdatedDraftTitle({ title: value })),
      h.button.attr("data-testid", "rename").children("Rename")
    ),
    m.renameError === null ? null : h.p.attr("role", "alert").children(`rename error: ${m.renameError}`),
    h.button.attr("data-testid", "archive").on("click", BoardMessage.ClickedArchive()).children("Archive"),
    ChecklistView(h, m),
    m.itemError === null ? null : h.p.attr("role", "alert").children(`item error: ${m.itemError}`)
  )
}

export const Board = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: ($) =>
    $.set(BoardInitial).run(
      LoadColumn.make({ column: "todo" }),
      LoadColumn.make({ column: "doing" }),
      LoadColumn.make({ column: "done" })
    ),
  update: {
    LoadedColumn: ($, { column, cards }) => {
      // Keep the cards this page added that the list above does not hold yet.
      const serverIds = new Set(cards.map((c) => c.id))
      const local = $.model[column].cards.filter((c) => c.id === null || !serverIds.has(c.id))
      return $.set(withColumn($.model, column, { status: "ok", error: null, cards: [...cards, ...local] }))
    },
    FailedColumn: ($, { column, reason }) =>
      $.set(withColumn($.model, column, { ...$.model[column], status: "failed", error: reason })),
    ClickedRetry: ($, { column }) =>
      $.set(withColumn($.model, column, { ...$.model[column], status: "loading", error: null }))
        .run(LoadColumn.make({ column })),

    ClickedCard: ($, { key }) => {
      const m = $.model
      if (m.selected === key) return m
      const found = findCard(m, key)
      if (found === undefined || found.card.id === null) return m
      const id = found.card.id
      return $.set({
        ...m,
        selected: key,
        draftTitle: "",
        newItem: "",
        renameError: null,
        itemError: null,
        checklist: { status: "loading", error: null, items: [] }
      }).run(FetchChecklist.make({ key, id }))
    },

    ClickedMove: ($, { key, dir }) => {
      const plan = planMove($.model, key, dir)
      if (plan === undefined) return $.model
      const next = insertCardAt(dropCard($.model, key), plan.to, plan.index, plan.card)
      return $.set({ ...next, moveError: null }).run(
        MoveCard.make({ key, id: plan.id, to: plan.to, index: plan.index, from: plan.from, fromIndex: plan.fromIndex })
      )
    },
    SucceededMove: ($) => $.model,
    FailedMove: ($, { key, from, fromIndex, reason }) => {
      const found = findCard($.model, key)
      const back = found === undefined ? $.model : insertCardAt(dropCard($.model, key), from, fromIndex, found.card)
      return $.set({ ...back, moveError: reason })
    },

    UpdatedNewCard: ($, { title }) => $.set({ ...$.model, newCard: title }),
    SubmittedNewCard: ($) => {
      const m = $.model
      const title = m.newCard.trim()
      if (title === "" || m.todo.status === "failed") return m
      const key = `n${m.seq}`
      const card: Card = { key, id: null, title, done: 0, total: 0 }
      return $.set({
        ...withCards(m, "todo", [...m.todo.cards, card]),
        newCard: "",
        addError: null,
        seq: m.seq + 1
      }).run(AddCard.make({ key, title }))
    },
    AddedCard: ($, { key, id }) => $.set(mapCard($.model, key, (c) => ({ ...c, id }))),
    FailedAddCard: ($, { key, reason }) => $.set({ ...dropCard($.model, key), addError: reason }),

    UpdatedDraftTitle: ($, { title }) => $.set({ ...$.model, draftTitle: title }),
    SubmittedRename: ($) => {
      const m = $.model
      const key = m.selected
      const title = m.draftTitle.trim()
      if (key === null || title === "") return m
      const found = findCard(m, key)
      if (found === undefined || found.card.id === null) return m
      const id = found.card.id
      const previous = found.card.title
      return $.set({ ...mapCard(m, key, (c) => ({ ...c, title })), renameError: null })
        .run(RenameCard.make({ key, id, title, previous }))
    },
    SucceededRename: ($) => $.model,
    FailedRename: ($, { key, previous, reason }) => {
      const m = $.model
      return $.set({
        ...mapCard(m, key, (c) => ({ ...c, title: previous })),
        renameError: m.selected === key ? reason : m.renameError
      })
    },

    ClickedArchive: ($) => {
      const m = $.model
      const key = m.selected
      if (key === null) return m
      const found = findCard(m, key)
      if (found === undefined || found.card.id === null) return m
      const { card, column, index } = found
      const id = found.card.id
      return $.set({
        ...dropCard(m, key),
        selected: null,
        draftTitle: "",
        newItem: "",
        renameError: null,
        itemError: null,
        archiveError: null,
        checklist: { status: "ok", error: null, items: [] }
      }).run(ArchiveCard.make({ key, id, card, column, index }))
    },
    SucceededArchive: ($) => $.model,
    FailedArchive: ($, { card, column, index, reason }) =>
      $.set({ ...insertCardAt($.model, column, index, card), archiveError: reason }),

    LoadedChecklist: ($, { key, items }) =>
      $.model.selected !== key
        ? $.model
        : $.set({ ...$.model, checklist: { status: "ok", error: null, items } }),
    FailedChecklist: ($, { key, reason }) =>
      $.model.selected !== key
        ? $.model
        : $.set({ ...$.model, checklist: { status: "failed", error: reason, items: [] } }),

    ClickedToggle: ($, { key }) => {
      const m = $.model
      const cardKey = m.selected
      if (cardKey === null || m.checklist.status !== "ok") return m
      const item = m.checklist.items.find((i) => i.key === key)
      const found = findCard(m, cardKey)
      if (item === undefined || item.id === null || found === undefined || found.card.id === null) return m
      const itemId = item.id
      const cardId = found.card.id
      const done = !item.done
      const withCard = mapCard(m, cardKey, (c) => ({ ...c, done: c.done + (done ? 1 : -1) }))
      return $.set({
        ...withCard,
        checklist: {
          ...m.checklist,
          items: m.checklist.items.map((i) => (i.key === key ? { ...i, done } : i))
        },
        itemError: null
      }).run(ToggleItem.make({ key, cardKey, cardId, itemId, done }))
    },
    SucceededToggle: ($) => $.model,
    FailedToggle: ($, { cardKey, key, done, reason }) => {
      const m = $.model
      const withCard = mapCard(m, cardKey, (c) => ({ ...c, done: c.done + (done ? -1 : 1) }))
      const same = m.selected === cardKey
      return $.set({
        ...withCard,
        checklist: same
          ? { ...m.checklist, items: m.checklist.items.map((i) => (i.key === key ? { ...i, done: !done } : i)) }
          : m.checklist,
        itemError: same ? reason : m.itemError
      })
    },

    UpdatedNewItem: ($, { text }) => $.set({ ...$.model, newItem: text }),
    SubmittedNewItem: ($) => {
      const m = $.model
      const text = m.newItem.trim()
      const cardKey = m.selected
      if (text === "" || cardKey === null || m.checklist.status !== "ok") return m
      const found = findCard(m, cardKey)
      if (found === undefined || found.card.id === null) return m
      const cardId = found.card.id
      const key = `n${m.seq}`
      const item: Item = { key, id: null, text, done: false }
      const withCard = mapCard(m, cardKey, (c) => ({ ...c, total: c.total + 1 }))
      return $.set({
        ...withCard,
        checklist: { ...m.checklist, items: [...m.checklist.items, item] },
        newItem: "",
        itemError: null,
        seq: m.seq + 1
      }).run(AddItem.make({ key, cardKey, cardId, text }))
    },
    AddedItem: ($, { key, id }) =>
      $.set({
        ...$.model,
        checklist: {
          ...$.model.checklist,
          items: $.model.checklist.items.map((i) => (i.key === key ? { ...i, id } : i))
        }
      }),
    FailedAddItem: ($, { key, cardKey, reason }) => {
      const m = $.model
      const withCard = mapCard(m, cardKey, (c) => ({ ...c, total: c.total - 1 }))
      const same = m.selected === cardKey
      return $.set({
        ...withCard,
        checklist: same
          ? { ...m.checklist, items: m.checklist.items.filter((i) => i.key !== key) }
          : m.checklist,
        itemError: same ? reason : m.itemError
      })
    }
  },
  view: (h, model) =>
    h.main.children(
      h.div.attr("data-testid", "columns").children(
        ColumnView(h, model, "todo"),
        ColumnView(h, model, "doing"),
        ColumnView(h, model, "done")
      ),
      model.moveError === null ? null : h.p.attr("data-testid", "move-error").children(`move error: ${model.moveError}`),
      model.archiveError === null
        ? null
        : h.p.attr("data-testid", "archive-error").children(`archive error: ${model.archiveError}`),
      DetailView(h, model)
    )
}).pipe(
  Component.provide(Layer.mergeAll(
    LoadColumn.layer,
    FetchChecklist.layer,
    MoveCard.layer,
    AddCard.layer,
    RenameCard.layer,
    ArchiveCard.layer,
    ToggleItem.layer,
    AddItem.layer
  ))
)

// ---------------------------------------------------------------- Archive page

const ArchiveModel = Schema.Struct({
  status: Status,
  error: Schema.NullOr(Schema.String),
  rows: Schema.Array(ArchivedRow),
  restoreError: Schema.NullOr(Schema.String)
})

export const Archive = Html.component({
  name: "Archive",
  model: ArchiveModel,
  message: ArchiveMessage
}).make({
  init: ($) =>
    $.set({ status: "loading", error: null, rows: [], restoreError: null }).run(LoadArchive.make()),
  update: {
    LoadedArchive: ($, { rows }) => $.set({ ...$.model, status: "ok", error: null, rows }),
    FailedLoadArchive: ($, { reason }) => $.set({ ...$.model, status: "failed", error: reason }),
    ClickedRestore: ($, { key }) => {
      const index = $.model.rows.findIndex((r) => r.key === key)
      if (index < 0) return $.model
      const row = $.model.rows[index]
      return $.set({
        ...$.model,
        rows: $.model.rows.filter((r) => r.key !== key),
        restoreError: null
      }).run(RestoreCard.make({ row, index }))
    },
    SucceededRestore: ($) => $.model,
    FailedRestore: ($, { row, index, reason }) =>
      $.set({ ...$.model, rows: insertAt($.model.rows, index, row), restoreError: reason })
  },
  view: (h, model) =>
    h.section.attr("data-testid", "archived").children(
      model.status === "loading" ? h.p.children("loading archive") : null,
      model.status === "failed" ? h.p.children(`archive error: ${model.error ?? ""}`) : null,
      model.status === "ok"
        ? h.ul.children(model.rows.map((row) =>
          h.li.key(row.key).children(
            h.span.attr("data-testid", "archived-card").children(`#${row.id} ${row.title}`),
            h.button.attr("data-testid", "restore").on("click", ArchiveMessage.ClickedRestore({ key: row.key })).children("Restore")
          )
        ))
        : null,
      model.restoreError === null ? null : h.p.attr("data-testid", "restore-error").children(`restore error: ${model.restoreError}`)
    )
}).pipe(Component.provide(Layer.mergeAll(LoadArchive.layer, RestoreCard.layer)))

// ---------------------------------------------------------------- App

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ page: Schema.Literals(["board", "archive"]) }),
  message: AppMessage
}).make({
  init: () => ({ page: "board" as const }),
  update: {
    ClickedTab: ($, { page }) => $.set({ page })
  },
  view: (h, model) =>
    h.div.children(
      h.nav.children(
        h.button.attr("data-testid", "tab-board").on("click", AppMessage.ClickedTab({ page: "board" })).children("Board"),
        h.button.attr("data-testid", "tab-archive").on("click", AppMessage.ClickedTab({ page: "archive" })).children("Archive")
      ),
      model.page === "board" ? Board(h, {}) : Archive(h, {})
    )
})
