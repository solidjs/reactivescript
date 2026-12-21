import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem
} from "./api.js"
import { call, insertAt, removeAt, Status } from "./shared"

export const ColumnName = Schema.Literals(["todo", "doing", "done"])
export type ColumnName = typeof ColumnName.Type
const NAMES: ReadonlyArray<ColumnName> = ["todo", "doing", "done"]
const LABEL: Record<ColumnName, string> = { todo: "To do", doing: "Doing", done: "Done" }
const WIP_LIMIT = 3

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type

const Card = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
type Card = typeof Card.Type

const ServerCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})

const ColumnState = Schema.Struct({
  name: ColumnName,
  status: Status,
  error: Schema.NullOr(Schema.String),
  attempt: Schema.Number,
  cards: Schema.Array(Card)
})
type ColumnState = typeof ColumnState.Type

const Item = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
type Item = typeof Item.Type

const Checklist = Schema.Struct({
  status: Status,
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(Item)
})

const ServerItem = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean
})

const BoardModel = Schema.Struct({
  columns: Schema.Array(ColumnState),
  nextKey: Schema.Number,
  selectedId: Schema.NullOr(Schema.Number),
  titleDraft: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  newCardDraft: Schema.String,
  addError: Schema.NullOr(Schema.String),
  moveError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  checklist: Checklist,
  itemDraft: Schema.String,
  itemError: Schema.NullOr(Schema.String)
})
type BoardModel = typeof BoardModel.Type

const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { name: ColumnName, attempt: Schema.Number, cards: Schema.Array(ServerCard) },
  FailedColumn: { name: ColumnName, attempt: Schema.Number, reason: Schema.String },
  ClickedRetry: { name: ColumnName },
  ClickedCard: { id: Schema.Number },
  UpdatedTitleDraft: { title: Schema.String },
  ClickedRename: {},
  AcceptedRename: {},
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedArchive: {},
  AcceptedArchive: {},
  FailedArchive: { card: Card, column: ColumnName, index: Schema.Number, reason: Schema.String },
  ClickedMove: { id: Schema.Number, direction: Direction },
  AcceptedMove: {},
  FailedMove: { id: Schema.Number, column: ColumnName, index: Schema.Number, reason: Schema.String },
  UpdatedNewCard: { title: Schema.String },
  ClickedAddCard: {},
  AcceptedAddCard: { key: Schema.String, id: Schema.Number },
  FailedAddCard: { key: Schema.String, reason: Schema.String },
  LoadedChecklist: { cardId: Schema.Number, items: Schema.Array(ServerItem) },
  FailedChecklist: { cardId: Schema.Number, reason: Schema.String },
  ClickedToggle: { itemId: Schema.Number },
  AcceptedToggle: {},
  FailedToggle: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, reason: Schema.String },
  UpdatedItemDraft: { text: Schema.String },
  ClickedAddItem: {},
  AcceptedAddItem: { cardId: Schema.Number, key: Schema.String, id: Schema.Number },
  FailedAddItem: { cardId: Schema.Number, key: Schema.String, reason: Schema.String }
})

// Commands. Each body turns the API's answer into one of this board's messages.
// Rollback data travels in the args, so a declined write can put things back.

export class LoadChecklist extends Command.Service<LoadChecklist>()("board/LoadChecklist", {
  args: { cardId: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ cardId }) =>
    call(() => fetchChecklist(cardId)).pipe(Effect.match({
      onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, items }),
      onFailure: (reason) => BoardMessage.FailedChecklist({ cardId, reason })
    })))
}

export class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: {
    id: Schema.Number,
    column: ColumnName,
    index: Schema.Number,
    fromColumn: ColumnName,
    fromIndex: Schema.Number
  },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, column, index, fromColumn, fromIndex }) =>
    call(() => moveCard(id, column, index)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedMove(),
      onFailure: (reason) => BoardMessage.FailedMove({ id, column: fromColumn, index: fromIndex, reason })
    })))
}

