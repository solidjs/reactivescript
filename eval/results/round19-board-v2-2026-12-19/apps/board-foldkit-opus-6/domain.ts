import { Array, Option, Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

// COLUMN

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const COLUMNS: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const columnName = (column: Column): string =>
  column === 'todo' ? 'To do' : column === 'doing' ? 'Doing' : 'Done'

export const WIP_LIMIT = 3

// CARD

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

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

// CHECKLIST

export const Item = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
export type Item = typeof Item.Type

export const ChecklistState = defineTaggedUnion({
  ChecklistLoading: { requestId: Schema.Number },
  ChecklistFailed: { error: Schema.String },
  ChecklistLoaded: { items: Schema.Array(Item) },
})
export type ChecklistState = typeof ChecklistState.Type

// PENDING WRITES

export const BoardOp = defineTaggedUnion({
  MoveOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  AddCardOp: { opId: Schema.Number, title: Schema.String },
  RenameOp: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  ArchiveOp: { opId: Schema.Number, cardId: Schema.Number },
  ToggleOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    from: Schema.Boolean,
    to: Schema.Boolean,
  },
  AddItemOp: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
})
export type BoardOp = typeof BoardOp.Type

// DISPLAY

export type ShownCard = Readonly<{
  key: string
  maybeId: Option.Option<number>
  title: string
  done: number
  total: number
}>

export type ShownColumns = Readonly<
  Record<Column, Option.Option<ReadonlyArray<ShownCard>>>
>

export type ShownItem = Readonly<{
  key: string
  maybeId: Option.Option<number>
  text: string
  done: boolean
}>

const shownFromCard = (card: Card): ShownCard => ({
  key: `card-${card.id}`,
  maybeId: Option.some(card.id),
  title: card.title,
  done: card.done,
  total: card.total,
})

const hasId =
  (id: number) =>
  (card: ShownCard): boolean =>
    Option.contains(card.maybeId, id)

const loadedCards = (
  state: ColumnState,
): Option.Option<ReadonlyArray<Card>> =>
  ColumnState.match(state, {
    ColumnLoading: () => Option.none(),
    ColumnFailed: () => Option.none(),
    ColumnLoaded: ({ cards }) => Option.some(cards),
  })

const mapColumns = (
  shown: ShownColumns,
  f: (cards: ReadonlyArray<ShownCard>) => ReadonlyArray<ShownCard>,
): ShownColumns => ({
  todo: Option.map(shown.todo, f),
  doing: Option.map(shown.doing, f),
  done: Option.map(shown.done, f),
})

const mapCard = (
  shown: ShownColumns,
  id: number,
  f: (card: ShownCard) => ShownCard,
): ShownColumns =>
  mapColumns(shown, cards =>
    Array.map(cards, card => (hasId(id)(card) ? f(card) : card)),
  )

export const findCard = (
  shown: ShownColumns,
  id: number,
): Option.Option<Readonly<{ column: Column; index: number; card: ShownCard }>> =>
  Array.findFirst(COLUMNS, column =>
    Option.flatMap(shown[column], cards =>
      Option.map(Array.findFirstIndex(cards, hasId(id)), index => ({
        column,
        index,
        card: cards[index]!,
      })),
    ),
  )

const insertAt = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> => {
  const clamped = Math.max(0, Math.min(index, items.length))
  return [...items.slice(0, clamped), item, ...items.slice(clamped)]
}

const moveShown = (
  shown: ShownColumns,
  id: number,
  column: Column,
  index: number,
): ShownColumns =>
  Option.match(findCard(shown, id), {
    onNone: () => shown,
    onSome: found => {
      const removed = mapColumns(shown, cards =>
        Array.filter(cards, card => !hasId(id)(card)),
      )
      return {
        ...removed,
        [column]: Option.map(removed[column], cards =>
          insertAt(cards, index, found.card),
        ),
      }
    },
  })

