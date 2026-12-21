import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi, CardData, ColumnName, ItemData } from "./BoardApi.ts"

const Direction = Schema.Literals(["left", "right", "up", "down"])
const LoadState = Schema.Literals(["loading", "loaded", "failed"])

// Facts about the board: what the server answered and what the user did.
const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { column: ColumnName, cards: Schema.Array(CardData) },
  FailedLoadColumn: { column: ColumnName, reason: Schema.String },
  ClickedRetry: { column: ColumnName },
  ClickedMove: { id: Schema.Number, direction: Direction },
  SucceededMoveCard: {},
  FailedMoveCard: { id: Schema.Number, fromColumn: ColumnName, fromIndex: Schema.Number, reason: Schema.String },
  ClickedCard: { id: Schema.Number },
  UpdatedNewCard: { title: Schema.String },
  SubmittedNewCard: {},
  SucceededAddCard: { key: Schema.String, id: Schema.Number },
  FailedAddCard: { key: Schema.String, reason: Schema.String },
  UpdatedTitleInput: { title: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: {},
  FailedRenameCard: { id: Schema.Number, previousTitle: Schema.String, reason: Schema.String },
  ClickedArchive: {},
  SucceededArchiveCard: {},
  FailedArchiveCard: {
    id: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: ColumnName,
    index: Schema.Number,
    reason: Schema.String
  },
  LoadedChecklist: { cardId: Schema.Number, items: Schema.Array(ItemData) },
  FailedLoadChecklist: { cardId: Schema.Number, reason: Schema.String },
  UpdatedItemInput: { text: Schema.String },
  SubmittedItem: {},
  ClickedToggle: { itemId: Schema.Number },
  SucceededToggleItem: {},
  FailedToggleItem: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, reason: Schema.String },
  SucceededAddItem: { cardId: Schema.Number, key: Schema.String, id: Schema.Number },
  FailedAddItem: { cardId: Schema.Number, key: Schema.String, reason: Schema.String }
})
type BoardMsg = typeof BoardMessage.Type

// I/O. Queued runs of one card's writes keep the server's order. Loads of a
// column switch, so a retry supersedes a load still in the air.
class LoadColumn extends Command.Service<LoadColumn>()("sprint/LoadColumn", {
  args: { column: ColumnName },
  success: BoardMessage,
  mode: "switch",
  group: ["column"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ column }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardMessage.LoadedColumn({ column, cards }),
        onFailure: (reason) => BoardMessage.FailedLoadColumn({ column, reason })
      }))
  }))
}

class MoveCard extends Command.Service<MoveCard>()("sprint/MoveCard", {
  args: {
    id: Schema.Number,
    column: ColumnName,
    index: Schema.Number,
    fromColumn: ColumnName,
    fromIndex: Schema.Number
  },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id, column, index, fromColumn, fromIndex }) =>
      api.moveCard(id, column, index).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededMoveCard(),
        onFailure: (reason) => BoardMessage.FailedMoveCard({ id, fromColumn, fromIndex, reason })
      }))
  }))
}

class AddCard extends Command.Service<AddCard>()("sprint/AddCard", {
  args: { key: Schema.String, title: Schema.String },
  success: BoardMessage,
  mode: "queue"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ key, title }) =>
      api.addCard("todo", title).pipe(Effect.match({
        onSuccess: ({ id }) => BoardMessage.SucceededAddCard({ key, id }),
        onFailure: (reason) => BoardMessage.FailedAddCard({ key, reason })
      }))
  }))
}

class RenameCard extends Command.Service<RenameCard>()("sprint/RenameCard", {
  args: { id: Schema.Number, title: Schema.String, previousTitle: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id, title, previousTitle }) =>
      api.renameCard(id, title).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededRenameCard(),
        onFailure: (reason) => BoardMessage.FailedRenameCard({ id, previousTitle, reason })
      }))
  }))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("sprint/ArchiveCard", {
  args: {
    id: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    column: ColumnName,
    index: Schema.Number
  },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ id, title, done, total, column, index }) =>
      api.archiveCard(id).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededArchiveCard(),
        onFailure: (reason) => BoardMessage.FailedArchiveCard({ id, title, done, total, column, index, reason })
      }))
  }))
}

