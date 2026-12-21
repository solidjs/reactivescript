import { Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardMessage as Msg } from "./messages.ts"
import { type Board, type Card, type Column, COLUMN_NAME, COLUMNS, GetBoard, GetCards, GetChecklist, type Item, WIP_LIMIT } from "./server.ts"
import { AddCard, AddItem, ArchiveCard, MoveCard, RenameCard, RetryColumn, ToggleItem } from "./writes.ts"

const VisitError = Schema.NullOr(Schema.Struct({ visit: Schema.Number, message: Schema.String }))

/** what a query shows: its rows once loaded (writes laid over), or its last failure, or nothing yet */
type Shown<A> = { rows: A } | { error: string } | "loading"
const shown = <A>(r: AsyncResult.AsyncResult<A, string>): Shown<A> =>
  AsyncResult.match(r, {
    onInitial: () => "loading" as const,
    onSuccess: ({ value }) => ({ rows: value }),
    // asked again after failing: loading until the answer comes
    onFailure: (f) => (f.waiting ? "loading" as const : { error: Option.getOrElse(AsyncResult.error(f), () => "failed") })
  })
/** a write's outcome as this page's messages: accepted, or declined with the server's message */
const outcome = (failed: (reason: string) => typeof Msg.Type) =>
  Command.match({ onSuccess: () => Msg.Settled(), onFailure: (reason: string) => failed(reason) })
const rowsOf = <A>(r: AsyncResult.AsyncResult<A, string>) => { const s = shown(r); return typeof s === "object" && "rows" in s ? s.rows : undefined }
/** the board's column, or loading before any column has answered */
const columnOf = (board: AsyncResult.AsyncResult<Board, never>, c: Column, own?: AsyncResult.AsyncResult<ReadonlyArray<Card>, string>): Shown<ReadonlyArray<Card>> => {
  if (!AsyncResult.isSuccess(board)) return "loading"
  const s = board.value[c]
  // a failed column asked again (retry): loading until it answers
  if (s._tag === "Failed" && own !== undefined && own.waiting) return "loading"
  return s._tag === "Loaded" ? { rows: s.rows } : s._tag === "Failed" ? { error: s.message } : "loading"
}
const cardsOf = (board: AsyncResult.AsyncResult<Board, never>, c: Column) => {
  const s = columnOf(board, c)
  return typeof s === "object" && "rows" in s ? s.rows : undefined
}

