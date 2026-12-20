import { Array, Match, Option, Schema, pipe } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// COLUMN

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const COLUMNS: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const WIP_LIMIT = 3

export const columnName = (column: Column): string =>
  Match.value(column).pipe(
    Match.when('todo', () => 'To do'),
    Match.when('doing', () => 'Doing'),
    Match.when('done', () => 'Done'),
    Match.exhaustive,
  )

export const columnToLeft = (column: Column): Option.Option<Column> =>
  Match.value(column).pipe(
    Match.when('todo', () => Option.none<Column>()),
    Match.when('doing', () => Option.some<Column>('todo')),
    Match.when('done', () => Option.some<Column>('doing')),
    Match.exhaustive,
  )

export const columnToRight = (column: Column): Option.Option<Column> =>
  Match.value(column).pipe(
    Match.when('todo', () => Option.some<Column>('doing')),
    Match.when('doing', () => Option.some<Column>('done')),
    Match.when('done', () => Option.none<Column>()),
    Match.exhaustive,
  )

// ENTITIES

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
  ColumnLoading: {},
  ColumnFailed: { message: Schema.String },
  ColumnLoaded: { cards: Schema.Array(Card) },
})
export type ColumnState = typeof ColumnState.Type

export const ColumnSlot = Schema.Struct({
  state: ColumnState,
  latestRequestId: Schema.Number,
})
export type ColumnSlot = typeof ColumnSlot.Type

export const ChecklistState = defineTaggedUnion({
  ChecklistLoading: {},
  ChecklistFailed: { message: Schema.String },
  ChecklistLoaded: { items: Schema.Array(Item) },
})
export type ChecklistState = typeof ChecklistState.Type

export const ArchiveState = defineTaggedUnion({
  ArchiveLoading: {},
  ArchiveFailed: { message: Schema.String },
  ArchiveLoaded: { cards: Schema.Array(ArchivedCard) },
})
export type ArchiveState = typeof ArchiveState.Type

// PENDING WRITES

export const PendingWrite = defineTaggedUnion({
  PendingMove: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  PendingAdd: { opId: Schema.Number, title: Schema.String },
  PendingRename: {
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
  },
  PendingArchive: { opId: Schema.Number, cardId: Schema.Number },
  PendingToggle: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    confirmedDone: Schema.Boolean,
  },
  PendingAddItem: {
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
})
export type PendingWrite = typeof PendingWrite.Type

export const PendingRestore = Schema.Struct({
  opId: Schema.Number,
  cardId: Schema.Number,
})
export type PendingRestore = typeof PendingRestore.Type

// SHOWN BOARD

export const ShownCard = defineTaggedUnion({
  SavedCard: { card: Card },
  AddingCard: { opId: Schema.Number, title: Schema.String },
})
export type ShownCard = typeof ShownCard.Type

export type Columns<A> = Readonly<Record<Column, Option.Option<ReadonlyArray<A>>>>

export type CardLocation = Readonly<{ column: Column; index: number }>

const clamp = (index: number, length: number): number =>
  Math.max(0, Math.min(index, length))

export const locate = <A>(
  columns: Columns<A>,
  isTarget: (a: A) => boolean,
): Option.Option<CardLocation> =>
  Array.findFirst(COLUMNS, column =>
    pipe(
      columns[column],
      Option.flatMap(Array.findFirstIndex(isTarget)),
      Option.map(index => ({ column, index })),
    ),
  )

export const moveWithin = <A>(
  columns: Columns<A>,
  isTarget: (a: A) => boolean,
  toColumn: Column,
  toIndex: number,
): Columns<A> =>
  Option.match(locate(columns, isTarget), {
    onNone: () => columns,
    onSome: from =>
      Option.match(
        Option.all({
          fromCards: columns[from.column],
          toCards: columns[toColumn],
        }),
        {
          onNone: () => columns,
          onSome: ({ fromCards }) => {
            const moving = fromCards[from.index]
            if (moving === undefined) {
              return columns
            }
            const withoutMoving = {
              ...columns,
              [from.column]: Option.some(Array.remove(fromCards, from.index)),
            }
            return Option.match(withoutMoving[toColumn], {
              onNone: () => columns,
              onSome: targetCards => ({
                ...withoutMoving,
                [toColumn]: Option.some(
                  Array.insertAt(
                    targetCards,
                    clamp(toIndex, targetCards.length),
                    moving,
                  ).pipe(Option.getOrElse(() => targetCards)),
                ),
              }),
            })
          },
        },
      ),
  })

