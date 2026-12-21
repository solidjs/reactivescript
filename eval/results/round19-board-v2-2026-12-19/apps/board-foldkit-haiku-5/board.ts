import { Option } from 'effect'
import { modifyFields } from 'foldkit/struct'

import {
  Board,
  BoardCard,
  Column,
  ColumnOrder,
  ColumnState,
  DOING_LIMIT,
  Direction,
  MoveTarget,
} from './model'

// BOARD

export type Position = Readonly<{ column: Column; index: number }>

export const columnCards = (state: ColumnState): ReadonlyArray<BoardCard> =>
  ColumnState.match<ReadonlyArray<BoardCard>>(state, {
    Loading: () => [],
    Failed: () => [],
    Loaded: ({ cards }) => cards,
  })

export const isLoaded = (state: ColumnState): boolean =>
  ColumnState.match<boolean>(state, {
    Loading: () => false,
    Failed: () => false,
    Loaded: () => true,
  })

export const isFailed = (state: ColumnState): boolean =>
  ColumnState.match<boolean>(state, {
    Loading: () => false,
    Failed: () => true,
    Loaded: () => false,
  })

export const isAwaiting = (state: ColumnState, requestId: number): boolean =>
  ColumnState.match<boolean>(state, {
    Loading: loading => loading.requestId === requestId,
    Failed: () => false,
    Loaded: () => false,
  })

export const cardsIn = (board: Board, column: Column): ReadonlyArray<BoardCard> =>
  columnCards(board.columns[column])

export const setColumn = (board: Board, column: Column, state: ColumnState): Board =>
  modifyFields(board, {
    columns: columns => ({ ...columns, [column]: state }),
  })

export const setCards = (
  board: Board,
  column: Column,
  cards: ReadonlyArray<BoardCard>,
): Board => setColumn(board, column, ColumnState.Loaded({ cards }))

export const removeAt = <Item>(
  items: ReadonlyArray<Item>,
  index: number,
): ReadonlyArray<Item> => items.filter((_, position) => position !== index)

export const insertAt = <Item>(
  items: ReadonlyArray<Item>,
  index: number,
  item: Item,
): ReadonlyArray<Item> => [...items.slice(0, index), item, ...items.slice(index)]

export const insertCard = (
  board: Board,
  position: Position,
  card: BoardCard,
): Board =>
  isLoaded(board.columns[position.column])
    ? setCards(
        board,
        position.column,
        insertAt(cardsIn(board, position.column), position.index, card),
      )
    : board

export const relocateCard = (
  board: Board,
  from: Position,
  to: Position,
): Board => {
  const card = cardsIn(board, from.column)[from.index]
  if (card === undefined) {
    return board
  }
  const withoutCard = setCards(
    board,
    from.column,
    removeAt(cardsIn(board, from.column), from.index),
  )
  return insertCard(withoutCard, to, card)
}

export const savedId = (card: BoardCard): Option.Option<number> =>
  BoardCard.match<Option.Option<number>>(card, {
    Saved: ({ id }) => Option.some(id),
    Adding: () => Option.none(),
  })

export const isAddingCard = (card: BoardCard): boolean =>
  BoardCard.match<boolean>(card, {
    Saved: () => false,
    Adding: () => true,
  })

export const locateCard = (
  board: Board,
  cardId: number,
): Option.Option<Position & { card: BoardCard }> => {
  const found = ColumnOrder.flatMap(column =>
    cardsIn(board, column).flatMap((card, index) =>
      Option.getOrUndefined(savedId(card)) === cardId
        ? [{ column, index, card }]
        : [],
    ),
  )
  return found.length > 0 && found[0] !== undefined ? Option.some(found[0]) : Option.none()
}

export const moveTargetOf = (
  board: Board,
  position: Position,
  direction: Direction,
): MoveTarget => {
  const columnPosition = ColumnOrder.indexOf(position.column)
  const cards = cardsIn(board, position.column)

  const crossColumn = (targetColumn: Column | undefined): MoveTarget => {
    if (targetColumn === undefined) {
      return MoveTarget.Hidden()
    }
    const targetCards = cardsIn(board, targetColumn)
    const isBlocked =
      !isLoaded(board.columns[targetColumn]) ||
      targetCards.some(isAddingCard) ||
      (targetColumn === 'doing' && targetCards.length >= DOING_LIMIT)
    return isBlocked
      ? MoveTarget.Blocked()
      : MoveTarget.Allowed({ column: targetColumn, index: targetCards.length })
  }

  const sameColumn = (offset: number): MoveTarget => {
    const neighbourIndex = position.index + offset
    const neighbour = cards[neighbourIndex]
    if (neighbour === undefined || isAddingCard(neighbour)) {
      return MoveTarget.Hidden()
    }
    return MoveTarget.Allowed({ column: position.column, index: neighbourIndex })
  }

  const byDirection: Readonly<Record<Direction, () => MoveTarget>> = {
    left: () => crossColumn(ColumnOrder[columnPosition - 1]),
    right: () => crossColumn(ColumnOrder[columnPosition + 1]),
    up: () => sameColumn(-1),
    down: () => sameColumn(1),
  }
  return byDirection[direction]()
}