const BoardPageNoDeps = Html.component({
  name: "BoardPage",
  model: Schema.Struct({
    selected: Schema.NullOr(Schema.Number),
    // counts selections: the detail's inputs and errors belong to one selection
    visit: Schema.Number,
    // stand-in ids for rows being added, below zero
    nextStand: Schema.Number,
    newCard: Schema.String,
    titleInput: Schema.String,
    itemInput: Schema.String,
    moveError: Schema.NullOr(Schema.String),
    addError: Schema.NullOr(Schema.String),
    archiveError: Schema.NullOr(Schema.String),
    renameError: VisitError,
    itemError: VisitError
  }),
  message: Msg,
  queries: {
    board: { query: GetBoard, args: () => ({}) },
    // each column's own answer, read only to show a failed column loading again while it's retried
    todo: { query: GetCards, args: () => ({ column: "todo" as const }) },
    doing: { query: GetCards, args: () => ({ column: "doing" as const }) },
    done: { query: GetCards, args: () => ({ column: "done" as const }) },
    // another card's checklist would mislead while the selected one loads
    checklist: { query: GetChecklist, args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }), dropPrevious: true }
  }
}).make({
  init: () => ({
    selected: null,
    visit: 0,
    nextStand: -1,
    newCard: "",
    titleInput: "",
    itemInput: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null
  }),
  update: {
    ClickedCard: ($, { id }) =>
      $.evolve({ selected: id, visit: (v) => v + 1, titleInput: "", itemInput: "", renameError: null, itemError: null }),
    ClickedMove: ($, { id, to, index }) => {
      for (const from of COLUMNS) {
        const card = cardsOf($.queries.board, from)?.find((c) => c.id === id)
        if (card) return $.evolve({ moveError: null }).run(MoveCard.make({ card, to, index }).pipe(outcome((reason) => Msg.FailedMove({ reason }))))
      }
      return $.model
    },
    ClickedRetry: ($, { column }) => $.run(RetryColumn.make({ column })),
    UpdatedNewCard: ($, { value }) => $.evolve({ newCard: value }),
    ClickedAddCard: ($) =>
      $.model.newCard === ""
        ? $.model
        : $.evolve({ newCard: "", addError: null, nextStand: (n) => n - 1 })
          .run(AddCard.make({ stand: $.model.nextStand, title: $.model.newCard }).pipe(outcome((reason) => Msg.FailedAddCard({ reason })))),
    UpdatedTitle: ($, { value }) => $.evolve({ titleInput: value }),
    ClickedRename: ($) =>
      $.model.selected === null || $.model.titleInput === ""
        ? $.model
        : $.evolve({ renameError: null })
          .run(RenameCard.make({ id: $.model.selected, title: $.model.titleInput }).pipe(outcome((reason) => Msg.FailedRename({ visit: $.model.visit, reason })))),
    ClickedArchive: ($) =>
      $.model.selected === null
        ? $.model
        : $.evolve({ selected: null, visit: (v) => v + 1, archiveError: null })
          .run(ArchiveCard.make({ id: $.model.selected }).pipe(outcome((reason) => Msg.FailedArchive({ reason })))),
    ClickedToggle: ($, { itemId, done }) =>
      $.model.selected === null
        ? $.model
        : $.evolve({ itemError: null })
          .run(ToggleItem.make({ cardId: $.model.selected, itemId, done }).pipe(outcome((reason) => Msg.FailedItem({ visit: $.model.visit, reason })))),
    UpdatedItem: ($, { value }) => $.evolve({ itemInput: value }),
    ClickedAddItem: ($) =>
      $.model.selected === null || $.model.itemInput === "" || rowsOf($.queries.checklist) === undefined
        ? $.model
        : $.evolve({ itemInput: "", itemError: null, nextStand: (n) => n - 1 })
          .run(AddItem.make({ cardId: $.model.selected, stand: $.model.nextStand, text: $.model.itemInput }).pipe(outcome((reason) => Msg.FailedItem({ visit: $.model.visit, reason })))),
    Settled: ($) => $.model,
    FailedMove: ($, { reason }) => $.evolve({ moveError: reason }),
    FailedAddCard: ($, { reason }) => $.evolve({ addError: reason }),
    FailedArchive: ($, { reason }) => $.evolve({ archiveError: reason }),
    FailedRename: ($, { visit, reason }) => $.evolve({ renameError: { visit, message: reason } }),
    FailedItem: ($, { visit, reason }) => $.evolve({ itemError: { visit, message: reason } })
  },
  view: (h, model) => {
    const cols = { todo: columnOf(h.queries.board, "todo", h.queries.todo), doing: columnOf(h.queries.board, "doing", h.queries.doing), done: columnOf(h.queries.board, "done", h.queries.done) }
    const rows = (c: Column) => { const s = cols[c]; return typeof s === "object" && "rows" in s ? s.rows : undefined }
    // a card may move into `target` from another column once it has loaded, and Doing only while under its limit
    const canEnter = (target: Column) => {
      const r = rows(target)
      return r !== undefined && (target !== "doing" || r.length < WIP_LIMIT)
    }
    const errorIn = (e: { visit: number; message: string } | null) => (e !== null && e.visit === model.visit ? e.message : null)

    // The selected card counts from its checklist once that has loaded: the checklist and the board are two entries,
    // and an item write's re-asks land in each at its own time.
    const items = model.selected === null ? undefined : rowsOf(h.queries.checklist)
    const progress = (list: ReadonlyArray<Item>) => `${list.filter((i) => !i.adding && i.done).length}/${list.length}`
    const count = (c: Card) => (c.id === model.selected && items !== undefined ? progress(items) : `${c.done}/${c.total}`)

    const cardRow = (column: Column, list: ReadonlyArray<Card>) => (c: Card, i: number) => {
      if (c.adding) return h.li.key(`adding${c.id}`).children(h.span.attr("data-testid", "card").children(`${c.title} (adding…)`))
      const at = COLUMNS.indexOf(column)
      const left = COLUMNS[at - 1], right = COLUMNS[at + 1]
      return h.li.key(String(c.id)).children(
        h.button.attr("data-testid", "card").attr("aria-pressed", c.id === model.selected ? "true" : "false")
          .on("click", Msg.ClickedCard({ id: c.id }))
          .children(`#${c.id} ${c.title} · ${count(c)}`),
        left !== undefined && h.button.attr("data-testid", "left").disabled(!canEnter(left))
          .on("click", Msg.ClickedMove({ id: c.id, to: left, index: rows(left)?.length ?? 0 })).children("left"),
        right !== undefined && h.button.attr("data-testid", "right").disabled(!canEnter(right))
          .on("click", Msg.ClickedMove({ id: c.id, to: right, index: rows(right)?.length ?? 0 })).children("right"),
        i > 0 && h.button.attr("data-testid", "up").on("click", Msg.ClickedMove({ id: c.id, to: column, index: i - 1 })).children("up"),
        i < list.length - 1 &&
          h.button.attr("data-testid", "down").on("click", Msg.ClickedMove({ id: c.id, to: column, index: i + 1 })).children("down")
      )
    }

    const column = (c: Column) => {
      const s = cols[c]
      return h.section.key(c).attr("data-testid", `col-${c}`).children(
        h.h2.attr("data-testid", `head-${c}`).children(typeof s === "object" && "rows" in s ? `${COLUMN_NAME[c]} (${s.rows.length})` : COLUMN_NAME[c]),
        s === "loading"
          ? h.p("loading")
          : "error" in s
          ? h.p(`error: ${s.error} `, h.button.attr("data-testid", `retry-${c}`).on("click", Msg.ClickedRetry({ column: c })).children("retry"))
          : h.ul(s.rows.map(cardRow(c, s.rows))),
        c === "todo" && h.div(
          h.input.attr("data-testid", "new-card").attr("placeholder", "new card").value(model.newCard)
            .on("input", ({ value }) => Msg.UpdatedNewCard({ value })),
          h.button.attr("data-testid", "add-card").disabled(rows("todo") === undefined).on("click", Msg.ClickedAddCard()).children("add"),
          model.addError !== null && h.p.attr("data-testid", "add-error").children(`add error: ${model.addError}`)
        )
      )
    }

    // the selected card as the board shows it
    let card: { c: Card; column: Column } | undefined
    for (const c of COLUMNS) for (const r of rows(c) ?? []) if (r.id === model.selected) card = { c: r, column: c }

    const itemRow = (i: Item) =>
      i.adding
        ? h.li.key(`adding${i.id}`).children(h.span.attr("data-testid", "item").children(`[ ] ${i.text} (adding…)`))
        : h.li.key(String(i.id)).children(
          h.span.attr("data-testid", "item").children(`[${i.done ? "x" : " "}] ${i.text}`),
          h.button.attr("data-testid", "toggle").on("click", Msg.ClickedToggle({ itemId: i.id, done: !i.done })).children("toggle")
        )

    const detail = () => {
      if (card === undefined) return h.section.attr("data-testid", "detail").children(h.p("select a card"))
      const list = shown(h.queries.checklist)
      const renameError = errorIn(model.renameError), itemError = errorIn(model.itemError)
      return h.section.attr("data-testid", "detail").children(
        h.h2(`#${card.c.id} ${card.c.title}`),
        h.p(`in ${COLUMN_NAME[card.column]}`),
        h.div(
          h.input.attr("data-testid", "title-input").attr("placeholder", "new title").value(model.titleInput)
            .on("input", ({ value }) => Msg.UpdatedTitle({ value })),
          h.button.attr("data-testid", "rename").on("click", Msg.ClickedRename()).children("rename"),
          h.button.attr("data-testid", "archive").on("click", Msg.ClickedArchive()).children("archive")
        ),
        renameError !== null && h.p(`rename error: ${renameError}`),
        h.div.attr("data-testid", "checklist").children(
          list === "loading"
            ? h.p("loading checklist")
            : "error" in list
            ? h.p(`checklist error: ${list.error}`)
            : [
              h.ul(list.rows.map(itemRow)),
              h.p.attr("data-testid", "progress").children(`${progress(list.rows)} done`)
            ]
        ),
        h.div(
          h.input.attr("data-testid", "item-input").attr("placeholder", "new item").value(model.itemInput)
            .on("input", ({ value }) => Msg.UpdatedItem({ value })),
          h.button.attr("data-testid", "add-item").disabled(typeof list !== "object" || !("rows" in list))
            .on("click", Msg.ClickedAddItem()).children("add item")
        ),
        itemError !== null && h.p(`item error: ${itemError}`)
      )
    }

    return h.div(
      h.div.attr("style", "display: flex; gap: 1.5rem; align-items: flex-start").children(...COLUMNS.map(column), detail()),
      model.moveError !== null && h.p.attr("data-testid", "move-error").children(`move error: ${model.moveError}`),
      model.archiveError !== null && h.p.attr("data-testid", "archive-error").children(`archive error: ${model.archiveError}`)
    )
  }
})

// The page brings its own query cache, so leaving the page discards what it loaded.
export const BoardPage = BoardPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(
    GetBoard.layer.pipe(Layer.provide(GetCards.layer)), GetCards.layer, GetChecklist.layer,
    MoveCard.layer, AddCard.layer, RenameCard.layer, ArchiveCard.layer, ToggleItem.layer, AddItem.layer, RetryColumn.layer,
    Query.layer()
  ))
)
