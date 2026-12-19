import { Array, Option, Schema, pipe } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

// COLUMN

export const ColumnId = Schema.Literals(['todo', 'doing', 'done'])
export type ColumnId = typeof ColumnId.Type

export const columnIds: ReadonlyArray<ColumnId> = ['todo', 'doing', 'done']

export const columnName = (column: ColumnId): string =>
  ({ todo: 'To do', doing: 'Doing', done: 'Done' })[column]

export const columnToLeft = (column: ColumnId): Option.Option<ColumnId> =>
  ({
    todo: Option.none<ColumnId>(),
    doing: Option.some<ColumnId>('todo'),
    done: Option.some<ColumnId>('doing'),
  })[column]

export const columnToRight = (column: ColumnId): Option.Option<ColumnId> =>
  ({
    todo: Option.some<ColumnId>('doing'),
    doing: Option.some<ColumnId>('done'),
    done: Option.none<ColumnId>(),
  })[column]

export const DOING_LIMIT = 3

// CARD

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

export const ColumnState = defineTaggedUnion({
  ColumnLoading: {},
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

export const Checklist = Schema.Struct({
  cardId: Schema.Number,
  items: Schema.Array(Item),
})
export type Checklist = typeof Checklist.Type

// OPERATION

export const OpStatus = Schema.Literals(['Pending', 'Confirmed'])
export type OpStatus = typeof OpStatus.Type

export const BoardOp = defineTaggedUnion({
  MoveOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: ColumnId,
    index: Schema.Number,
    status: OpStatus,
  },
  AddingCardOp: { opId: Schema.Number, title: Schema.String },
  AddedCardOp: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  RenameOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
    status: OpStatus,
  },
  ArchiveOp: { opId: Schema.Number, cardId: Schema.Number, status: OpStatus },
})
export type BoardOp = typeof BoardOp.Type

