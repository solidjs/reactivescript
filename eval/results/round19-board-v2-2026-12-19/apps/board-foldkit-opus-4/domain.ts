import { Array, Option, Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// COLUMN

export const ColumnId = Schema.Literals(['todo', 'doing', 'done'])
export type ColumnId = typeof ColumnId.Type

export const COLUMN_IDS: ReadonlyArray<ColumnId> = ['todo', 'doing', 'done']

export const WIP_LIMIT = 3

const COLUMN_NAMES: Readonly<Record<ColumnId, string>> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}

export const columnName = (column: ColumnId): string => COLUMN_NAMES[column]

export const parseColumnId = (value: string): Option.Option<ColumnId> =>
  Schema.decodeUnknownOption(ColumnId)(value)

export const neighbourColumn = (
  column: ColumnId,
  step: -1 | 1,
): Option.Option<ColumnId> =>
  Array.get(COLUMN_IDS, COLUMN_IDS.indexOf(column) + step)

// CARD

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

export const Item = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
export type Item = typeof Item.Type

export const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type ArchivedCard = typeof ArchivedCard.Type

// COLUMN STATE

export const ColumnState = defineTaggedUnion({
  ColumnLoading: { requestId: Schema.Number },
  ColumnFailed: { error: Schema.String },
  ColumnLoaded: { cards: Schema.Array(Card) },
})
export type ColumnState = typeof ColumnState.Type

export const Columns = Schema.Struct({
  todo: ColumnState,
  doing: ColumnState,
  done: ColumnState,
})
export type Columns = typeof Columns.Type

// PENDING WRITES

export const BoardOp = defineTaggedUnion({
  MoveOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: ColumnId,
    index: Schema.Number,
  },
  RenameOp: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  ArchiveOp: { opId: Schema.Number, cardId: Schema.Number },
  AddCardOp: { opId: Schema.Number, title: Schema.String },
  ToggleOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    priorDone: Schema.Boolean,
  },
  AddItemOp: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
})
export type BoardOp = typeof BoardOp.Type

// CARD LIST HELPERS

const insertClamped = (
  cards: ReadonlyArray<Card>,
  index: number,
  card: Card,
): ReadonlyArray<Card> => {
  const at = Math.max(0, Math.min(index, cards.length))
  return [...cards.slice(0, at), card, ...cards.slice(at)]
}

const loadedCards = (state: ColumnState): Option.Option<ReadonlyArray<Card>> =>
  state._tag === 'ColumnLoaded' ? Option.some(state.cards) : Option.none()

const withColumn = (
  columns: Columns,
  column: ColumnId,
  state: ColumnState,
): Columns => ({ ...columns, [column]: state })

const mapLoaded = (
  columns: Columns,
  f: (cards: ReadonlyArray<Card>, column: ColumnId) => ReadonlyArray<Card>,
): Columns =>
  Array.reduce(COLUMN_IDS, columns, (acc, column) =>
    Option.match(loadedCards(acc[column]), {
      onNone: () => acc,
      onSome: cards =>
        withColumn(
          acc,
          column,
          ColumnState.ColumnLoaded({ cards: f(cards, column) }),
        ),
    }),
  )

export const findCard = (
  columns: Columns,
  cardId: number,
): Option.Option<{ card: Card; column: ColumnId; index: number }> =>
  Array.findFirst(COLUMN_IDS, column =>
    Option.flatMap(loadedCards(columns[column]), cards =>
      Option.map(
        Array.findFirstIndex(cards, card => card.id === cardId),
        index => ({ card: cards[index] as Card, column, index }),
      ),
    ),
  )

export const updateCard = (
  columns: Columns,
  cardId: number,
  f: (card: Card) => Card,
): Columns =>
  mapLoaded(columns, cards =>
    Array.map(cards, card => (card.id === cardId ? f(card) : card)),
  )

export const removeCard = (columns: Columns, cardId: number): Columns =>
  mapLoaded(columns, cards => Array.filter(cards, card => card.id !== cardId))

export const moveCard = (
  columns: Columns,
  cardId: number,
  column: ColumnId,
  index: number,
): Columns =>
  Option.match(findCard(columns, cardId), {
    onNone: () => columns,
    onSome: found =>
      Option.match(loadedCards(columns[column]), {
        onNone: () => columns,
        onSome: () => {
          const without = removeCard(columns, cardId)
          return Option.match(loadedCards(without[column]), {
            onNone: () => columns,
            onSome: cards =>
              withColumn(
                without,
                column,
                ColumnState.ColumnLoaded({
                  cards: insertClamped(cards, index, found.card),
                }),
              ),
          })
        },
      }),
  })