class LoadChecklist extends Command.Service<LoadChecklist>()("sprint/LoadChecklist", {
  args: { cardId: Schema.Number },
  success: BoardMessage,
  mode: "switch",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, items }),
        onFailure: (reason) => BoardMessage.FailedLoadChecklist({ cardId, reason })
      }))
  }))
}

class ToggleItem extends Command.Service<ToggleItem>()("sprint/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage,
  mode: "queue",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, itemId, done }) =>
      api.toggleItem(cardId, itemId, done).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededToggleItem(),
        onFailure: (reason) => BoardMessage.FailedToggleItem({ cardId, itemId, done, reason })
      }))
  }))
}

class AddItem extends Command.Service<AddItem>()("sprint/AddItem", {
  args: { cardId: Schema.Number, key: Schema.String, text: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, key, text }) =>
      api.addItem(cardId, text).pipe(Effect.match({
        onSuccess: ({ id }) => BoardMessage.SucceededAddItem({ cardId, key, id }),
        onFailure: (reason) => BoardMessage.FailedAddItem({ cardId, key, reason })
      }))
  }))
}

// The Model: what the page shows. Server data is kept here only as the
// board the user sees, with local moves, adds and edits laid over it.
const CardView = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
const ColumnView = Schema.Struct({
  state: LoadState,
  reason: Schema.NullOr(Schema.String),
  cards: Schema.Array(CardView)
})
const ItemView = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
const ChecklistView = Schema.Struct({
  cardId: Schema.Number,
  state: LoadState,
  reason: Schema.NullOr(Schema.String),
  items: Schema.Array(ItemView)
})
const BoardModel = Schema.Struct({
  todo: ColumnView,
  doing: ColumnView,
  done: ColumnView,
  seq: Schema.Number,
  selectedId: Schema.NullOr(Schema.Number),
  checklist: Schema.NullOr(ChecklistView),
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String)
})
type Model = typeof BoardModel.Type
type CardRow = typeof CardView.Type
type ColumnRow = typeof ColumnView.Type
type ItemRow = typeof ItemView.Type
type ChecklistRow = typeof ChecklistView.Type
type Locus = { readonly column: ColumnName; readonly index: number; readonly card: CardRow }

const COLUMNS: ReadonlyArray<ColumnName> = ["todo", "doing", "done"]
const LABEL: Record<ColumnName, string> = { todo: "To do", doing: "Doing", done: "Done" }
const WIP_LIMIT = 3

const cardRow = (card: CardData): CardRow => ({
  key: `c${card.id}`,
  id: card.id,
  title: card.title,
  done: card.done,
  total: card.total
})
const itemRow = (item: ItemData): ItemRow => ({
  key: `i${item.id}`,
  id: item.id,
  text: item.text,
  done: item.done
})

const setColumn = (m: Model, column: ColumnName, col: ColumnRow): Model =>
  column === "todo" ? { ...m, todo: col } : column === "doing" ? { ...m, doing: col } : { ...m, done: col }

const locate = (m: Model, id: number): Locus | undefined => {
  for (const column of COLUMNS) {
    const index = m[column].cards.findIndex((card) => card.id === id)
    if (index >= 0) return { column, index, card: m[column].cards[index] as CardRow }
  }
  return undefined
}

const withoutCard = (m: Model, id: number): Model => {
  const hit = locate(m, id)
  if (hit === undefined) return m
  return setColumn(m, hit.column, { ...m[hit.column], cards: m[hit.column].cards.filter((card) => card.id !== id) })
}

const insertCard = (m: Model, column: ColumnName, index: number, card: CardRow): Model => {
  const cards = [...m[column].cards]
  cards.splice(Math.max(0, Math.min(index, cards.length)), 0, card)
  return setColumn(m, column, { ...m[column], cards })
}

