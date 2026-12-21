import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api.js"
import { call, Column, columnLabels, columns, WriteError } from "./shared.js"

/** Doing holds at most this many cards. The server enforces it too; the board also counts unanswered moves. */
const DOING_LIMIT = 3

const Dir = Schema.Literals(["left", "right", "up", "down"])
type Dir = typeof Dir.Type

// A card on the board. A card added here has a negative `id` until the server answers, and `pending` is true.
const Card = Schema.Struct({
  id: Schema.Number,
  pending: Schema.Boolean,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
type Card = typeof Card.Type

const Item = Schema.Struct({
  id: Schema.Number,
  pending: Schema.Boolean,
  text: Schema.String,
  done: Schema.Boolean
})
type Item = typeof Item.Type

const CardFact = Schema.Struct({ id: Schema.Number, title: Schema.String, done: Schema.Number, total: Schema.Number })
const ItemFact = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })

const LoadStatus = Schema.Literals(["loading", "loaded", "failed"])

const ColumnState = Schema.Struct({
  status: LoadStatus,
  /** the key of the current load: a new load is a new key, so a retry starts a fresh request */
  seq: Schema.Number,
  error: Schema.NullOr(Schema.String),
  cards: Schema.Array(Card)
})
type ColumnState = typeof ColumnState.Type

const Cols = Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState })
type Cols = typeof Cols.Type

const Checklist = Schema.Struct({
  cardId: Schema.Number,
  seq: Schema.Number,
  status: LoadStatus,
  error: Schema.NullOr(Schema.String),
  items: Schema.Array(Item)
})
type Checklist = typeof Checklist.Type

const BoardModel = Schema.Struct({
  cols: Cols,
  nextSeq: Schema.Number,
  selectedId: Schema.NullOr(Schema.Number),
  checklist: Schema.NullOr(Checklist),
  titleDraft: Schema.String,
  newCardDraft: Schema.String,
  itemDraft: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String)
})

const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { column: Column, seq: Schema.Number, cards: Schema.Array(CardFact) },
  FailedColumn: { column: Column, seq: Schema.Number, reason: Schema.String },
  ClickedRetryColumn: { column: Column },
  ClickedMove: { id: Schema.Number, dir: Dir },
  FailedMoveCard: { id: Schema.Number, from: Column, fromIndex: Schema.Number, reason: Schema.String },
  ChangedNewCard: { title: Schema.String },
  SubmittedNewCard: {},
  SucceededAddCard: { tempId: Schema.Number, id: Schema.Number },
  FailedAddCard: { tempId: Schema.Number, reason: Schema.String },
  SelectedCard: { id: Schema.Number },
  ChangedTitle: { title: Schema.String },
  SubmittedRename: {},
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedArchive: {},
  FailedArchive: { card: Card, column: Column, index: Schema.Number, reason: Schema.String },
  LoadedChecklist: { cardId: Schema.Number, seq: Schema.Number, items: Schema.Array(ItemFact) },
  FailedChecklist: { cardId: Schema.Number, seq: Schema.Number, reason: Schema.String },
  ClickedToggleItem: { itemId: Schema.Number },
  FailedToggleItem: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, reason: Schema.String },
  ChangedItem: { text: Schema.String },
  SubmittedItem: {},
  SucceededAddItem: { cardId: Schema.Number, tempId: Schema.Number, id: Schema.Number },
  FailedAddItem: { cardId: Schema.Number, tempId: Schema.Number, reason: Schema.String }
})
type BoardMessage = typeof BoardMessage.Type

