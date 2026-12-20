import { Array, Option, Schema, pipe } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

// COLUMN

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const COLUMNS: ReadonlyArray<Column> = ['todo', 'doing', 'done']

const COLUMN_NAMES: Readonly<Record<Column, string>> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}

export const columnName = (column: Column): string => COLUMN_NAMES[column]

export const byColumn = <A>(f: (column: Column) => A): Readonly<Record<Column, A>> => ({
  todo: f('todo'),
  doing: f('doing'),
  done: f('done'),
})

export const neighbourColumn = (
  column: Column,
  offset: number,
): Option.Option<Column> =>
  pipe(
    Array.findFirstIndex(COLUMNS, candidate => candidate === column),
    Option.flatMap(index => Array.get(COLUMNS, index + offset)),
  )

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

// CARDS BY COLUMN

export type CardsByColumn = Readonly<
  Record<Column, Option.Option<ReadonlyArray<Card>>>
>

export type CardPosition = Readonly<{
  card: Card
  column: Column
  index: number
}>

export const findCard = (
  cardsByColumn: CardsByColumn,
  cardId: number,
): Option.Option<CardPosition> =>
  Array.findFirst(COLUMNS, column =>
    pipe(
      cardsByColumn[column],
      Option.flatMap(cards =>
        pipe(
          Array.findFirstIndex(cards, card => card.id === cardId),
          Option.flatMap(index =>
            pipe(
              Array.get(cards, index),
              Option.map(card => ({ card, column, index })),
            ),
          ),
        ),
      ),
    ),
  )

export const mapCards = (
  cardsByColumn: CardsByColumn,
  f: (cards: ReadonlyArray<Card>) => ReadonlyArray<Card>,
): CardsByColumn => byColumn(column => Option.map(cardsByColumn[column], f))

export const modifyCard = (
  cardsByColumn: CardsByColumn,
  cardId: number,
  f: (card: Card) => Card,
): CardsByColumn =>
  mapCards(cardsByColumn, cards =>
    Array.map(cards, card => (card.id === cardId ? f(card) : card)),
  )

export const removeCard = (
  cardsByColumn: CardsByColumn,
  cardId: number,
): CardsByColumn =>
  mapCards(cardsByColumn, cards => Array.filter(cards, card => card.id !== cardId))

const insertClamped = (
  cards: ReadonlyArray<Card>,
  index: number,
  card: Card,
): ReadonlyArray<Card> =>
  pipe(
    Array.insertAt(cards, Math.max(0, Math.min(index, cards.length)), card),
    Option.getOrElse(() => Array.append(cards, card)),
  )

export const placeCard = (
  cardsByColumn: CardsByColumn,
  cardId: number,
  targetColumn: Column,
  index: number,
): CardsByColumn =>
  Option.match(findCard(cardsByColumn, cardId), {
    onNone: () => cardsByColumn,
    onSome: ({ card }) => {
      if (Option.isNone(cardsByColumn[targetColumn])) {
        return cardsByColumn
      }
      const withoutCard = removeCard(cardsByColumn, cardId)
      return byColumn(column =>
        column === targetColumn
          ? Option.map(withoutCard[column], cards =>
              insertClamped(cards, index, card),
            )
          : withoutCard[column],
      )
    },
  })

export const appendCard = (
  cardsByColumn: CardsByColumn,
  targetColumn: Column,
  card: Card,
): CardsByColumn =>
  byColumn(column =>
    column === targetColumn
      ? Option.map(cardsByColumn[column], cards =>
          Array.some(cards, existing => existing.id === card.id)
            ? cards
            : Array.append(cards, card),
        )
      : cardsByColumn[column],
  )

// PENDING WRITES

export const PendingWrite = defineTaggedUnion({
  PendingMove: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  PendingRename: {
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
  },
  PendingAddCard: { opId: Schema.Number, title: Schema.String },
  PendingArchive: { opId: Schema.Number, cardId: Schema.Number },
  PendingToggle: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  PendingAddItem: {
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
})
export type PendingWrite = typeof PendingWrite.Type

export const applyWriteToCards = (
  cardsByColumn: CardsByColumn,
  write: PendingWrite,
): CardsByColumn =>
  PendingWrite.match(write, {
    PendingMove: ({ cardId, column, index }) =>
      placeCard(cardsByColumn, cardId, column, index),
    PendingRename: ({ cardId, title }) =>
      modifyCard(cardsByColumn, cardId, card =>
        modifyFields(card, { title: () => title }),
      ),
    PendingAddCard: () => cardsByColumn,
    PendingArchive: ({ cardId }) => removeCard(cardsByColumn, cardId),
    PendingToggle: ({ cardId, done }) =>
      modifyCard(cardsByColumn, cardId, card =>
        modifyFields(card, { done: count => count + (done ? 1 : -1) }),
      ),
    PendingAddItem: ({ cardId }) =>
      modifyCard(cardsByColumn, cardId, card =>
        modifyFields(card, { total: count => count + 1 }),
      ),
  })

export const applyWriteToItems = (
  items: ReadonlyArray<Item>,
  cardId: number,
  write: PendingWrite,
): ReadonlyArray<Item> =>
  PendingWrite.match(write, {
    PendingMove: () => items,
    PendingRename: () => items,
    PendingAddCard: () => items,
    PendingArchive: () => items,
    PendingToggle: toggle =>
      toggle.cardId === cardId
        ? Array.map(items, item =>
            item.id === toggle.itemId
              ? modifyFields(item, { done: () => toggle.done })
              : item,
          )
        : items,
    PendingAddItem: () => items,
  })

export const countDone = (items: ReadonlyArray<Item>): number =>
  Array.filter(items, item => item.done).length
