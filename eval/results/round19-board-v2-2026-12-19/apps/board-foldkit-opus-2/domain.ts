import { Array, Option, Schema, pipe } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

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

// REMOTE STATE

export const ColumnState = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(Card) },
})
export type ColumnState = typeof ColumnState.Type

export const ColumnSlot = Schema.Struct({
  state: ColumnState,
  latestRequestId: Schema.Number,
})
export type ColumnSlot = typeof ColumnSlot.Type

export const Columns = Schema.Struct({
  todo: ColumnSlot,
  doing: ColumnSlot,
  done: ColumnSlot,
})
export type Columns = typeof Columns.Type

export const ChecklistState = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: {},
})
export type ChecklistState = typeof ChecklistState.Type

export const CachedChecklist = Schema.Struct({
  cardId: Schema.Number,
  items: Schema.Array(Item),
})
export type CachedChecklist = typeof CachedChecklist.Type

// PENDING WRITES

export const PendingOp = defineTaggedUnion({
  Move: {
    opId: Schema.Number,
    cardId: Schema.Number,
    fromColumn: Column,
    column: Column,
    index: Schema.Number,
  },
  Rename: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  AddCard: { opId: Schema.Number, title: Schema.String },
  Archive: { opId: Schema.Number, cardId: Schema.Number },
  Toggle: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  AddItem: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
})
export type PendingOp = typeof PendingOp.Type

// SHOWN STATE

export type ShownColumns = Readonly<
  Record<Column, Option.Option<ReadonlyArray<Card>>>
>

export type CardLocation = Readonly<{
  column: Column
  index: number
  card: Card
}>

export type ShownItem =
  | Readonly<{ _tag: 'Saved'; id: number; text: string; done: boolean }>
  | Readonly<{ _tag: 'Adding'; opId: number; text: string }>

export const loadedCards = (
  state: ColumnState,
): Option.Option<ReadonlyArray<Card>> =>
  ColumnState.match(state, {
    Loading: () => Option.none(),
    Failed: () => Option.none(),
    Loaded: ({ cards }) => Option.some(cards),
  })

export const baseColumns = (columns: Columns): ShownColumns => ({
  todo: loadedCards(columns.todo.state),
  doing: loadedCards(columns.doing.state),
  done: loadedCards(columns.done.state),
})

export const findCard = (
  columns: ShownColumns,
  cardId: number,
): Option.Option<CardLocation> =>
  Array.findFirst(COLUMNS, column =>
    pipe(
      columns[column],
      Option.flatMap(cards =>
        Array.findFirstIndex(cards, card => card.id === cardId),
      ),
      Option.flatMap(index =>
        pipe(
          columns[column],
          Option.flatMap(cards => Array.get(cards, index)),
          Option.map(card => ({ column, index, card })),
        ),
      ),
    ),
  )

const setColumn = (
  columns: ShownColumns,
  column: Column,
  cards: ReadonlyArray<Card>,
): ShownColumns => ({
  todo: column === 'todo' ? Option.some(cards) : columns.todo,
  doing: column === 'doing' ? Option.some(cards) : columns.doing,
  done: column === 'done' ? Option.some(cards) : columns.done,
})

const insertAt = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> => {
  const clamped = Math.max(0, Math.min(index, items.length))
  return [...items.slice(0, clamped), item, ...items.slice(clamped)]
}

export const moveCardIn = (
  columns: ShownColumns,
  cardId: number,
  column: Column,
  index: number,
): ShownColumns =>
  Option.match(findCard(columns, cardId), {
    onNone: () => columns,
    onSome: located =>
      Option.match(columns[column], {
        onNone: () => columns,
        onSome: () => {
          const withoutCard = setColumn(
            columns,
            located.column,
            pipe(
              columns[located.column],
              Option.getOrElse((): ReadonlyArray<Card> => []),
              Array.filter(card => card.id !== cardId),
            ),
          )
          return setColumn(
            withoutCard,
            column,
            insertAt(
              Option.getOrElse(
                withoutCard[column],
                (): ReadonlyArray<Card> => [],
              ),
              index,
              located.card,
            ),
          )
        },
      }),
  })

export const mapCard = (
  columns: ShownColumns,
  cardId: number,
  f: (card: Card) => Card,
): ShownColumns => ({
  todo: Option.map(columns.todo, Array.map(card => (card.id === cardId ? f(card) : card))),
  doing: Option.map(columns.doing, Array.map(card => (card.id === cardId ? f(card) : card))),
  done: Option.map(columns.done, Array.map(card => (card.id === cardId ? f(card) : card))),
})

export const removeCard = (
  columns: ShownColumns,
  cardId: number,
): ShownColumns => ({
  todo: Option.map(columns.todo, Array.filter(card => card.id !== cardId)),
  doing: Option.map(columns.doing, Array.filter(card => card.id !== cardId)),
  done: Option.map(columns.done, Array.filter(card => card.id !== cardId)),
})

export const appendCard = (
  columns: ShownColumns,
  column: Column,
  card: Card,
): ShownColumns =>
  Option.isSome(findCard(columns, card.id))
    ? columns
    : Option.match(columns[column], {
        onNone: () => columns,
        onSome: cards => setColumn(columns, column, Array.append(cards, card)),
      })

