import { Array, Match, Option } from 'effect'
import { modifyFields } from 'foldkit/struct'

import {
  BoardState,
  COLUMNS,
  Card,
  ChecklistItem,
  ChecklistLoad,
  ColumnLoad,
  type Column,
  type MoveDirection,
  Selection,
} from './model'

// DOMAIN

export const WIP_LIMIT = 3

export type CardLocation = Readonly<{
  column: Column
  index: number
  card: Card
}>

export type CardTarget = Readonly<{
  column: Column
  index: number
}>

export const initialBoard: BoardState = {
  todo: ColumnLoad.Loading(),
  doing: ColumnLoad.Loading(),
  done: ColumnLoad.Loading(),
  newCardTitle: '',
  maybeAddError: Option.none(),
  maybeMoveError: Option.none(),
  maybeArchiveError: Option.none(),
  maybeSelection: Option.none(),
  nextKey: 0,
}

export const newSelection = (cardId: number): Selection => ({
  cardId,
  checklist: ChecklistLoad.Loading(),
  renameInput: '',
  maybeRenameError: Option.none(),
  itemInput: '',
  maybeItemError: Option.none(),
})

export const isLoaded = (board: BoardState, column: Column): boolean =>
  board[column]._tag === 'Loaded'

export const cardsIn = (board: BoardState, column: Column): ReadonlyArray<Card> => {
  const load = board[column]
  return load._tag === 'Loaded' ? load.cards : []
}

export const cardsCount = (board: BoardState, column: Column): number =>
  cardsIn(board, column).length

export const setColumn = (
  board: BoardState,
  column: Column,
  load: ColumnLoad,
): BoardState =>
  Match.value(column).pipe(
    Match.when('todo', () => modifyFields(board, { todo: () => load })),
    Match.when('doing', () => modifyFields(board, { doing: () => load })),
    Match.when('done', () => modifyFields(board, { done: () => load })),
    Match.exhaustive,
  )

export const updateCards = (
  board: BoardState,
  column: Column,
  change: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card>,
): BoardState => {
  const load = board[column]
  return load._tag === 'Loaded'
    ? setColumn(board, column, ColumnLoad.Loaded({ cards: change(load.cards) }))
    : board
}

export const insertAt = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> => [
  ...items.slice(0, index),
  item,
  ...items.slice(index),
]

export const insertCard = (
  board: BoardState,
  column: Column,
  index: number,
  card: Card,
): BoardState =>
  updateCards(board, column, cards => insertAt(cards, index, card))

const locations = (board: BoardState): ReadonlyArray<CardLocation> =>
  COLUMNS.flatMap(column =>
    cardsIn(board, column).map((card, index) => ({ column, index, card })),
  )

export const findCard = (
  board: BoardState,
  predicate: (card: Card) => boolean,
): Option.Option<CardLocation> =>
  Array.findFirst(locations(board), location => predicate(location.card))

export const locateKey = (board: BoardState, key: string) =>
  findCard(board, card => card.key === key)

export const hasId = (card: Card, id: number): boolean =>
  Option.getOrUndefined(card.maybeId) === id

export const locateId = (board: BoardState, id: number) =>
  findCard(board, card => hasId(card, id))

export const mapCards = (
  board: BoardState,
  predicate: (card: Card) => boolean,
  change: (card: Card) => Card,
): BoardState =>
  COLUMNS.reduce(
    (acc, column) =>
      updateCards(acc, column, cards =>
        cards.map(card => (predicate(card) ? change(card) : card)),
      ),
    board,
  )

export const removeCardKey = (board: BoardState, key: string): BoardState =>
  COLUMNS.reduce(
    (acc, column) =>
      updateCards(acc, column, cards => cards.filter(card => card.key !== key)),
    board,
  )

export const adjacentColumn = (
  column: Column,
  direction: MoveDirection,
): Option.Option<Column> => {
  const position = COLUMNS.indexOf(column)
  return Option.fromNullishOr(
    COLUMNS[direction === 'right' ? position + 1 : position - 1],
  )
}

export const geometricTarget = (
  board: BoardState,
  location: CardLocation,
  direction: MoveDirection,
): Option.Option<CardTarget> => {
  const siblings = cardsIn(board, location.column)
  if (direction === 'up') {
    return location.index > 0
      ? Option.some({ column: location.column, index: location.index - 1 })
      : Option.none()
  }
  if (direction === 'down') {
    return location.index < siblings.length - 1
      ? Option.some({ column: location.column, index: location.index + 1 })
      : Option.none()
  }
  return Option.map(adjacentColumn(location.column, direction), column => ({
    column,
    index: cardsCount(board, column),
  }))
}

export const isMoveAllowed = (
  board: BoardState,
  location: CardLocation,
  target: CardTarget,
): boolean => {
  if (target.column === location.column) {
    return true
  }
  return (
    isLoaded(board, target.column) &&
    (target.column !== 'doing' || cardsCount(board, 'doing') < WIP_LIMIT)
  )
}

export const currentSelection = (
  board: BoardState,
): Option.Option<Selection> => board.maybeSelection

export const updateSelection = (
  board: BoardState,
  change: (selection: Selection) => Selection,
): BoardState =>
  modifyFields(board, {
    maybeSelection: Option.map(change),
  })

export const updateSelectionFor = (
  board: BoardState,
  cardId: number,
  change: (selection: Selection) => Selection,
): BoardState =>
  updateSelection(board, selection =>
    selection.cardId === cardId ? change(selection) : selection,
  )

export const loadedItems = (
  selection: Selection,
): Option.Option<ReadonlyArray<ChecklistItem>> =>
  selection.checklist._tag === 'Loaded'
    ? Option.some(selection.checklist.items)
    : Option.none()

export const withItems = (
  selection: Selection,
  items: ReadonlyArray<ChecklistItem>,
): Selection =>
  modifyFields(selection, {
    checklist: () => ChecklistLoad.Loaded({ items }),
  })

export const changeCardDone = (
  board: BoardState,
  cardId: number,
  delta: number,
): BoardState =>
  mapCards(
    board,
    card => hasId(card, cardId),
    card => modifyFields(card, { done: done => done + delta }),
  )

export const changeCardTotal = (
  board: BoardState,
  cardId: number,
  delta: number,
): BoardState =>
  mapCards(
    board,
    card => hasId(card, cardId),
    card => modifyFields(card, { total: total => total + delta }),
  )
