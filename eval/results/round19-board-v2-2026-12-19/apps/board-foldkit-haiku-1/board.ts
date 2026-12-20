import { Option } from 'effect'
import { modifyFields } from 'foldkit/struct'

import {
  BoardModel,
  Card,
  Checklist,
  ChecklistItem,
  Column,
  ColumnBody,
  Direction,
  Selection,
  SelectedCard,
} from './model'

// BOARD

export const columnOrder: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const doingLimit = 3

export const columnTitle = (column: Column): string =>
  column === 'todo' ? 'To do' : column === 'doing' ? 'Doing' : 'Done'

export const columnBodyOf = (board: BoardModel, column: Column): ColumnBody =>
  column === 'todo'
    ? board.todo
    : column === 'doing'
      ? board.doing
      : board.done

export const withColumnBody = (
  board: BoardModel,
  column: Column,
  f: (body: ColumnBody) => ColumnBody,
): BoardModel =>
  column === 'todo'
    ? modifyFields(board, { todo: f })
    : column === 'doing'
      ? modifyFields(board, { doing: f })
      : modifyFields(board, { done: f })

export const cardsIn = (
  board: BoardModel,
  column: Column,
): ReadonlyArray<Card> => columnBodyOf(board, column).cards

export const mapCards = (
  board: BoardModel,
  f: (card: Card) => Card,
): BoardModel =>
  modifyFields(board, {
    todo: body => modifyFields(body, { cards: cards => cards.map(f) }),
    doing: body => modifyFields(body, { cards: cards => cards.map(f) }),
    done: body => modifyFields(body, { cards: cards => cards.map(f) }),
  })

export const mapCardById = (
  board: BoardModel,
  cardId: number,
  f: (card: Card) => Card,
): BoardModel =>
  mapCards(board, card => (Option.contains(card.id, cardId) ? f(card) : card))

export const keepCards = (
  board: BoardModel,
  keep: (card: Card) => boolean,
): BoardModel =>
  modifyFields(board, {
    todo: body => modifyFields(body, { cards: cards => cards.filter(keep) }),
    doing: body => modifyFields(body, { cards: cards => cards.filter(keep) }),
    done: body => modifyFields(body, { cards: cards => cards.filter(keep) }),
  })

export type Location = Readonly<{ column: Column; index: number; card: Card }>

const locateIn = (
  column: Column,
  cards: ReadonlyArray<Card>,
  cardId: number,
): Option.Option<Location> => {
  const index = cards.findIndex(card => Option.contains(card.id, cardId))
  const card = cards[index]
  return card === undefined ? Option.none() : Option.some({ column, index, card })
}

export const locate = (
  board: BoardModel,
  cardId: number,
): Option.Option<Location> =>
  columnOrder.reduce<Option.Option<Location>>(
    (found, column) =>
      Option.isSome(found)
        ? found
        : locateIn(column, cardsIn(board, column), cardId),
    Option.none(),
  )

const insertAt = (
  cards: ReadonlyArray<Card>,
  index: number,
  card: Card,
): Array<Card> => [...cards.slice(0, index), card, ...cards.slice(index)]

export const removeCardAt = (board: BoardModel, location: Location): BoardModel =>
  withColumnBody(board, location.column, body =>
    modifyFields(body, {
      cards: cards => cards.filter((_card, index) => index !== location.index),
    }),
  )

export const placeCard = (
  board: BoardModel,
  column: Column,
  index: number,
  card: Card,
): BoardModel =>
  withColumnBody(board, column, body =>
    modifyFields(body, { cards: cards => insertAt(cards, index, card) }),
  )

export type Move = Readonly<{
  direction: Direction
  column: Column
  index: number
  disabled: boolean
}>

const isSettled = (card: Card | undefined): boolean =>
  card !== undefined && Option.isSome(card.id)

const leftColumn = (column: Column): Option.Option<Column> =>
  column === 'done'
    ? Option.some<Column>('doing')
    : column === 'doing'
      ? Option.some<Column>('todo')
      : Option.none()

const rightColumn = (column: Column): Option.Option<Column> =>
  column === 'todo'
    ? Option.some<Column>('doing')
    : column === 'doing'
      ? Option.some<Column>('done')
      : Option.none()

const crossing = (
  board: BoardModel,
  from: Column,
  to: Column,
  direction: Direction,
): Move => ({
  direction,
  column: to,
  index: cardsIn(board, to).length,
  disabled:
    to === 'doing' &&
    from !== 'doing' &&
    cardsIn(board, 'doing').length >= doingLimit,
})

export const movesFor = (
  board: BoardModel,
  column: Column,
  index: number,
): ReadonlyArray<Move> => {
  const cards = cardsIn(board, column)
  const card = cards[index]
  if (card === undefined || Option.isNone(card.id)) {
    return []
  }
  const moves: ReadonlyArray<Move | undefined> = [
    Option.match(leftColumn(column), {
      onNone: () => undefined,
      onSome: target => crossing(board, column, target, 'left'),
    }),
    Option.match(rightColumn(column), {
      onNone: () => undefined,
      onSome: target => crossing(board, column, target, 'right'),
    }),
    index > 0 && isSettled(cards[index - 1])
      ? { direction: 'up', column, index: index - 1, disabled: false }
      : undefined,
    index < cards.length - 1 && isSettled(cards[index + 1])
      ? { direction: 'down', column, index: index + 1, disabled: false }
      : undefined,
  ]
  return moves.filter((move): move is Move => move !== undefined)
}

// SELECTION

export const mapSelected = (
  board: BoardModel,
  f: (selected: SelectedCard) => SelectedCard,
): BoardModel =>
  modifyFields(board, {
    selection: selection =>
      Selection.match<Selection>(selection, {
        NothingSelected: () => selection,
        Selected: detail => Selection.Selected(f(detail)),
      }),
  })

export const mapSelectedWhen = (
  board: BoardModel,
  cardId: number,
  f: (selected: SelectedCard) => SelectedCard,
): BoardModel =>
  mapSelected(board, selected => (selected.cardId === cardId ? f(selected) : selected))

export const loadedItems = (
  checklist: Checklist,
): Option.Option<ReadonlyArray<ChecklistItem>> =>
  Checklist.match<Option.Option<ReadonlyArray<ChecklistItem>>>(checklist, {
    Loading: () => Option.none(),
    Failed: () => Option.none(),
    Loaded: ({ items }) => Option.some(items),
  })

export const mapChecklistItems = (
  selected: SelectedCard,
  f: (items: ReadonlyArray<ChecklistItem>) => Array<ChecklistItem>,
): SelectedCard =>
  modifyFields(selected, {
    checklist: checklist =>
      Checklist.match<Checklist>(checklist, {
        Loading: () => checklist,
        Failed: () => checklist,
        Loaded: ({ items }) => Checklist.Loaded({ items: f(items) }),
      }),
  })