export const mapColumns = <A, B>(
  columns: Columns<A>,
  f: (cards: ReadonlyArray<A>, column: Column) => ReadonlyArray<B>,
): Columns<B> => ({
  todo: Option.map(columns.todo, cards => f(cards, 'todo')),
  doing: Option.map(columns.doing, cards => f(cards, 'doing')),
  done: Option.map(columns.done, cards => f(cards, 'done')),
})

export const confirmedColumns = (
  slots: Readonly<Record<Column, ColumnSlot>>,
): Columns<Card> => ({
  todo: loadedCards(slots.todo.state),
  doing: loadedCards(slots.doing.state),
  done: loadedCards(slots.done.state),
})

export const loadedCards = (
  state: ColumnState,
): Option.Option<ReadonlyArray<Card>> =>
  ColumnState.match(state, {
    ColumnLoading: () => Option.none(),
    ColumnFailed: () => Option.none(),
    ColumnLoaded: ({ cards }) => Option.some(cards),
  })

const isSavedWithId =
  (cardId: number) =>
  (shown: ShownCard): boolean =>
    ShownCard.match(shown, {
      SavedCard: ({ card }) => card.id === cardId,
      AddingCard: () => false,
    })

export const hasCardId =
  (cardId: number) =>
  (card: Card): boolean =>
    card.id === cardId

const applyWrite = (
  columns: Columns<ShownCard>,
  write: PendingWrite,
): Columns<ShownCard> =>
  PendingWrite.match(write, {
    PendingMove: ({ cardId, column, index }) =>
      moveWithin(columns, isSavedWithId(cardId), column, index),
    PendingAdd: ({ opId, title }) => ({
      ...columns,
      todo: Option.map(columns.todo, cards =>
        Array.append(cards, ShownCard.AddingCard({ opId, title })),
      ),
    }),
    PendingRename: ({ cardId, title }) =>
      mapColumns(columns, cards =>
        Array.map(cards, shown =>
          isSavedWithId(cardId)(shown) && shown._tag === 'SavedCard'
            ? ShownCard.SavedCard({ card: { ...shown.card, title } })
            : shown,
        ),
      ),
    PendingArchive: ({ cardId }) =>
      mapColumns(columns, cards =>
        Array.filter(cards, shown => !isSavedWithId(cardId)(shown)),
      ),
    PendingToggle: () => columns,
    PendingAddItem: () => columns,
  })

export type CountChange = Readonly<{ done: number; total: number }>

export const pendingCountChange = (
  writes: ReadonlyArray<PendingWrite>,
  cardId: number,
): CountChange => {
  const toggles = Array.flatMap(writes, write =>
    write._tag === 'PendingToggle' && write.cardId === cardId ? [write] : [],
  )
  const itemIds = Array.dedupe(Array.map(toggles, toggle => toggle.itemId))
  const doneChange = Array.reduce(itemIds, 0, (sum, itemId) => {
    const itemToggles = Array.filter(toggles, toggle => toggle.itemId === itemId)
    return Option.match(
      Option.all({
        first: Array.head(itemToggles),
        last: Array.last(itemToggles),
      }),
      {
        onNone: () => sum,
        onSome: ({ first, last }) =>
          sum + (last.done ? 1 : 0) - (first.confirmedDone ? 1 : 0),
      },
    )
  })
  const addedItems = Array.filter(
    writes,
    write => write._tag === 'PendingAddItem' && write.cardId === cardId,
  ).length
  return { done: doneChange, total: addedItems }
}

export const shownColumns = (
  slots: Readonly<Record<Column, ColumnSlot>>,
  writes: ReadonlyArray<PendingWrite>,
): Columns<ShownCard> => {
  const base = mapColumns(confirmedColumns(slots), cards =>
    Array.map(cards, card => ShownCard.SavedCard({ card })),
  )
  const moved = Array.reduce(writes, base, applyWrite)
  return mapColumns(moved, cards =>
    Array.map(cards, shown =>
      ShownCard.match(shown, {
        SavedCard: ({ card }) => {
          const change = pendingCountChange(writes, card.id)
          return ShownCard.SavedCard({
            card: {
              ...card,
              done: card.done + change.done,
              total: card.total + change.total,
            },
          })
        },
        AddingCard: () => shown,
      }),
    ),
  )
}

