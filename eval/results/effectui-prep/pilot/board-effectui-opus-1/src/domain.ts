import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import * as Api from "./api.js"

// -- the API ---------------------------------------------------------------

/** Any rejection of the backend, with the message it gave. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  reason: Schema.String
}) {}

const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

/** Calls the backend, turning a rejection into an `ApiError`. */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: f, catch: (cause) => new ApiError({ reason: reasonOf(cause) }) })

// -- columns ---------------------------------------------------------------

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type

export const columns: ReadonlyArray<Column> = ["todo", "doing", "done"]
export const columnName: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

/** The content of a card, as the server sends it. */
export const CardData = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type CardData = typeof CardData.Type

/**
 * A row of a column as the screen keeps it. The server sends plain cards; the
 * flags only ever come from optimistic patches:
 *
 * - `adding`: a card the server hasn't given an id yet (its id is negative).
 * - `hidden`: the card is still in this column on the server, but a pending
 *   move or archive took it off the screen. Its content keeps following the
 *   card's other pending writes, and a declined move shows it again.
 * - `toggles` and `adds`: pending checklist writes, counted into `done` and
 *   `total` on screen. A toggle records the item's value on the server, so a
 *   later toggle of the same item replaces it instead of adding to it, and a
 *   declined one leaves the count matching the checklist.
 * - `ref`: a card moved here and not yet confirmed. It shows the content of
 *   the hidden row it came from, so a declined rename or toggle that was
 *   issued before the move still goes back. Its own fields are a fallback.
 */
export const Row = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
  adding: Schema.optionalKey(Schema.Boolean),
  hidden: Schema.optionalKey(Schema.Boolean),
  ref: Schema.optionalKey(Schema.Boolean),
  /** Pending toggles of the card's items: the value each is set to, and its value on the server. */
  toggles: Schema.optionalKey(Schema.Array(Schema.Struct({
    itemId: Schema.Number,
    to: Schema.Boolean,
    server: Schema.Boolean
  }))),
  /** Pending item adds. */
  adds: Schema.optionalKey(Schema.Number)
})
export type Row = typeof Row.Type
type Rows = ReadonlyArray<Row>

// Shared by other people, so nothing is kept once the page that shows it is
// gone: opening the board again loads it again.
export class GetColumn extends Query.Service<GetColumn>()("board/GetColumn", {
  args: { column: Column },
  success: Schema.Array(Row),
  error: ApiError,
  staleTime: "15 seconds",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(({ column }) => call(() => Api.fetchCards(column)))
}

// -- the checklist ------------------------------------------------------------

export const Item = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
  adding: Schema.optionalKey(Schema.Boolean),
  /** Set by a pending toggle: the item's value on the server. */
  server: Schema.optionalKey(Schema.Boolean)
})
export type Item = typeof Item.Type

export class GetChecklist extends Query.Service<GetChecklist>()("board/GetChecklist", {
  args: { id: Schema.Number },
  success: Schema.Array(Item),
  error: ApiError,
  staleTime: "15 seconds",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => Api.fetchChecklist(id)))
}

// -- the archive -------------------------------------------------------------

export const ArchivedCard = Schema.Struct({ id: Schema.Number, title: Schema.String })
export type ArchivedCard = typeof ArchivedCard.Type

export class GetArchived extends Query.Service<GetArchived>()("board/GetArchived", {
  success: Schema.Array(ArchivedCard),
  error: ApiError,
  staleTime: "15 seconds",
  idleTimeToLive: 0
}) {
  static readonly layer = this.toLayer(() => call(() => Api.fetchArchived()))
}

// -- pure edits of rows, used by the optimistic patches -------------------------

const isCard = (id: number) => (row: Row) => row.id === id && row.adding !== true

/** Where the `index`-th row on screen sits in `rows`; the end if there is none. */
const screenPosition = (rows: Rows, index: number): number => {
  let seen = 0
  for (let k = 0; k < rows.length; k++) {
    if (rows[k]!.hidden === true) continue
    if (seen === index) return k
    seen++
  }
  return rows.length
}

/** Takes a card off the screen: its server row is hidden, a moved-in copy dropped. */
export const takeOff = (id: number) => (rows: Rows): Rows =>
  rows.flatMap((row) => !isCard(id)(row) ? [row] : row.ref === true ? [] : [{ ...row, hidden: true }])

/** Puts a card at `index` of the screen: its own row if the column holds one, else a copy. */
export const putAt = (id: number, index: number, fallback: CardData) => (rows: Rows): Rows => {
  const existing = rows.find(isCard(id))
  const rest = rows.filter((row) => !isCard(id)(row))
  const row: Row = existing === undefined
    ? { id, title: fallback.title, done: fallback.done, total: fallback.total, ref: true }
    : { ...existing, hidden: false }
  const at = screenPosition(rest, index)
  return [...rest.slice(0, at), row, ...rest.slice(at)]
}

/** Changes a card's content wherever it is kept. */
export const editCard = (id: number, f: (row: Row) => Row) => (rows: Rows): Rows =>
  rows.some(isCard(id)) ? rows.map((row) => isCard(id)(row) ? f(row) : row) : rows

export const toggleItemOf = (itemId: number, to: boolean) => (items: ReadonlyArray<Item>): ReadonlyArray<Item> =>
  items.map((item) =>
    item.id === itemId && item.adding !== true ? { ...item, done: to, server: item.server ?? item.done } : item
  )

export const countToggle = (itemId: number, to: boolean, server: boolean) => (row: Row): Row => ({
  ...row,
  toggles: [...(row.toggles ?? []).filter((t) => t.itemId !== itemId), { itemId, to, server }]
})
export const countAdd = (row: Row): Row => ({ ...row, adds: (row.adds ?? 0) + 1 })

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n))

const counts = (row: Row): { readonly done: number; readonly total: number } => {
  const total = row.total + (row.adds ?? 0)
  const delta = (row.toggles ?? []).reduce((n, t) => n + (t.to ? 1 : 0) - (t.server ? 1 : 0), 0)
  return { done: clamp(row.done + delta, total), total }
}

// -- the board as shown -------------------------------------------------------------

export interface ShownCard {
  readonly id: number
  readonly title: string
  readonly done: number
  readonly total: number
  readonly adding: boolean
}

/** The rows on screen, with moved-in copies showing the content of the row they came from. */
export const shownRows = (all: ReadonlyArray<Rows>, rows: Rows): ReadonlyArray<ShownCard> => {
  const source = (id: number): Row | undefined => {
    let found: Row | undefined
    for (const list of all) {
      for (const row of list) {
        if (row.id === id && row.adding !== true && row.ref !== true) {
          if (row.hidden !== true) return row
          found ??= row
        }
      }
    }
    return found
  }
  return rows.filter((row) => row.hidden !== true).map((row) => {
    const content = row.ref === true ? source(row.id) ?? row : row
    const { done, total } = counts(content)
    return {
      id: row.id,
      title: content.title,
      done,
      total,
      adding: row.adding === true
    }
  })
}