const patchCard = (m: Model, id: number, f: (card: CardRow) => CardRow): Model => {
  const hit = locate(m, id)
  if (hit === undefined) return m
  return setColumn(m, hit.column, {
    ...m[hit.column],
    cards: m[hit.column].cards.map((card) => (card.id === id ? f(card) : card))
  })
}

const neighbour = (column: ColumnName, step: 1 | -1): ColumnName | undefined => COLUMNS[COLUMNS.indexOf(column) + step]

// A card can enter a column only when that column is on screen, and Doing
// holds at most WIP_LIMIT cards, counting moves the server hasn't answered.
const canEnter = (m: Model, column: ColumnName): boolean =>
  m[column].state === "loaded" && (column !== "doing" || m.doing.cards.length < WIP_LIMIT)

const checklistOf = (m: Model, cardId: number): ChecklistRow | undefined =>
  m.checklist !== null && m.checklist.cardId === cardId ? m.checklist : undefined

const initial: Model = {
  todo: { state: "loading", reason: null, cards: [] },
  doing: { state: "loading", reason: null, cards: [] },
  done: { state: "loading", reason: null, cards: [] },
  seq: 0,
  selectedId: null,
  checklist: null,
  newCard: "",
  titleInput: "",
  itemInput: "",
  moveError: null,
  addError: null,
  renameError: null,
  itemError: null,
  archiveError: null
}