export const ItemOp = defineTaggedUnion({
  ToggleOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  AddingItemOp: {
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
})
export type ItemOp = typeof ItemOp.Type

// SHOWN

export type ShownItem =
  | Readonly<{ _tag: 'SavedItem'; id: number; text: string; done: boolean }>
  | Readonly<{ _tag: 'AddingItem'; opId: number; text: string }>

export type ShownCard = Readonly<{
  id: number
  title: string
  done: number
  total: number
}>

export type AddingCard = Readonly<{ opId: number; title: string }>

export type ShownColumn =
  | Readonly<{ _tag: 'Loading' }>
  | Readonly<{ _tag: 'Failed'; error: string }>
  | Readonly<{
      _tag: 'Loaded'
      cards: ReadonlyArray<ShownCard>
      adding: ReadonlyArray<AddingCard>
    }>

export type ShownBoard = Readonly<Record<ColumnId, ShownColumn>>

type CardsByColumn = Readonly<
  Record<ColumnId, Option.Option<ReadonlyArray<ShownCard>>>
>

const loadedCards = (
  state: ColumnState,
): Option.Option<ReadonlyArray<ShownCard>> =>
  state._tag === 'ColumnLoaded' ? Option.some(state.cards) : Option.none()

const mapLoaded = (
  cards: CardsByColumn,
  f: (
    column: ColumnId,
    columnCards: ReadonlyArray<ShownCard>,
  ) => ReadonlyArray<ShownCard>,
): CardsByColumn => ({
  todo: Option.map(cards.todo, columnCards => f('todo', columnCards)),
  doing: Option.map(cards.doing, columnCards => f('doing', columnCards)),
  done: Option.map(cards.done, columnCards => f('done', columnCards)),
})

const findCardIn = (
  cards: CardsByColumn,
  cardId: number,
): Option.Option<ShownCard> =>
  Array.findFirst(columnIds, column =>
    pipe(
      cards[column],
      Option.flatMap(Array.findFirst(card => card.id === cardId)),
    ),
  )

const withoutCard = (cards: CardsByColumn, cardId: number): CardsByColumn =>
  mapLoaded(cards, (_column, columnCards) =>
    Array.filter(columnCards, card => card.id !== cardId),
  )

const insertClamped = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> => {
  const clamped = Math.max(0, Math.min(index, items.length))
  return [...items.slice(0, clamped), item, ...items.slice(clamped)]
}

const applyMove = (
  cards: CardsByColumn,
  cardId: number,
  target: ColumnId,
  index: number,
): CardsByColumn =>
  Option.match(findCardIn(cards, cardId), {
    onNone: () => cards,
    onSome: card =>
      Option.isNone(cards[target])
        ? cards
        : mapLoaded(withoutCard(cards, cardId), (column, columnCards) =>
            column === target
              ? insertClamped(columnCards, index, card)
              : columnCards,
          ),
  })

type Folded = Readonly<{
  cards: CardsByColumn
  adding: ReadonlyArray<AddingCard>
}>

const applyBoardOp = (folded: Folded, op: BoardOp): Folded =>
  BoardOp.match(op, {
    MoveOp: ({ cardId, column, index }) => ({
      ...folded,
      cards: applyMove(folded.cards, cardId, column, index),
    }),
    AddingCardOp: ({ opId, title }) => ({
      ...folded,
      adding: [...folded.adding, { opId, title }],
    }),
    AddedCardOp: ({ id, title }) => ({
      ...folded,
      cards: Option.isSome(findCardIn(folded.cards, id))
        ? folded.cards
        : mapLoaded(folded.cards, (column, columnCards) =>
            column === 'todo'
              ? [...columnCards, { id, title, done: 0, total: 0 }]
              : columnCards,
          ),
    }),
    RenameOp: ({ cardId, title }) => ({
      ...folded,
      cards: mapLoaded(folded.cards, (_column, columnCards) =>
        Array.map(columnCards, card =>
          card.id === cardId ? { ...card, title } : card,
        ),
      ),
    }),
    ArchiveOp: ({ cardId }) => ({
      ...folded,
      cards: withoutCard(folded.cards, cardId),
    }),
  })

export const shownItems = (
  checklists: ReadonlyArray<Checklist>,
  itemOps: ReadonlyArray<ItemOp>,
  cardId: number,
): Option.Option<ReadonlyArray<ShownItem>> =>
  pipe(
    Array.findFirst(checklists, checklist => checklist.cardId === cardId),
    Option.map(checklist =>
      Array.reduce(
        Array.filter(itemOps, op => op.cardId === cardId),
        Array.map(
          checklist.items,
          (item): ShownItem => ({ _tag: 'SavedItem', ...item }),
        ),
        (items, op): ReadonlyArray<ShownItem> =>
          ItemOp.match(op, {
            ToggleOp: ({ itemId, done }) =>
              Array.map(
                items,
                (item): ShownItem =>
                  item._tag === 'SavedItem' && item.id === itemId
                    ? { ...item, done }
                    : item,
              ),
            AddingItemOp: ({ opId, text }): ReadonlyArray<ShownItem> => [
              ...items,
              { _tag: 'AddingItem', opId, text },
            ],
          }),
      ),
    ),
  )

export const isItemDone = (item: ShownItem): boolean =>
  item._tag === 'SavedItem' && item.done

export const progressOf = (
  items: ReadonlyArray<ShownItem>,
): Readonly<{ done: number; total: number }> => ({
  done: Array.filter(items, isItemDone).length,
  total: items.length,
})

const withCounts = (
  card: ShownCard,
  checklists: ReadonlyArray<Checklist>,
  itemOps: ReadonlyArray<ItemOp>,
): ShownCard =>
  Option.match(shownItems(checklists, itemOps, card.id), {
    onNone: () => card,
    onSome: items => ({ ...card, ...progressOf(items) }),
  })

export const shownBoard = (
  columns: Columns,
  boardOps: ReadonlyArray<BoardOp>,
  checklists: ReadonlyArray<Checklist>,
  itemOps: ReadonlyArray<ItemOp>,
): ShownBoard => {
  const folded = Array.reduce(
    boardOps,
    {
      cards: {
        todo: loadedCards(columns.todo),
        doing: loadedCards(columns.doing),
        done: loadedCards(columns.done),
      },
      adding: [],
    },
    applyBoardOp,
  )
  const shownColumn = (column: ColumnId): ShownColumn =>
    ColumnState.match(columns[column], {
      ColumnLoading: (): ShownColumn => ({ _tag: 'Loading' }),
      ColumnFailed: ({ error }): ShownColumn => ({ _tag: 'Failed', error }),
      ColumnLoaded: (): ShownColumn => ({
        _tag: 'Loaded',
        cards: Array.map(
          Option.getOrElse(folded.cards[column], () => []),
          card => withCounts(card, checklists, itemOps),
        ),
        adding: column === 'todo' ? folded.adding : [],
      }),
    })
  return {
    todo: shownColumn('todo'),
    doing: shownColumn('doing'),
    done: shownColumn('done'),
  }
}

export type CardPlace = Readonly<{ card: ShownCard; column: ColumnId }>

export const findShownCard = (
  board: ShownBoard,
  cardId: number,
): Option.Option<CardPlace> =>
  Array.findFirst(columnIds, column => {
    const shown = board[column]
    return shown._tag === 'Loaded'
      ? pipe(
          Array.findFirst(shown.cards, card => card.id === cardId),
          Option.map(card => ({ card, column })),
        )
      : Option.none()
  })

// ARCHIVE

export const Archived = Schema.Struct({ id: Schema.Number, title: Schema.String })
export type Archived = typeof Archived.Type

export const ArchiveList = defineTaggedUnion({
  ArchiveLoading: {},
  ArchiveFailed: { error: Schema.String },
  ArchiveLoaded: { rows: Schema.Array(Archived) },
})
export type ArchiveList = typeof ArchiveList.Type

export const RestoreOp = Schema.Struct({
  opId: Schema.Number,
  cardId: Schema.Number,
})
export type RestoreOp = typeof RestoreOp.Type
