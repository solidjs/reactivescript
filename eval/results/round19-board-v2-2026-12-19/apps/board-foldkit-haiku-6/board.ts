import { Array, Option, pipe } from 'effect'
import { modifyFields } from 'foldkit/struct'

import { FetchCards } from './command'
import { Card, ChecklistItem, Column, WIP_LIMIT, columnOrder } from './domain'
import { Board, Checklist, ColumnModel, Load } from './model'

export type Direction = 'left' | 'right' | 'up' | 'down'

export type Located = {
  readonly column: Column
  readonly index: number
  readonly card: Card
}

export type Destination = {
  readonly column: Column
  readonly index: number
}

export const directions: ReadonlyArray<Direction> = ['left', 'right', 'up', 'down']

export const initialBoard: Board = {
  columns: Array.map(columnOrder, column => ({
    column,
    load: Load.Loading(),
    cards: [],
  })),
  newCardTitle: '',
  maybeAddError: Option.none(),
  maybeMoveError: Option.none(),
  maybeArchiveError: Option.none(),
  maybeSelectedKey: Option.none(),
  renameDraft: '',
  maybeRenameError: Option.none(),
  checklist: Checklist.NotSelected(),
  itemDraft: '',
  maybeItemError: Option.none(),
  nextKey: -1,
}

export const columnModel = (board: Board, column: Column): ColumnModel =>
  pipe(
    board.columns,
    Array.findFirst(next => next.column === column),
    Option.getOrThrow,
  )

export const cardsIn = (board: Board, column: Column): ReadonlyArray<Card> =>
  columnModel(board, column).cards

export const isColumnLoaded = (board: Board, column: Column): boolean =>
  columnModel(board, column).load._tag === 'Loaded'

export const locate = (board: Board, key: number): Option.Option<Located> =>
  pipe(
    board.columns,
    Array.flatMap(({ column, cards }) =>
      Array.map(cards, (card, index) => ({ column, index, card })),
    ),
    Array.findFirst(({ card }) => card.key === key),
  )

export const selectedLocated = (board: Board): Option.Option<Located> =>
  Option.flatMap(board.maybeSelectedKey, key => locate(board, key))

export const isSelectedKey = (board: Board, key: number): boolean =>
  Option.exists(board.maybeSelectedKey, selected => selected === key)

export const withSelectedSaved = <A>(
  board: Board,
  step: (located: Located, id: number) => A,
  orElse: A,
): A =>
  Option.match(selectedLocated(board), {
    onNone: () => orElse,
    onSome: located =>
      Option.match(located.card.maybeId, {
        onNone: () => orElse,
        onSome: id => step(located, id),
      }),
  })

export const mapColumn = (
  board: Board,
  column: Column,
  step: (columnModel: ColumnModel) => ColumnModel,
): Board =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, next => (next.column === column ? step(next) : next)),
  })

export const updateCard = (
  board: Board,
  key: number,
  step: (card: Card) => Card,
): Board =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, next =>
        modifyFields(next, {
          cards: cards =>
            Array.map(cards, card => (card.key === key ? step(card) : card)),
        }),
      ),
  })

export const removeCard = (board: Board, key: number): Board =>
  modifyFields(board, {
    columns: columns =>
      Array.map(columns, next =>
        modifyFields(next, {
          cards: cards => Array.filter(cards, card => card.key !== key),
        }),
      ),
  })

export const insertCard = (
  board: Board,
  column: Column,
  index: number,
  card: Card,
): Board =>
  mapColumn(board, column, next =>
    modifyFields(next, {
      cards: cards => [...cards.slice(0, index), card, ...cards.slice(index)],
    }),
  )

export const placeCard = (
  board: Board,
  key: number,
  column: Column,
  index: number,
): Board =>
  Option.match(locate(board, key), {
    onNone: () => board,
    onSome: ({ card }) => insertCard(removeCard(board, key), column, index, card),
  })

export const neighbourColumn = (
  column: Column,
  step: 1 | -1,
): Option.Option<Column> =>
  pipe(
    columnOrder,
    Array.findFirstIndex(next => next === column),
    Option.flatMap(index => Array.get(columnOrder, index + step)),
  )

export const canMoveInto = (
  board: Board,
  from: Column,
  to: Column,
): boolean => {
  if (from === to) {
    return true
  }
  return (
    isColumnLoaded(board, to) &&
    (to !== 'doing' || cardsIn(board, 'doing').length < WIP_LIMIT)
  )
}

const horizontal = (
  board: Board,
  column: Column,
  step: 1 | -1,
): Option.Option<Destination> =>
  Option.map(neighbourColumn(column, step), target => ({
    column: target,
    index: cardsIn(board, target).length,
  }))

export const destinationFor = (
  board: Board,
  located: Located,
  direction: Direction,
): Option.Option<Destination> => {
  if (direction === 'left') {
    return horizontal(board, located.column, -1)
  }
  if (direction === 'right') {
    return horizontal(board, located.column, 1)
  }
  if (direction === 'up') {
    return located.index > 0
      ? Option.some({ column: located.column, index: located.index - 1 })
      : Option.none()
  }
  return located.index < cardsIn(board, located.column).length - 1
    ? Option.some({ column: located.column, index: located.index + 1 })
    : Option.none()
}

export const checklistItems = (board: Board): ReadonlyArray<ChecklistItem> =>
  Checklist.match<ReadonlyArray<ChecklistItem>>(board.checklist, {
    NotSelected: () => [],
    Loading: () => [],
    Failed: () => [],
    Loaded: ({ items }) => items,
  })

export const findItem = (
  board: Board,
  key: number,
): Option.Option<ChecklistItem> =>
  Array.findFirst(checklistItems(board), item => item.key === key)

export const loadBoard = (visit: number) =>
  Array.map(columnOrder, column => FetchCards({ visit, column }))