export const findShownCard = (
  columns: Columns<ShownCard>,
  cardId: number,
): Option.Option<Readonly<{ card: Card; location: CardLocation }>> =>
  Option.flatMap(locate(columns, isSavedWithId(cardId)), location =>
    pipe(
      columns[location.column],
      Option.flatMap(Array.get(location.index)),
      Option.flatMap(shown =>
        ShownCard.match(shown, {
          SavedCard: ({ card }) => Option.some({ card, location }),
          AddingCard: () => Option.none(),
        }),
      ),
    ),
  )

export const shownCount = (
  columns: Columns<ShownCard>,
  column: Column,
): Option.Option<number> => Option.map(columns[column], cards => cards.length)

// SHOWN CHECKLIST

export const ShownItem = defineTaggedUnion({
  SavedItem: { item: Item },
  AddingItem: { opId: Schema.Number, text: Schema.String },
})
export type ShownItem = typeof ShownItem.Type

export const shownItems = (
  items: ReadonlyArray<Item>,
  writes: ReadonlyArray<PendingWrite>,
  cardId: number,
): ReadonlyArray<ShownItem> => {
  const toggled = Array.map(items, item =>
    ShownItem.SavedItem({
      item: Array.reduce(writes, item, (current, write) =>
        write._tag === 'PendingToggle' &&
        write.cardId === cardId &&
        write.itemId === item.id
          ? { ...current, done: write.done }
          : current,
      ),
    }),
  )
  const adding = Array.flatMap(writes, write =>
    write._tag === 'PendingAddItem' && write.cardId === cardId
      ? [ShownItem.AddingItem({ opId: write.opId, text: write.text })]
      : [],
  )
  return Array.appendAll(toggled, adding)
}

// MOVES

export const MoveDirection = Schema.Literals(['left', 'right', 'up', 'down'])
export type MoveDirection = typeof MoveDirection.Type

export const MOVE_DIRECTIONS: ReadonlyArray<MoveDirection> = [
  'left',
  'right',
  'up',
  'down',
]

export const MoveAvailability = defineTaggedUnion({
  MoveHidden: {},
  MoveBlocked: {},
  MoveAvailable: { column: Column, index: Schema.Number },
})
export type MoveAvailability = typeof MoveAvailability.Type

const savedCount = (cards: ReadonlyArray<ShownCard>): number =>
  Array.filter(cards, shown => shown._tag === 'SavedCard').length

const sideways = (
  columns: Columns<ShownCard>,
  maybeNeighbor: Option.Option<Column>,
): MoveAvailability =>
  Option.match(maybeNeighbor, {
    onNone: () => MoveAvailability.MoveHidden(),
    onSome: neighbor =>
      Option.match(columns[neighbor], {
        onNone: () => MoveAvailability.MoveBlocked(),
        onSome: cards =>
          neighbor === 'doing' && cards.length >= WIP_LIMIT
            ? MoveAvailability.MoveBlocked()
            : MoveAvailability.MoveAvailable({
                column: neighbor,
                index: savedCount(cards),
              }),
      }),
  })

const isSavedAt = (
  cards: ReadonlyArray<ShownCard>,
  index: number,
): boolean =>
  Option.match(Array.get(cards, index), {
    onNone: () => false,
    onSome: shown => shown._tag === 'SavedCard',
  })

export const moveAvailability = (
  columns: Columns<ShownCard>,
  location: CardLocation,
  direction: MoveDirection,
): MoveAvailability => {
  const cards = Option.getOrElse(
    columns[location.column],
    (): ReadonlyArray<ShownCard> => [],
  )
  const within = (index: number): MoveAvailability =>
    isSavedAt(cards, index)
      ? MoveAvailability.MoveAvailable({ column: location.column, index })
      : MoveAvailability.MoveHidden()
  return Match.value(direction).pipe(
    Match.when('left', () => sideways(columns, columnToLeft(location.column))),
    Match.when('right', () =>
      sideways(columns, columnToRight(location.column)),
    ),
    Match.when('up', () => within(location.index - 1)),
    Match.when('down', () => within(location.index + 1)),
    Match.exhaustive,
  )
}