export const toColumns = (
  columns: Columns,
  shown: ShownColumns,
): Columns => ({
  todo: toSlot(columns.todo, shown.todo),
  doing: toSlot(columns.doing, shown.doing),
  done: toSlot(columns.done, shown.done),
})

const toSlot = (
  slot: ColumnSlot,
  maybeCards: Option.Option<ReadonlyArray<Card>>,
): ColumnSlot =>
  Option.match(maybeCards, {
    onNone: () => slot,
    onSome: cards => ({
      state: ColumnState.Loaded({ cards }),
      latestRequestId: slot.latestRequestId,
    }),
  })

// CHECKLIST

export const cachedItems = (
  checklists: ReadonlyArray<CachedChecklist>,
  cardId: number,
): Option.Option<ReadonlyArray<Item>> =>
  pipe(
    Array.findFirst(checklists, checklist => checklist.cardId === cardId),
    Option.map(checklist => checklist.items),
  )

export const upsertChecklist = (
  checklists: ReadonlyArray<CachedChecklist>,
  cardId: number,
  items: ReadonlyArray<Item>,
): ReadonlyArray<CachedChecklist> =>
  Array.append(
    Array.filter(checklists, checklist => checklist.cardId !== cardId),
    { cardId, items },
  )

export const shownItems = (
  checklists: ReadonlyArray<CachedChecklist>,
  ops: ReadonlyArray<PendingOp>,
  cardId: number,
): Option.Option<ReadonlyArray<ShownItem>> =>
  Option.map(cachedItems(checklists, cardId), items => {
    const saved = Array.reduce(
      ops,
      Array.map(
        items,
        (item): ShownItem => ({
          _tag: 'Saved',
          id: item.id,
          text: item.text,
          done: item.done,
        }),
      ),
      (shown, op) =>
        op._tag === 'Toggle' && op.cardId === cardId
          ? Array.map(shown, item =>
              item._tag === 'Saved' && item.id === op.itemId
                ? { _tag: 'Saved' as const, id: item.id, text: item.text, done: op.done }
                : item,
            )
          : shown,
    )
    const adding = Array.flatMap(ops, (op): ReadonlyArray<ShownItem> =>
      op._tag === 'AddItem' && op.cardId === cardId
        ? [{ _tag: 'Adding', opId: op.opId, text: op.text }]
        : [],
    )
    return Array.appendAll(saved, adding)
  })

const countDone = (items: ReadonlyArray<ShownItem | Item>): number =>
  Array.reduce(items, 0, (count, item) =>
    'done' in item && item.done ? count + 1 : count,
  )

const adjustCounts = (
  card: Card,
  checklists: ReadonlyArray<CachedChecklist>,
  ops: ReadonlyArray<PendingOp>,
): Card => {
  const addingCount = Array.reduce(ops, 0, (count, op) =>
    op._tag === 'AddItem' && op.cardId === card.id ? count + 1 : count,
  )
  const doneDelta = Option.match(cachedItems(checklists, card.id), {
    onNone: () => 0,
    onSome: items =>
      Option.match(shownItems(checklists, ops, card.id), {
        onNone: () => 0,
        onSome: shown => countDone(shown) - countDone(items),
      }),
  })
  return doneDelta === 0 && addingCount === 0
    ? card
    : {
        id: card.id,
        title: card.title,
        done: card.done + doneDelta,
        total: card.total + addingCount,
      }
}

// BOARD AS SHOWN

export const applyOp = (columns: ShownColumns, op: PendingOp): ShownColumns =>
  PendingOp.match(op, {
    Move: ({ cardId, column, index }) =>
      moveCardIn(columns, cardId, column, index),
    Rename: ({ cardId, title }) =>
      mapCard(columns, cardId, card => ({
        id: card.id,
        title,
        done: card.done,
        total: card.total,
      })),
    Archive: ({ cardId }) => removeCard(columns, cardId),
    AddCard: () => columns,
    Toggle: () => columns,
    AddItem: () => columns,
  })

export const shownColumns = (
  columns: Columns,
  ops: ReadonlyArray<PendingOp>,
  checklists: ReadonlyArray<CachedChecklist>,
): ShownColumns => {
  const structural = Array.reduce(ops, baseColumns(columns), applyOp)
  const withCounts = (
    maybeCards: Option.Option<ReadonlyArray<Card>>,
  ): Option.Option<ReadonlyArray<Card>> =>
    Option.map(
      maybeCards,
      Array.map(card => adjustCounts(card, checklists, ops)),
    )
  return {
    todo: withCounts(structural.todo),
    doing: withCounts(structural.doing),
    done: withCounts(structural.done),
  }
}

export type AddingCard = Readonly<{ opId: number; title: string }>

export const addingCards = (
  ops: ReadonlyArray<PendingOp>,
): ReadonlyArray<AddingCard> =>
  Array.flatMap(ops, (op): ReadonlyArray<AddingCard> =>
    op._tag === 'AddCard' ? [{ opId: op.opId, title: op.title }] : [],
  )

export const nextColumn = (
  column: Column,
  direction: 'left' | 'right',
): Option.Option<Column> =>
  pipe(
    Array.findFirstIndex(COLUMNS, candidate => candidate === column),
    Option.flatMap(index =>
      Array.get(COLUMNS, direction === 'left' ? index - 1 : index + 1),
    ),
  )