const applyOp = (shown: ShownColumns, op: BoardOp): ShownColumns =>
  BoardOp.match(op, {
    MoveOp: ({ cardId, column, index }) =>
      moveShown(shown, cardId, column, index),
    AddCardOp: ({ opId, title }) => ({
      ...shown,
      todo: Option.map(shown.todo, cards => [
        ...cards,
        {
          key: `adding-${opId}`,
          maybeId: Option.none(),
          title,
          done: 0,
          total: 0,
        },
      ]),
    }),
    RenameOp: ({ cardId, title }) =>
      mapCard(shown, cardId, card => ({ ...card, title })),
    ArchiveOp: ({ cardId }) =>
      mapColumns(shown, cards => Array.filter(cards, card => !hasId(cardId)(card))),
    ToggleOp: ({ cardId, from, to }) =>
      mapCard(shown, cardId, card => ({
        ...card,
        done: card.done + Number(to) - Number(from),
      })),
    AddItemOp: ({ cardId }) =>
      mapCard(shown, cardId, card => ({ ...card, total: card.total + 1 })),
  })

export const showColumns = (
  columns: Columns,
  ops: ReadonlyArray<BoardOp>,
): ShownColumns =>
  Array.reduce(
    ops,
    {
      todo: Option.map(loadedCards(columns.todo), Array.map(shownFromCard)),
      doing: Option.map(loadedCards(columns.doing), Array.map(shownFromCard)),
      done: Option.map(loadedCards(columns.done), Array.map(shownFromCard)),
    } satisfies ShownColumns as ShownColumns,
    applyOp,
  )

export const showItems = (
  items: ReadonlyArray<Item>,
  cardId: number,
  ops: ReadonlyArray<BoardOp>,
): ReadonlyArray<ShownItem> =>
  Array.reduce(
    ops,
    Array.map(
      items,
      (item): ShownItem => ({
        key: `item-${item.id}`,
        maybeId: Option.some(item.id),
        text: item.text,
        done: item.done,
      }),
    ),
    (shown, op) =>
      BoardOp.match(op, {
        MoveOp: () => shown,
        AddCardOp: () => shown,
        RenameOp: () => shown,
        ArchiveOp: () => shown,
        ToggleOp: ({ cardId: opCardId, itemId, to }) =>
          opCardId === cardId
            ? Array.map(shown, item =>
                Option.contains(item.maybeId, itemId)
                  ? { ...item, done: to }
                  : item,
              )
            : shown,
        AddItemOp: ({ opId, cardId: opCardId, text }) =>
          opCardId === cardId
            ? [
                ...shown,
                {
                  key: `adding-${opId}`,
                  maybeId: Option.none(),
                  text,
                  done: false,
                },
              ]
            : shown,
      }),
  )

// CONFIRMED STATE

const modifyLoadedCards = (
  state: ColumnState,
  f: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card>,
): ColumnState =>
  ColumnState.match(state, {
    ColumnLoading: () => state,
    ColumnFailed: () => state,
    ColumnLoaded: ({ cards }) => ColumnState.ColumnLoaded({ cards: f(cards) }),
  })

export const modifyAllCards = (
  columns: Columns,
  f: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card>,
): Columns =>
  modifyFields(columns, {
    todo: state => modifyLoadedCards(state, f),
    doing: state => modifyLoadedCards(state, f),
    done: state => modifyLoadedCards(state, f),
  })

export const modifyConfirmedCard = (
  columns: Columns,
  id: number,
  f: (card: Card) => Card,
): Columns =>
  modifyAllCards(columns, cards =>
    Array.map(cards, card => (card.id === id ? f(card) : card)),
  )

export const moveConfirmedCard = (
  columns: Columns,
  id: number,
  column: Column,
  index: number,
): Columns => {
  const maybeCard = Array.findFirst(COLUMNS, from =>
    Option.flatMap(loadedCards(columns[from]), cards =>
      Array.findFirst(cards, card => card.id === id),
    ),
  )
  return Option.match(maybeCard, {
    onNone: () => columns,
    onSome: moved => {
      const removed = modifyAllCards(columns, cards =>
        Array.filter(cards, card => card.id !== id),
      )
      return {
        ...removed,
        [column]: modifyLoadedCards(removed[column], cards =>
          insertAt(cards, index, moved),
        ),
      }
    },
  })
}

export const appendConfirmedCard = (
  columns: Columns,
  column: Column,
  card: Card,
): Columns => ({
  ...columns,
  [column]: modifyLoadedCards(columns[column], cards => [...cards, card]),
})

export const removeConfirmedCard = (columns: Columns, id: number): Columns =>
  modifyAllCards(columns, cards => Array.filter(cards, card => card.id !== id))