const BoardPageNoDeps = Html.component({
  name: "BoardPage",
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
    LoadedColumn: ($, { column, cards }) =>
      setColumn($.model, column, { state: "loaded", reason: null, cards: cards.map(cardRow) }),
    FailedLoadColumn: ($, { column, reason }) =>
      setColumn($.model, column, { state: "failed", reason, cards: [] }),
    ClickedRetry: ($, { column }) =>
      $.set(setColumn($.model, column, { state: "loading", reason: null, cards: [] }))
        .run(LoadColumn.make({ column })),

    ClickedMove: ($, { id, direction }) => {
      const m = $.model
      const hit = locate(m, id)
      if (hit === undefined) return m
      let target: ColumnName = hit.column
      let toIndex: number
      if (direction === "up" || direction === "down") {
        toIndex = direction === "up" ? hit.index - 1 : hit.index + 1
        if (toIndex < 0 || toIndex >= m[hit.column].cards.length) return m
      } else {
        const next = neighbour(hit.column, direction === "right" ? 1 : -1)
        if (next === undefined || !canEnter(m, next)) return m
        target = next
        toIndex = m[next].cards.length
      }
      const moved: Model = { ...insertCard(withoutCard(m, id), target, toIndex, hit.card), moveError: null }
      return $.set(moved).run(MoveCard.make({
        id,
        column: target,
        index: toIndex,
        fromColumn: hit.column,
        fromIndex: hit.index
      }))
    },
    SucceededMoveCard: ($) => $.model,
    FailedMoveCard: ($, { id, fromColumn, fromIndex, reason }) => {
      const m = $.model
      const hit = locate(m, id)
      if (hit === undefined) return { ...m, moveError: `move error: ${reason}` }
      return { ...insertCard(withoutCard(m, id), fromColumn, fromIndex, hit.card), moveError: `move error: ${reason}` }
    },

    ClickedCard: ($, { id }) => {
      const m = $.model
      // Re-clicking the selected card keeps it, unless its checklist failed to load.
      if (m.selectedId === id && m.checklist?.state !== "failed") return m
      return $.set({
        ...m,
        selectedId: id,
        checklist: { cardId: id, state: "loading", reason: null, items: [] },
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null
      }).run(LoadChecklist.make({ cardId: id }))
    },

    UpdatedNewCard: ($, { title }) => $.evolve({ newCard: title }),
    SubmittedNewCard: ($) => {
      const m = $.model
      const title = m.newCard.trim()
      if (title === "" || m.todo.state !== "loaded") return m
      const key = `n${m.seq}`
      const next: Model = {
        ...insertCard(m, "todo", m.todo.cards.length, { key, id: null, title, done: 0, total: 0 }),
        newCard: "",
        addError: null,
        seq: m.seq + 1
      }
      return $.set(next).run(AddCard.make({ key, title }))
    },
    SucceededAddCard: ($, { key, id }) => {
      const m = $.model
      return setColumn(m, "todo", {
        ...m.todo,
        cards: m.todo.cards.map((card) => (card.key === key ? { ...card, id } : card))
      })
    },
    FailedAddCard: ($, { key, reason }) => {
      const m = $.model
      return {
        ...setColumn(m, "todo", { ...m.todo, cards: m.todo.cards.filter((card) => card.key !== key) }),
        addError: `add error: ${reason}`
      }
    },

    UpdatedTitleInput: ($, { title }) => $.evolve({ titleInput: title }),
    ClickedRename: ($) => {
      const m = $.model
      const title = m.titleInput.trim()
      if (m.selectedId === null || title === "") return m
      const hit = locate(m, m.selectedId)
      if (hit === undefined) return m
      const next: Model = {
        ...patchCard(m, m.selectedId, (card) => ({ ...card, title })),
        renameError: null
      }
      return $.set(next).run(RenameCard.make({ id: m.selectedId, title, previousTitle: hit.card.title }))
    },
    SucceededRenameCard: ($) => $.model,
    FailedRenameCard: ($, { id, previousTitle, reason }) => ({
      ...patchCard($.model, id, (card) => ({ ...card, title: previousTitle })),
      renameError: `rename error: ${reason}`
    }),

    ClickedArchive: ($) => {
      const m = $.model
      if (m.selectedId === null) return m
      const hit = locate(m, m.selectedId)
      if (hit === undefined) return m
      const card = hit.card
      const id = card.id
      if (id === null) return m
      const next: Model = {
        ...withoutCard(m, id),
        selectedId: null,
        checklist: null,
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null,
        archiveError: null
      }
      return $.set(next).run(ArchiveCard.make({
        id,
        title: card.title,
        done: card.done,
        total: card.total,
        column: hit.column,
        index: hit.index
      }))
    },
    SucceededArchiveCard: ($) => $.model,
    FailedArchiveCard: ($, { id, title, done, total, column, index, reason }) => {
      const m = $.model
      const back = locate(m, id) === undefined
        ? insertCard(m, column, index, { key: `c${id}`, id, title, done, total })
        : m
      return { ...back, archiveError: `archive error: ${reason}` }
    },

    LoadedChecklist: ($, { cardId, items }) => {
      const m = $.model
      const list = checklistOf(m, cardId)
      if (list === undefined || list.state !== "loading") return m
      return { ...m, checklist: { cardId, state: "loaded", reason: null, items: items.map(itemRow) } }
    },
    FailedLoadChecklist: ($, { cardId, reason }) => {
      const m = $.model
      const list = checklistOf(m, cardId)
      if (list === undefined || list.state !== "loading") return m
      return { ...m, checklist: { ...list, state: "failed", reason } }
    },

    UpdatedItemInput: ($, { text }) => $.evolve({ itemInput: text }),
    SubmittedItem: ($) => {
      const m = $.model
      const list = m.checklist
      const text = m.itemInput.trim()
      if (list === null || list.state !== "loaded" || text === "") return m
      const key = `p${m.seq}`
      const next: Model = {
        ...patchCard(m, list.cardId, (card) => ({ ...card, total: card.total + 1 })),
        checklist: { ...list, items: [...list.items, { key, id: null, text, done: false }] },
        itemInput: "",
        itemError: null,
        seq: m.seq + 1
      }
      return $.set(next).run(AddItem.make({ cardId: list.cardId, key, text }))
    },
    SucceededAddItem: ($, { cardId, key, id }) => {
      const m = $.model
      const list = checklistOf(m, cardId)
      if (list === undefined) return m
      return {
        ...m,
        checklist: { ...list, items: list.items.map((item) => (item.key === key ? { ...item, id } : item)) }
      }
    },
    FailedAddItem: ($, { cardId, key, reason }) => {
      const m = $.model
      const list = checklistOf(m, cardId)
      const without = list === undefined
        ? m
        : { ...m, checklist: { ...list, items: list.items.filter((item) => item.key !== key) } }
      return { ...patchCard(without, cardId, (card) => ({ ...card, total: card.total - 1 })), itemError: `item error: ${reason}` }
    },

    ClickedToggle: ($, { itemId }) => {
      const m = $.model
      const list = m.checklist
      if (list === null || list.state !== "loaded") return m
      const item = list.items.find((row) => row.id === itemId)
      if (item === undefined || item.id === null) return m
      const done = !item.done
      const next: Model = {
        ...patchCard(m, list.cardId, (card) => ({ ...card, done: card.done + (done ? 1 : -1) })),
        checklist: { ...list, items: list.items.map((row) => (row.id === itemId ? { ...row, done } : row)) },
        itemError: null
      }
      return $.set(next).run(ToggleItem.make({ cardId: list.cardId, itemId, done }))
    },
    SucceededToggleItem: ($) => $.model,
    FailedToggleItem: ($, { cardId, itemId, done, reason }) => {
      const m = $.model
      const list = checklistOf(m, cardId)
      const restored = list === undefined
        ? m
        : { ...m, checklist: { ...list, items: list.items.map((row) => (row.id === itemId ? { ...row, done: !done } : row)) } }
      return {
        ...patchCard(restored, cardId, (card) => ({ ...card, done: card.done + (done ? -1 : 1) })),
        itemError: `item error: ${reason}`
      }
    }
  },
  view: (h, m) =>
    h.div.children(
      m.moveError !== null && h.p.attr("data-testid", "move-error").attr("role", "alert").children(m.moveError),
      m.archiveError !== null && h.p.attr("data-testid", "archive-error").attr("role", "alert").children(m.archiveError),
      h.div.children(
        columnView(h, m, "todo"),
        columnView(h, m, "doing"),
        columnView(h, m, "done")
      ),
      detailView(h, m)
    )
})