// Writes. Each one runs at once from the board; the board has already shown the change.
class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { id: Schema.Number, column: Column, index: Schema.Number },
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, column, index }) =>
    call(() => moveCard(id, column, index)).pipe(Effect.asVoid)))
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { column: Column, title: Schema.String },
  success: Schema.Number,
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ column, title }) =>
    call(() => addCard(column, title)).pipe(Effect.map((card) => card.id))))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String },
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, title }) =>
    call(() => renameCard(id, title)).pipe(Effect.asVoid)))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { id: Schema.Number },
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    call(() => archiveCard(id)).pipe(Effect.asVoid)))
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ cardId, itemId, done }) =>
    call(() => toggleItem(cardId, itemId, done)).pipe(Effect.asVoid)))
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, text: Schema.String },
  success: Schema.Number,
  error: WriteError
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ cardId, text }) =>
    call(() => addItem(cardId, text)).pipe(Effect.map((item) => item.id))))
}

/** The Layers the board's writes need. The root provides them. */
export const boardLayers = Layer.mergeAll(
  MoveCard.layer,
  AddCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  ToggleItem.layer,
  AddItem.layer
)

// Loads run as keyed Subscriptions: each one is a single request while its key is listed.
const loadColumn = (column: Column, seq: number) =>
  Subscription.make("load-column", [column, seq], () =>
    Stream.fromEffect(call(() => fetchCards(column)).pipe(Effect.match({
      onSuccess: (cards) => BoardMessage.LoadedColumn({ column, seq, cards }),
      onFailure: (error) => BoardMessage.FailedColumn({ column, seq, reason: error.reason })
    }))))

const loadChecklist = (cardId: number, seq: number) =>
  Subscription.make("load-checklist", [cardId, seq], () =>
    Stream.fromEffect(call(() => fetchChecklist(cardId)).pipe(Effect.match({
      onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, seq, items }),
      onFailure: (error) => BoardMessage.FailedChecklist({ cardId, seq, reason: error.reason })
    }))))

const loading = (seq: number): ColumnState => ({ status: "loading", seq, error: null, cards: [] })

// Helpers over the columns.
const setColumn = (cols: Cols, column: Column, state: ColumnState): Cols => {
  switch (column) {
    case "todo": return { ...cols, todo: state }
    case "doing": return { ...cols, doing: state }
    case "done": return { ...cols, done: state }
  }
}

const setCards = (cols: Cols, column: Column, cards: ReadonlyArray<Card>): Cols =>
  setColumn(cols, column, { ...cols[column], cards })

const mapAllCards = (cols: Cols, f: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card>): Cols => ({
  todo: { ...cols.todo, cards: f(cols.todo.cards) },
  doing: { ...cols.doing, cards: f(cols.doing.cards) },
  done: { ...cols.done, cards: f(cols.done.cards) }
})

const mapCard = (cols: Cols, id: number, f: (card: Card) => Card): Cols =>
  mapAllCards(cols, (cards) => cards.map((card) => card.id === id ? f(card) : card))

type Located = { readonly column: Column; readonly index: number; readonly card: Card }
const locate = (cols: Cols, id: number): Located | undefined => {
  for (const column of columns) {
    const index = cols[column].cards.findIndex((card) => card.id === id)
    if (index !== -1) return { column, index, card: cols[column].cards[index] }
  }
  return undefined
}

const removeAt = (cards: ReadonlyArray<Card>, index: number): ReadonlyArray<Card> =>
  [...cards.slice(0, index), ...cards.slice(index + 1)]

const insertAt = (cards: ReadonlyArray<Card>, index: number, card: Card): ReadonlyArray<Card> => {
  const at = Math.min(Math.max(index, 0), cards.length)
  return [...cards.slice(0, at), card, ...cards.slice(at)]
}

type Target = { readonly column: Column; readonly index: number }
const bottomOf = (cols: Cols, column: Column): Target => ({ column, index: cols[column].cards.length })

/** Where a move button sends the card, or nothing when there is nowhere to go. */
const targetOf = (cols: Cols, from: Located, dir: Dir): Target | undefined => {
  const at = columns.indexOf(from.column)
  switch (dir) {
    case "left": return at > 0 ? bottomOf(cols, columns[at - 1]) : undefined
    case "right": return at < columns.length - 1 ? bottomOf(cols, columns[at + 1]) : undefined
    case "up": return from.index > 0 ? { column: from.column, index: from.index - 1 } : undefined
    case "down": return from.index < cols[from.column].cards.length - 1 ? { column: from.column, index: from.index + 1 } : undefined
  }
}