export const appendCard = (
  columns: Columns,
  column: ColumnId,
  card: Card,
): Columns =>
  Option.match(findCard(columns, card.id), {
    onSome: () => columns,
    onNone: () =>
      mapLoaded(columns, (cards, each) =>
        each === column ? [...cards, card] : cards,
      ),
  })

// SHOWN BOARD

export type AddingCard = Readonly<{ opId: number; title: string }>

export type ShownBoard = Readonly<{
  columns: Columns
  adding: ReadonlyArray<AddingCard>
}>

const itemKey = (cardId: number, itemId: number): string =>
  `${cardId}:${itemId}`

const asCount = (done: boolean): number => (done ? 1 : 0)

/** The board as shown: the server's last answer with every write still in the
 *  air applied on top, in the order they were made. */
export const shownBoard = (
  columns: Columns,
  ops: ReadonlyArray<BoardOp>,
): ShownBoard => {
  const initial: Readonly<{
    columns: Columns
    adding: ReadonlyArray<AddingCard>
    itemDone: Readonly<Record<string, boolean>>
  }> = { columns, adding: [], itemDone: {} }

  const folded = Array.reduce(ops, initial, (state, op) =>
    BoardOp.match(op, {
      MoveOp: ({ cardId, column, index }) => ({
        ...state,
        columns: moveCard(state.columns, cardId, column, index),
      }),
      RenameOp: ({ cardId, title }) => ({
        ...state,
        columns: updateCard(state.columns, cardId, card => ({
          ...card,
          title,
        })),
      }),
      ArchiveOp: ({ cardId }) => ({
        ...state,
        columns: removeCard(state.columns, cardId),
      }),
      AddCardOp: ({ opId, title }) => ({
        ...state,
        adding: [...state.adding, { opId, title }],
      }),
      ToggleOp: ({ cardId, itemId, done, priorDone }) => {
        const key = itemKey(cardId, itemId)
        const current = state.itemDone[key] ?? priorDone
        const delta = asCount(done) - asCount(current)
        return {
          ...state,
          itemDone: { ...state.itemDone, [key]: done },
          columns: updateCard(state.columns, cardId, card => ({
            ...card,
            done: card.done + delta,
          })),
        }
      },
      AddItemOp: ({ cardId }) => ({
        ...state,
        columns: updateCard(state.columns, cardId, card => ({
          ...card,
          total: card.total + 1,
        })),
      }),
    }),
  )

  return { columns: folded.columns, adding: folded.adding }
}

export const shownCards = (
  board: ShownBoard,
  column: ColumnId,
): ReadonlyArray<Card> =>
  Option.getOrElse(loadedCards(board.columns[column]), () => [])

export const isLoaded = (board: ShownBoard, column: ColumnId): boolean =>
  board.columns[column]._tag === 'ColumnLoaded'

// SHOWN CHECKLIST

export type ShownItem =
  | Readonly<{ _tag: 'SavedItem'; item: Item }>
  | Readonly<{ _tag: 'AddingItem'; opId: number; text: string }>

const addingItem = (opId: number, text: string): ShownItem => ({
  _tag: 'AddingItem',
  opId,
  text,
})

export const shownChecklist = (
  items: ReadonlyArray<Item>,
  cardId: number,
  ops: ReadonlyArray<BoardOp>,
): ReadonlyArray<ShownItem> =>
  Array.reduce(
    ops,
    Array.map(items, (item): ShownItem => ({ _tag: 'SavedItem', item })),
    (shown: ReadonlyArray<ShownItem>, op): ReadonlyArray<ShownItem> =>
      BoardOp.matchOrElse(op, {
        ToggleOp: toggle =>
          toggle.cardId !== cardId
            ? shown
            : Array.map(shown, row =>
                row._tag === 'SavedItem' && row.item.id === toggle.itemId
                  ? { ...row, item: { ...row.item, done: toggle.done } }
                  : row,
              ),
        AddItemOp: add =>
          add.cardId !== cardId
            ? shown
            : [
                ...shown,
                addingItem(add.opId, add.text),
              ],
      }, () => shown),
  )