export class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, previous: Schema.String, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, previous, title }) =>
    call(() => renameCard(id, title)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedRename(),
      onFailure: (reason) => BoardMessage.FailedRename({ id, previous, reason })
    })))
}

export class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { id: Schema.Number, card: Card, column: ColumnName, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ id, card, column, index }) =>
    call(() => archiveCard(id)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedArchive(),
      onFailure: (reason) => BoardMessage.FailedArchive({ card, column, index, reason })
    })))
}

export class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { key: Schema.String, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ key, title }) =>
    call(() => addCard("todo", title)).pipe(Effect.match({
      onSuccess: (card) => BoardMessage.AcceptedAddCard({ key, id: card.id }),
      onFailure: (reason) => BoardMessage.FailedAddCard({ key, reason })
    })))
}

export class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ cardId, itemId, done }) =>
    call(() => toggleItem(cardId, itemId, done)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedToggle(),
      onFailure: (reason) => BoardMessage.FailedToggle({ cardId, itemId, done, reason })
    })))
}

export class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, key: Schema.String, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(({ cardId, key, text }) =>
    call(() => addItem(cardId, text)).pipe(Effect.match({
      onSuccess: (item) => BoardMessage.AcceptedAddItem({ cardId, key, id: item.id }),
      onFailure: (reason) => BoardMessage.FailedAddItem({ cardId, key, reason })
    })))
}

/** Every Command the board issues. The root component provides them. */
export const BoardLayers = Layer.mergeAll(
  LoadChecklist.layer,
  MoveCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  AddCard.layer,
  ToggleItem.layer,
  AddItem.layer
)

// Pure helpers over the Model.

const colOf = (cols: ReadonlyArray<ColumnState>, name: ColumnName): ColumnState | undefined =>
  cols.find((c) => c.name === name)

const replaceCol = (cols: ReadonlyArray<ColumnState>, next: ColumnState): Array<ColumnState> =>
  cols.map((c) => (c.name === next.name ? next : c))

const withCards = (
  cols: ReadonlyArray<ColumnState>,
  name: ColumnName,
  f: (cards: ReadonlyArray<Card>) => Array<Card>
): Array<ColumnState> => cols.map((c) => (c.name === name ? { ...c, cards: f(c.cards) } : c))

const mapCardBy = (
  cols: ReadonlyArray<ColumnState>,
  pick: (c: Card) => boolean,
  f: (c: Card) => Card
): Array<ColumnState> =>
  cols.map((col) => ({ ...col, cards: col.cards.map((c) => (pick(c) ? f(c) : c)) }))

const mapCard = (cols: ReadonlyArray<ColumnState>, id: number, f: (c: Card) => Card) =>
  mapCardBy(cols, (c) => c.id === id, f)

interface Hit {
  readonly col: ColumnState
  readonly index: number
  readonly card: Card
}

const locate = (cols: ReadonlyArray<ColumnState>, id: number): Hit | undefined => {
  for (const col of cols) {
    const index = col.cards.findIndex((c) => c.id === id)
    if (index >= 0) return { col, index, card: col.cards[index]! }
  }
  return undefined
}

const doingCount = (cols: ReadonlyArray<ColumnState>) => colOf(cols, "doing")?.cards.length ?? 0

/** Where a move button sends the card: the column and the index it lands at on the server. */
const targetOf = (
  cols: ReadonlyArray<ColumnState>,
  hit: Hit,
  direction: Direction
): { readonly name: ColumnName; readonly index: number } | undefined => {
  const ci = NAMES.indexOf(hit.col.name)
  switch (direction) {
    case "left": {
      if (ci <= 0) return undefined
      const name = NAMES[ci - 1]!
      return { name, index: colOf(cols, name)?.cards.length ?? 0 }
    }
    case "right": {
      if (ci >= NAMES.length - 1) return undefined
      const name = NAMES[ci + 1]!
      return { name, index: colOf(cols, name)?.cards.length ?? 0 }
    }
    case "up":
      return hit.index > 0 ? { name: hit.col.name, index: hit.index - 1 } : undefined
    case "down":
      return hit.index < hit.col.cards.length - 1 ? { name: hit.col.name, index: hit.index + 1 } : undefined
  }
}