type H = Html.H<BoardMsg>

const columnView = (h: H, m: Model, column: ColumnName) => {
  const col = m[column]
  const count = col.state === "loaded" ? ` (${col.cards.length})` : ""
  return h.section.attr("data-testid", `col-${column}`).children(
    h.h2.attr("data-testid", `head-${column}`).children(`${LABEL[column]}${count}`),
    col.state === "loading" && h.p.children("loading"),
    col.state === "failed" && h.p.attr("role", "alert").children(`error: ${col.reason ?? ""}`),
    col.state === "failed" && h.button.attr("data-testid", `retry-${column}`)
      .on("click", BoardMessage.ClickedRetry({ column })).children("retry"),
    col.state === "loaded" && h.ul.children(col.cards.map((card, index) => cardView(h, m, column, index, card))),
    column === "todo" && addCardForm(h, m, col.state === "loaded")
  )
}

const cardView = (h: H, m: Model, column: ColumnName, index: number, card: CardRow) =>
  card.id === null
    ? h.li.key(card.key).children(
      h.span.attr("data-testid", "card").children(`${card.title} (adding…)`)
    )
    : h.li.key(card.key).children(
      h.button.attr("data-testid", "card")
        .on("click", BoardMessage.ClickedCard({ id: card.id }))
        .children(`#${card.id} ${card.title} · ${card.done}/${card.total}`),
      moveButtons(h, m, card.id, column, index)
    )

