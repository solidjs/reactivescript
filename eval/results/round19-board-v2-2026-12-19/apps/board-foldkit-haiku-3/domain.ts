import { Array, Option } from 'effect'
import { modifyFields } from 'foldkit/struct'

import {
  BoardCard,
  BoardPage,
  Column,
  ColumnSlot,
  Direction,
} from './model'

// DOMAIN

export const WIP_LIMIT = 3

export const COLUMN_ORDER: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export type Located = {
  readonly column: Column
  readonly index: number
  readonly card: BoardCard
}

export type Destination = {
  readonly column: Column
  readonly index: number
}

export const cardsIn = (
  board: BoardPage,
  column: Column,
): ReadonlyArray<BoardCard> =>
  Array.flatMap(board.columns, slot => (slot.name === column ? slot.cards : []))

export const isLoaded = (board: BoardPage, column: Column): boolean =>
  Array.some(
    board.columns,
    slot => slot.name === column && slot.status._tag === 'Loaded',
  )

export const updateSlot = (
  board: BoardPage,
  column: Column,
  change: (slot: ColumnSlot) => ColumnSlot,
): BoardPage =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, slot => (slot.name === column ? change(slot) : slot)),
  })

export const mapCards = (
  board: BoardPage,
  change: (card: BoardCard) => BoardCard,
): BoardPage =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, slot =>
        modifyFields(slot, { cards: cards => Array.map(cards, change) }),
      ),
  })

export const keepCards = (
  board: BoardPage,
  keep: (card: BoardCard) => boolean,
): BoardPage =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, slot =>
        modifyFields(slot, { cards: cards => Array.filter(cards, keep) }),
      ),
  })

export const locate = (board: BoardPage, id: number): Option.Option<Located> =>
  Array.findFirst(
    Array.flatMap(board.columns, slot =>
      Array.map(slot.cards, (card, index) => ({
        column: slot.name,
        index,
        card,
      })),
    ),
    ({ card }) => Option.contains(card.maybeId, id),
  )

export const insertItem = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> =>
  Option.getOrElse(Array.insertAt(items, index, item), () =>
    Array.append(items, item),
  )

export const insertCard = (
  board: BoardPage,
  column: Column,
  index: number,
  card: BoardCard,
): BoardPage =>
  updateSlot(board, column, slot =>
    modifyFields(slot, {
      cards: cards => insertItem(cards, index, card),
    }),
  )

export const moveCardTo = (
  board: BoardPage,
  id: number,
  column: Column,
  index: number,
): BoardPage =>
  Option.match(locate(board, id), {
    onNone: () => board,
    onSome: ({ card }) =>
      insertCard(
        keepCards(board, candidate => !Option.contains(candidate.maybeId, id)),
        column,
        index,
        card,
      ),
  })

export const destinationOf = (
  board: BoardPage,
  located: Located,
  direction: Direction,
): Option.Option<Destination> => {
  if (direction === 'up') {
    return located.index > 0
      ? Option.some({ column: located.column, index: located.index - 1 })
      : Option.none()
  }
  if (direction === 'down') {
    return located.index < cardsIn(board, located.column).length - 1
      ? Option.some({ column: located.column, index: located.index + 1 })
      : Option.none()
  }
  const position = COLUMN_ORDER.indexOf(located.column)
  const target = direction === 'left' ? position - 1 : position + 1
  return Option.map(
    Array.get(COLUMN_ORDER, target),
    column => ({ column, index: cardsIn(board, column).length }),
  )
}

export const canEnter = (
  board: BoardPage,
  from: Column,
  to: Column,
): boolean => {
  if (from === to) {
    return true
  }
  if (!isLoaded(board, to)) {
    return false
  }
  return to !== 'doing' || cardsIn(board, 'doing').length < WIP_LIMIT
}