const toCard = (c: typeof ServerCard.Type): Card => ({
  key: `c-${c.id}`,
  id: c.id,
  title: c.title,
  done: c.done,
  total: c.total
})

const toItem = (i: typeof ServerItem.Type): Item => ({ key: `i-${i.id}`, id: i.id, text: i.text, done: i.done })

const EMPTY_CHECKLIST = { status: "loaded" as const, error: null, items: [] }

/** Each column's cards arrive from its own subscription. A new attempt restarts it under a new key. */
const loadCards = (name: ColumnName, attempt: number) =>
  Stream.fromEffect(
    call(() => fetchCards(name)).pipe(Effect.match({
      onSuccess: (cards) => BoardMessage.LoadedColumn({ name, attempt, cards }),
      onFailure: (reason) => BoardMessage.FailedColumn({ name, attempt, reason })
    }))
  )

export const Board = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: () => ({
    columns: NAMES.map((name) => ({ name, status: "loading" as const, error: null, attempt: 0, cards: [] })),
    nextKey: 0,
    selectedId: null,
    titleDraft: "",
    renameError: null,
    newCardDraft: "",
    addError: null,
    moveError: null,
    archiveError: null,
    checklist: { status: "loaded" as const, error: null, items: [] },
    itemDraft: "",
    itemError: null
  }),
  // A column that is loading runs its fetch while it loads. A retry bumps the attempt, which starts a new one.
  subscriptions: ({ model }) =>
    model.columns.map((col) =>
      col.status === "loading"
        ? Subscription.make(`cards:${col.name}`, String(col.attempt), () => loadCards(col.name, col.attempt))
        : false
    ),
  update: {
    LoadedColumn: ($, { name, attempt, cards }) => {
      const m = $.model
      const col = colOf(m.columns, name)
      if (col === undefined || col.status !== "loading" || col.attempt !== attempt) return m
      return $.set({
        ...m,
        columns: replaceCol(m.columns, { ...col, status: "loaded", error: null, cards: cards.map(toCard) })
      })
    },
    FailedColumn: ($, { name, attempt, reason }) => {
      const m = $.model
      const col = colOf(m.columns, name)
      if (col === undefined || col.status !== "loading" || col.attempt !== attempt) return m
      return $.set({
        ...m,
        columns: replaceCol(m.columns, { ...col, status: "failed", error: reason, cards: [] })
      })
    },
    ClickedRetry: ($, { name }) => {
      const m = $.model
      const col = colOf(m.columns, name)
      if (col === undefined || col.status !== "failed") return m
      return $.set({
        ...m,
        columns: replaceCol(m.columns, { ...col, status: "loading", error: null, attempt: col.attempt + 1 })
      })
    },

    ClickedCard: ($, { id }) => {
      const m = $.model
      if (m.selectedId === id) return m
      return $.set({
        ...m,
        selectedId: id,
        titleDraft: "",
        renameError: null,
        itemError: null,
        checklist: { status: "loading", error: null, items: [] }
      }).run(LoadChecklist.make({ cardId: id }))
    },
    UpdatedTitleDraft: ($, { title }) => $.evolve({ titleDraft: title }),
    ClickedRename: ($) => {
      const m = $.model
      const title = m.titleDraft.trim()
      const id = m.selectedId
      if (id === null || title === "") return m
      const hit = locate(m.columns, id)
      if (hit === undefined) return m
      return $.set({
        ...m,
        columns: mapCard(m.columns, id, (c) => ({ ...c, title })),
        renameError: null
      }).run(RenameCard.make({ id, previous: hit.card.title, title }))
    },
    AcceptedRename: ($) => $.model,
    FailedRename: ($, { id, previous, reason }) => {
      const m = $.model
      return $.set({
        ...m,
        columns: mapCard(m.columns, id, (c) => ({ ...c, title: previous })),
        renameError: m.selectedId === id ? reason : m.renameError
      })
    },

    ClickedArchive: ($) => {
      const m = $.model
      const id = m.selectedId
      if (id === null) return m
      const hit = locate(m.columns, id)
      if (hit === undefined) return m
      return $.set({
        ...m,
        columns: withCards(m.columns, hit.col.name, (cards) => removeAt(cards, hit.index)),
        selectedId: null,
        titleDraft: "",
        renameError: null,
        itemError: null,
        archiveError: null,
        checklist: EMPTY_CHECKLIST,
        itemDraft: ""
      }).run(ArchiveCard.make({ id, card: hit.card, column: hit.col.name, index: hit.index }))
    },
    AcceptedArchive: ($) => $.model,
    FailedArchive: ($, { card, column, index, reason }) => {
      const m = $.model
      return $.set({
        ...m,
        columns: withCards(m.columns, column, (cards) => insertAt(cards, index, card)),
        archiveError: reason
      })
    },

    ClickedMove: ($, { id, direction }) => {
      const m = $.model
      const hit = locate(m.columns, id)
      if (hit === undefined) return m
      const to = targetOf(m.columns, hit, direction)
      if (to === undefined) return m
      const target = colOf(m.columns, to.name)
      if (target === undefined || target.status !== "loaded") return m
      if (to.name === "doing" && hit.col.name !== "doing" && doingCount(m.columns) >= WIP_LIMIT) return m
      const removed = m.columns.map((c) => (c.name === hit.col.name ? { ...c, cards: removeAt(c.cards, hit.index) } : c))
      const placed = withCards(removed, to.name, (cards) => insertAt(cards, to.index, hit.card))
      return $.set({ ...m, columns: placed, moveError: null }).run(
        MoveCard.make({ id, column: to.name, index: to.index, fromColumn: hit.col.name, fromIndex: hit.index })
      )
    },
    AcceptedMove: ($) => $.model,
    FailedMove: ($, { id, column, index, reason }) => {
      const m = $.model
      const hit = locate(m.columns, id)
      if (hit === undefined) return $.set({ ...m, moveError: reason })
      const removed = m.columns.map((c) => (c.name === hit.col.name ? { ...c, cards: removeAt(c.cards, hit.index) } : c))
      return $.set({
        ...m,
        columns: withCards(removed, column, (cards) => insertAt(cards, index, hit.card)),
        moveError: reason
      })
    },

    UpdatedNewCard: ($, { title }) => $.evolve({ newCardDraft: title }),
    ClickedAddCard: ($) => {
      const m = $.model
      const title = m.newCardDraft.trim()
      const todo = colOf(m.columns, "todo")
      if (title === "" || todo === undefined || todo.status !== "loaded") return m
      const key = `new-${m.nextKey}`
      const card: Card = { key, id: null, title, done: 0, total: 0 }
      return $.set({
        ...m,
        columns: withCards(m.columns, "todo", (cards) => [...cards, card]),
        nextKey: m.nextKey + 1,
        newCardDraft: "",
        addError: null
      }).run(AddCard.make({ key, title }))
    },
    AcceptedAddCard: ($, { key, id }) => {
      const m = $.model
      return $.set({
        ...m,
        columns: mapCardBy(m.columns, (c) => c.key === key, (c) => ({ ...c, id })),
      })
    },
    FailedAddCard: ($, { key, reason }) => {
      const m = $.model
      return $.set({
        ...m,
        columns: withCards(m.columns, "todo", (cards) => cards.filter((c) => c.key !== key)),
        addError: reason
      })
    },

    LoadedChecklist: ($, { cardId, items }) => {
      const m = $.model
      if (m.selectedId !== cardId) return m
      return $.set({ ...m, checklist: { status: "loaded", error: null, items: items.map(toItem) } })
    },
    FailedChecklist: ($, { cardId, reason }) => {
      const m = $.model
      if (m.selectedId !== cardId) return m
      return $.set({ ...m, checklist: { status: "failed", error: reason, items: [] } })
    },
    ClickedToggle: ($, { itemId }) => {
      const m = $.model
      const cardId = m.selectedId
      const item = m.checklist.items.find((i) => i.id === itemId)
      if (cardId === null || m.checklist.status !== "loaded" || item === undefined) return m
      const done = !item.done
      return $.set({
        ...m,
        columns: mapCard(m.columns, cardId, (c) => ({ ...c, done: c.done + (done ? 1 : -1) })),
        checklist: {
          ...m.checklist,
          items: m.checklist.items.map((i) => (i.id === itemId ? { ...i, done } : i))
        },
        itemError: null
      }).run(ToggleItem.make({ cardId, itemId, done }))
    },
    AcceptedToggle: ($) => $.model,
    FailedToggle: ($, { cardId, itemId, done, reason }) => {
      const m = $.model
      const onScreen = m.selectedId === cardId
      return $.set({
        ...m,
        columns: mapCard(m.columns, cardId, (c) => ({ ...c, done: c.done + (done ? -1 : 1) })),
        checklist: onScreen
          ? { ...m.checklist, items: m.checklist.items.map((i) => (i.id === itemId ? { ...i, done: !done } : i)) }
          : m.checklist,
        itemError: onScreen ? reason : m.itemError
      })
    },
    UpdatedItemDraft: ($, { text }) => $.evolve({ itemDraft: text }),
    ClickedAddItem: ($) => {
      const m = $.model
      const text = m.itemDraft.trim()
      const cardId = m.selectedId
      if (cardId === null || text === "" || m.checklist.status !== "loaded") return m
      const key = `new-${m.nextKey}`
      return $.set({
        ...m,
        columns: mapCard(m.columns, cardId, (c) => ({ ...c, total: c.total + 1 })),
        checklist: {
          ...m.checklist,
          items: [...m.checklist.items, { key, id: null, text, done: false }]
        },
        itemDraft: "",
        itemError: null,
        nextKey: m.nextKey + 1
      }).run(AddItem.make({ cardId, key, text }))
    },
    AcceptedAddItem: ($, { cardId, key, id }) => {
      const m = $.model
      if (m.selectedId !== cardId) return m
      return $.set({
        ...m,
        checklist: {
          ...m.checklist,
          items: m.checklist.items.map((i) => (i.key === key ? { ...i, id } : i))
        }
      })
    },
    FailedAddItem: ($, { cardId, key, reason }) => {
      const m = $.model
      const onScreen = m.selectedId === cardId
      return $.set({
        ...m,
        columns: mapCard(m.columns, cardId, (c) => ({ ...c, total: c.total - 1 })),
        checklist: onScreen
          ? { ...m.checklist, items: m.checklist.items.filter((i) => i.key !== key) }
          : m.checklist,
        itemError: onScreen ? reason : m.itemError
      })
    }
  },
  view: (h, m) => {
    const colByName = (name: ColumnName) => colOf(m.columns, name)
    const doingFull = doingCount(m.columns) >= WIP_LIMIT

    const moveButton = (direction: Direction, id: number, disabled: boolean) =>
      h.button.attr("data-testid", direction).disabled(disabled)
        .on("click", BoardMessage.ClickedMove({ id, direction }))
        .children(direction)

    const cardRow = (col: ColumnState, card: Card, index: number) => {
      if (card.id === null) {
        return h.li.key(card.key).children(
          h.div.attr("data-testid", "card").children(`${card.title} (adding…)`)
        )
      }
      const id = card.id
      const ci = NAMES.indexOf(col.name)
      const leftTo = ci > 0 ? NAMES[ci - 1] : undefined
      const rightTo = ci < NAMES.length - 1 ? NAMES[ci + 1] : undefined
      const blocked = (to: ColumnName) =>
        colByName(to)?.status !== "loaded" || (to === "doing" && doingFull)
      return h.li.key(card.key).children(
        h.div.attr("data-testid", "card")
          .on("click", BoardMessage.ClickedCard({ id }))
          .children(`#${card.id} ${card.title} · ${card.done}/${card.total}`),
        leftTo !== undefined && moveButton("left", id, blocked(leftTo)),
        rightTo !== undefined && moveButton("right", id, blocked(rightTo)),
        index > 0 && moveButton("up", id, false),
        index < col.cards.length - 1 && moveButton("down", id, false)
      )
    }

    const addForm = h.form.on("submit", BoardMessage.ClickedAddCard()).children(
      h.input.attr("data-testid", "new-card").attr("aria-label", "New card title")
        .value(m.newCardDraft)
        .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ title: value })),
      h.button.attr("data-testid", "add-card").children("Add card")
    )

    const columnView = (col: ColumnState) => {
      const label = LABEL[col.name]
      const head = col.status === "loaded" ? `${label} (${col.cards.length})` : label
      return h.section.attr("data-testid", `col-${col.name}`).children(
        h.h2.attr("data-testid", `head-${col.name}`).children(head),
        col.status === "loading" && h.p("loading"),
        col.status === "failed" && h.p(`error: ${col.error ?? ""}`),
        col.status === "failed" &&
          h.button.attr("data-testid", `retry-${col.name}`)
            .on("click", BoardMessage.ClickedRetry({ name: col.name }))
            .children("Retry"),
        col.status === "loaded" && h.ul.children(col.cards.map((card, i) => cardRow(col, card, i))),
        col.name === "todo" && addForm,
        col.name === "todo" && m.addError !== null && h.p.attr("data-testid", "add-error").children(`add error: ${m.addError}`)
      )
    }

    const hit = m.selectedId === null ? undefined : locate(m.columns, m.selectedId)
    const cl = m.checklist

    const itemRow = (item: Item) =>
      h.li.key(item.key).children(
        h.span.attr("data-testid", "item").children(
          `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`
        ),
        item.id !== null &&
          h.button.attr("data-testid", "toggle")
            .on("click", BoardMessage.ClickedToggle({ itemId: item.id }))
            .children("Toggle")
      )

    const detail = hit === undefined || m.selectedId === null
      ? h.p("select a card")
      : h.div.children(
        h.h2.children(`#${m.selectedId} ${hit.card.title}`),
        h.p(`in ${LABEL[hit.col.name]}`),
        h.form.on("submit", BoardMessage.ClickedRename()).children(
          h.input.attr("data-testid", "title-input").attr("aria-label", "Card title")
            .value(m.titleDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleDraft({ title: value })),
          h.button.attr("data-testid", "rename").children("Rename")
        ),
        m.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${m.renameError}`),
        h.button.attr("data-testid", "archive")
          .on("click", BoardMessage.ClickedArchive())
          .children("Archive"),
        h.div.attr("data-testid", "checklist").children(
          cl.status === "loading" && h.p("loading checklist"),
          cl.status === "failed" && h.p(`checklist error: ${cl.error ?? ""}`),
          cl.status === "loaded" && h.ul.children(cl.items.map(itemRow)),
          cl.status === "loaded" && h.p.attr("data-testid", "progress")
            .children(`${cl.items.filter((i) => i.done).length}/${cl.items.length} done`)
        ),
        h.form.on("submit", BoardMessage.ClickedAddItem()).children(
          h.input.attr("data-testid", "item-input").attr("aria-label", "New checklist item")
            .value(m.itemDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedItemDraft({ text: value })),
          h.button.attr("data-testid", "add-item").children("Add item")
        ),
        m.itemError !== null && h.p.attr("role", "alert").children(`item error: ${m.itemError}`)
      )

    return h.div.children(
      h.div.attr("data-testid", "columns").children(m.columns.map(columnView)),
      m.moveError !== null && h.p.attr("data-testid", "move-error").children(`move error: ${m.moveError}`),
      m.archiveError !== null && h.p.attr("data-testid", "archive-error").children(`archive error: ${m.archiveError}`),
      h.section.attr("data-testid", "detail").children(detail)
    )
  }
})