const moveButtons = (h: H, m: Model, id: number, column: ColumnName, index: number) => {
  const left = neighbour(column, -1)
  const right = neighbour(column, 1)
  const last = m[column].cards.length - 1
  return [
    left !== undefined && h.button.attr("data-testid", "left").disabled(!canEnter(m, left))
      .on("click", BoardMessage.ClickedMove({ id, direction: "left" })).children("left"),
    right !== undefined && h.button.attr("data-testid", "right").disabled(!canEnter(m, right))
      .on("click", BoardMessage.ClickedMove({ id, direction: "right" })).children("right"),
    index > 0 && h.button.attr("data-testid", "up")
      .on("click", BoardMessage.ClickedMove({ id, direction: "up" })).children("up"),
    index < last && h.button.attr("data-testid", "down")
      .on("click", BoardMessage.ClickedMove({ id, direction: "down" })).children("down")
  ]
}

const addCardForm = (h: H, m: Model, ready: boolean) =>
  h.form.on("submit", BoardMessage.SubmittedNewCard()).children(
    h.input.attrs({ type: "text", "aria-label": "New card title", "data-testid": "new-card" })
      .value(m.newCard)
      .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ title: value })),
    h.button.attrs({ type: "submit", "data-testid": "add-card" })
      .disabled(!ready || m.newCard.trim() === "")
      .children("Add card"),
    m.addError !== null && h.p.attr("data-testid", "add-error").attr("role", "alert").children(m.addError)
  )

const detailView = (h: H, m: Model) => {
  const hit = m.selectedId === null ? undefined : locate(m, m.selectedId)
  if (hit === undefined) return h.section.attr("data-testid", "detail").children("select a card")
  const card = hit.card
  const list = checklistOf(m, card.id ?? -1)
  return h.section.attr("data-testid", "detail").children(
    h.h2.children(`#${card.id} ${card.title}`),
    h.p.children(`in ${LABEL[hit.column]}`),
    h.form.on("submit", BoardMessage.ClickedRename()).children(
      h.input.attrs({ type: "text", "aria-label": "Card title", "data-testid": "title-input" })
        .value(m.titleInput)
        .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ title: value })),
      h.button.attrs({ type: "submit", "data-testid": "rename" }).children("rename")
    ),
    m.renameError !== null && h.p.attr("role", "alert").children(m.renameError),
    h.button.attr("data-testid", "archive").on("click", BoardMessage.ClickedArchive()).children("archive"),
    list !== undefined && checklistView(h, list),
    h.form.on("submit", BoardMessage.SubmittedItem()).children(
      h.input.attrs({ type: "text", "aria-label": "New checklist item", "data-testid": "item-input" })
        .value(m.itemInput)
        .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ text: value })),
      h.button.attrs({ type: "submit", "data-testid": "add-item" })
        .disabled(list === undefined || list.state !== "loaded" || m.itemInput.trim() === "")
        .children("add item")
    ),
    m.itemError !== null && h.p.attr("role", "alert").children(m.itemError)
  )
}

const checklistView = (h: H, list: ChecklistRow) =>
  h.section.attr("data-testid", "checklist").children(
    list.state === "loading" && h.p.children("loading checklist"),
    list.state === "failed" && h.p.attr("role", "alert").children(`checklist error: ${list.reason ?? ""}`),
    list.state === "loaded" && h.ul.children(list.items.map((item) => itemView(h, item))),
    list.state === "loaded" && h.p.attr("data-testid", "progress").children(
      `${list.items.filter((item) => item.done).length}/${list.items.length} done`
    )
  )

const itemView = (h: H, item: ItemRow) =>
  h.li.key(item.key).children(
    h.span.attr("data-testid", "item").children(
      `[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`
    ),
    item.id !== null && h.button.attr("data-testid", "toggle")
      .on("click", BoardMessage.ClickedToggle({ itemId: item.id })).children("toggle")
  )

const BoardPageDef = BoardPageNoDeps
export const BoardPage = BoardPageDef.pipe(
  Component.provide(
    Layer.mergeAll(
      LoadColumn.layer,
      MoveCard.layer,
      AddCard.layer,
      RenameCard.layer,
      ArchiveCard.layer,
      LoadChecklist.layer,
      ToggleItem.layer,
      AddItem.layer
    ).pipe(Layer.provide(BoardApi.layer))
  )
)