/** A move into another column needs that column loaded, and room in Doing. */
const canMoveInto = (cols: Cols, from: Column, to: Target): boolean =>
  to.column === from ||
  (cols[to.column].status === "loaded" && (to.column !== "doing" || cols.doing.cards.length < DOING_LIMIT))

const itemText = (item: Item): string => `${item.done ? "[x]" : "[ ]"} ${item.text}${item.pending ? " (adding…)" : ""}`

export const Board = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: () => ({
    cols: { todo: loading(1), doing: loading(2), done: loading(3) },
    nextSeq: 4,
    selectedId: null,
    checklist: null,
    titleDraft: "",
    newCardDraft: "",
    itemDraft: "",
    moveError: null,
    addError: null,
    renameError: null,
    itemError: null,
    archiveError: null
  }),
  subscriptions: ({ model }) => [
    ...columns.map((column) => model.cols[column].status === "loading" && loadColumn(column, model.cols[column].seq)),
    model.checklist !== null && model.checklist.status === "loading" && loadChecklist(model.checklist.cardId, model.checklist.seq)
  ],
  update: {
    LoadedColumn: ($, { column, seq, cards }) =>
      $.model.cols[column].seq !== seq
        ? $.model
        : $.evolve({
          cols: setColumn($.model.cols, column, {
            status: "loaded",
            seq,
            error: null,
            cards: cards.map((card) => ({ ...card, pending: false }))
          })
        }),
    FailedColumn: ($, { column, seq, reason }) =>
      $.model.cols[column].seq !== seq
        ? $.model
        : $.evolve({ cols: setColumn($.model.cols, column, { status: "failed", seq, error: reason, cards: [] }) }),
    ClickedRetryColumn: ($, { column }) => {
      if ($.model.cols[column].status !== "failed") return $.model
      const seq = $.model.nextSeq
      return $.evolve({ nextSeq: seq + 1, cols: setColumn($.model.cols, column, loading(seq)) })
    },

    ClickedMove: ($, { id, dir }) => {
      const cols = $.model.cols
      const from = locate(cols, id)
      if (from === undefined) return $.model
      const to = targetOf(cols, from, dir)
      if (to === undefined || !canMoveInto(cols, from.column, to)) return $.model
      const removed = setCards(cols, from.column, removeAt(cols[from.column].cards, from.index))
      const next = setCards(removed, to.column, insertAt(removed[to.column].cards, to.index, from.card))
      return $.evolve({ cols: next, moveError: null }).run(
        MoveCard.make({ id, column: to.column, index: to.index }).pipe(Command.match({
          onSuccess: () => Component.noop,
          onFailure: (error) => BoardMessage.FailedMoveCard({ id, from: from.column, fromIndex: from.index, reason: error.reason })
        }))
      )
    },
    FailedMoveCard: ($, { id, from, fromIndex, reason }) => {
      const at = locate($.model.cols, id)
      if (at === undefined) return $.evolve({ moveError: reason })
      const removed = setCards($.model.cols, at.column, removeAt($.model.cols[at.column].cards, at.index))
      return $.evolve({ cols: setCards(removed, from, insertAt(removed[from].cards, fromIndex, at.card)), moveError: reason })
    },

    ChangedNewCard: ($, { title }) => $.evolve({ newCardDraft: title }),
    SubmittedNewCard: ($) => {
      const title = $.model.newCardDraft.trim()
      if (title === "" || $.model.cols.todo.status !== "loaded") return $.model
      const seq = $.model.nextSeq
      const tempId = -seq
      const card: Card = { id: tempId, pending: true, title, done: 0, total: 0 }
      return $.evolve({
        nextSeq: seq + 1,
        cols: setCards($.model.cols, "todo", [...$.model.cols.todo.cards, card]),
        newCardDraft: "",
        addError: null
      }).run(
        AddCard.make({ column: "todo", title }).pipe(Command.match({
          onSuccess: (id) => BoardMessage.SucceededAddCard({ tempId, id }),
          onFailure: (error) => BoardMessage.FailedAddCard({ tempId, reason: error.reason })
        }))
      )
    },
    SucceededAddCard: ($, { tempId, id }) =>
      $.evolve({ cols: mapCard($.model.cols, tempId, (card) => ({ ...card, id, pending: false })) }),
    FailedAddCard: ($, { tempId, reason }) =>
      $.evolve({
        cols: mapAllCards($.model.cols, (cards) => cards.filter((card) => card.id !== tempId)),
        addError: reason
      }),

    SelectedCard: ($, { id }) => {
      if ($.model.selectedId === id) return $.model
      const seq = $.model.nextSeq
      return $.evolve({
        nextSeq: seq + 1,
        selectedId: id,
        titleDraft: "",
        itemDraft: "",
        renameError: null,
        itemError: null,
        checklist: { cardId: id, seq, status: "loading", error: null, items: [] }
      })
    },
    ChangedTitle: ($, { title }) => $.evolve({ titleDraft: title }),
    SubmittedRename: ($) => {
      const title = $.model.titleDraft.trim()
      const at = $.model.selectedId === null ? undefined : locate($.model.cols, $.model.selectedId)
      if (at === undefined || title === "") return $.model
      const id = at.card.id
      return $.evolve({
        cols: mapCard($.model.cols, id, (card) => ({ ...card, title })),
        renameError: null
      }).run(
        RenameCard.make({ id, title }).pipe(Command.match({
          onSuccess: () => Component.noop,
          onFailure: (error) => BoardMessage.FailedRename({ id, previous: at.card.title, reason: error.reason })
        }))
      )
    },
    FailedRename: ($, { id, previous, reason }) =>
      $.evolve({ cols: mapCard($.model.cols, id, (card) => ({ ...card, title: previous })), renameError: reason }),

    ClickedArchive: ($) => {
      const id = $.model.selectedId
      const at = id === null ? undefined : locate($.model.cols, id)
      if (at === undefined) return $.model
      const cols = setCards($.model.cols, at.column, removeAt($.model.cols[at.column].cards, at.index))
      return $.evolve({ cols, selectedId: null, checklist: null, archiveError: null }).run(
        ArchiveCard.make({ id: at.card.id }).pipe(Command.match({
          onSuccess: () => Component.noop,
          onFailure: (error) => BoardMessage.FailedArchive({
            card: at.card,
            column: at.column,
            index: at.index,
            reason: error.reason
          })
        }))
      )
    },
    FailedArchive: ($, { card, column, index, reason }) =>
      $.evolve({
        cols: setCards($.model.cols, column, insertAt($.model.cols[column].cards, index, card)),
        archiveError: reason
      }),

    LoadedChecklist: ($, { cardId, seq, items }) => {
      const cl = $.model.checklist
      if (cl === null || cl.cardId !== cardId || cl.seq !== seq) return $.model
      return $.evolve({
        checklist: { ...cl, status: "loaded", error: null, items: items.map((item) => ({ ...item, pending: false })) }
      })
    },
    FailedChecklist: ($, { cardId, seq, reason }) => {
      const cl = $.model.checklist
      if (cl === null || cl.cardId !== cardId || cl.seq !== seq) return $.model
      return $.evolve({ checklist: { ...cl, status: "failed", error: reason, items: [] } })
    },
    ClickedToggleItem: ($, { itemId }) => {
      const cl = $.model.checklist
      const item = cl === null || cl.status !== "loaded" ? undefined : cl.items.find((i) => i.id === itemId)
      if (cl === null || item === undefined || item.pending) return $.model
      const done = !item.done
      const delta = done ? 1 : -1
      return $.evolve({
        cols: mapCard($.model.cols, cl.cardId, (card) => ({ ...card, done: card.done + delta })),
        checklist: { ...cl, items: cl.items.map((i) => i.id === itemId ? { ...i, done } : i) },
        itemError: null
      }).run(
        ToggleItem.make({ cardId: cl.cardId, itemId, done }).pipe(Command.match({
          onSuccess: () => Component.noop,
          onFailure: (error) => BoardMessage.FailedToggleItem({ cardId: cl.cardId, itemId, done, reason: error.reason })
        }))
      )
    },
    FailedToggleItem: ($, { cardId, itemId, done, reason }) => {
      const cl = $.model.checklist
      const delta = done ? -1 : 1
      return $.evolve({
        cols: mapCard($.model.cols, cardId, (card) => ({ ...card, done: card.done + delta })),
        checklist: cl === null || cl.cardId !== cardId
          ? cl
          : { ...cl, items: cl.items.map((i) => i.id === itemId ? { ...i, done: !done } : i) },
        itemError: reason
      })
    },

    ChangedItem: ($, { text }) => $.evolve({ itemDraft: text }),
    SubmittedItem: ($) => {
      const cl = $.model.checklist
      const text = $.model.itemDraft.trim()
      if (cl === null || cl.status !== "loaded" || text === "") return $.model
      const seq = $.model.nextSeq
      const tempId = -seq
      const item: Item = { id: tempId, pending: true, text, done: false }
      return $.evolve({
        nextSeq: seq + 1,
        cols: mapCard($.model.cols, cl.cardId, (card) => ({ ...card, total: card.total + 1 })),
        checklist: { ...cl, items: [...cl.items, item] },
        itemDraft: "",
        itemError: null
      }).run(
        AddItem.make({ cardId: cl.cardId, text }).pipe(Command.match({
          onSuccess: (id) => BoardMessage.SucceededAddItem({ cardId: cl.cardId, tempId, id }),
          onFailure: (error) => BoardMessage.FailedAddItem({ cardId: cl.cardId, tempId, reason: error.reason })
        }))
      )
    },
    SucceededAddItem: ($, { cardId, tempId, id }) => {
      const cl = $.model.checklist
      if (cl === null || cl.cardId !== cardId) return $.model
      return $.evolve({
        checklist: { ...cl, items: cl.items.map((i) => i.id === tempId ? { ...i, id, pending: false } : i) }
      })
    },
    FailedAddItem: ($, { cardId, tempId, reason }) => {
      const cl = $.model.checklist
      return $.evolve({
        cols: mapCard($.model.cols, cardId, (card) => ({ ...card, total: card.total - 1 })),
        checklist: cl === null || cl.cardId !== cardId
          ? cl
          : { ...cl, items: cl.items.filter((i) => i.id !== tempId) },
        itemError: reason
      })
    }
  },
  view: (h, model) => {
    const { cols } = model
    const selected = model.selectedId === null ? undefined : locate(cols, model.selectedId)

    const moveButtons = (column: Column, index: number, card: Card) =>
      (["left", "right", "up", "down"] as const).flatMap((dir) => {
        const to = targetOf(cols, { column, index, card }, dir)
        return to === undefined
          ? []
          : [h.button.attr("data-testid", dir)
            .disabled(!canMoveInto(cols, column, to))
            .on("click", BoardMessage.ClickedMove({ id: card.id, dir }))
            .children(dir)]
      })

    const renderCard = (column: Column, index: number, card: Card) =>
      h.li.key(String(card.id)).children(
        card.pending
          ? h.span.attr("data-testid", "card").children(`${card.title} (adding…)`)
          : h.button.attr("data-testid", "card")
            .attr("aria-pressed", model.selectedId === card.id ? "true" : "false")
            .on("click", BoardMessage.SelectedCard({ id: card.id }))
            .children(`#${card.id} ${card.title} · ${card.done}/${card.total}`),
        card.pending ? null : h.span.attr("class", "moves").children(moveButtons(column, index, card))
      )

    const renderColumn = (column: Column) => {
      const state = cols[column]
      const count = state.cards.length
      const label = columnLabels[column]
      return h.section.attr("data-testid", `col-${column}`).attr("aria-label", label).children(
        h.h2.attr("data-testid", `head-${column}`).children(state.status === "loaded" ? `${label} (${count})` : label),
        state.status === "loading" && h.p.children("loading"),
        state.status === "failed" && h.p.attr("role", "alert").children(`error: ${state.error ?? ""}`),
        state.status === "failed" && h.button.attr("data-testid", `retry-${column}`)
          .on("click", BoardMessage.ClickedRetryColumn({ column }))
          .children("retry"),
        state.status === "loaded" &&
          h.ul.children(state.cards.map((card, index) => renderCard(column, index, card))),
        column === "todo" && h.form.on("submit", BoardMessage.SubmittedNewCard()).children(
          h.input.attrs({ type: "text", "data-testid": "new-card", "aria-label": "New card title" })
            .value(model.newCardDraft)
            .on("input", ({ value }) => BoardMessage.ChangedNewCard({ title: value })),
          h.button.attrs({ type: "submit", "data-testid": "add-card" }).children("Add"),
          model.addError !== null && h.p.attr("data-testid", "add-error").attr("role", "alert")
            .children(`add error: ${model.addError}`)
        )
      )
    }

    const renderChecklist = (cl: Checklist) => {
      const done = cl.items.filter((item) => item.done).length
      return h.section.attr("data-testid", "checklist").attr("aria-label", "Checklist").children(
        cl.status === "loading" && "loading checklist",
        cl.status === "failed" && h.p.attr("role", "alert").children(`checklist error: ${cl.error ?? ""}`),
        cl.status === "loaded" && h.ul.children(cl.items.map((item) =>
          h.li.key(String(item.id)).children(
            h.span.attr("data-testid", "item").children(itemText(item)),
            !item.pending && h.button.attr("data-testid", "toggle")
              .on("click", BoardMessage.ClickedToggleItem({ itemId: item.id }))
              .children("toggle")
          )
        )),
        cl.status === "loaded" && h.p.attr("data-testid", "progress").children(`${done}/${cl.items.length} done`),
        cl.status === "loaded" && h.form.on("submit", BoardMessage.SubmittedItem()).children(
          h.input.attrs({ type: "text", "data-testid": "item-input", "aria-label": "New checklist item" })
            .value(model.itemDraft)
            .on("input", ({ value }) => BoardMessage.ChangedItem({ text: value })),
          h.button.attrs({ type: "submit", "data-testid": "add-item" }).children("Add")
        )
      )
    }

    const detail = selected === undefined
      ? h.p.children("select a card")
      : h.div.children(
        h.h2.children(`#${selected.card.id} ${selected.card.title}`),
        h.p.children(`in ${columnLabels[selected.column]}`),
        h.form.on("submit", BoardMessage.SubmittedRename()).children(
          h.input.attrs({ type: "text", "data-testid": "title-input", "aria-label": "Card title" })
            .value(model.titleDraft)
            .on("input", ({ value }) => BoardMessage.ChangedTitle({ title: value })),
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("rename")
        ),
        model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
        h.button.attrs({ type: "button", "data-testid": "archive" })
          .on("click", BoardMessage.ClickedArchive())
          .children("archive"),
        model.checklist !== null && renderChecklist(model.checklist),
        model.itemError !== null && h.p.attr("role", "alert").children(`item error: ${model.itemError}`)
      )

    return h.div.children(
      h.div.attr("class", "columns").children(
        renderColumn("todo"),
        renderColumn("doing"),
        renderColumn("done")
      ),
      model.moveError !== null && h.p.attr("data-testid", "move-error").attr("role", "alert")
        .children(`move error: ${model.moveError}`),
      model.archiveError !== null && h.p.attr("data-testid", "archive-error").attr("role", "alert")
        .children(`archive error: ${model.archiveError}`),
      h.section.attr("data-testid", "detail").attr("aria-label", "Card details").children(detail)
    )
  }
})
