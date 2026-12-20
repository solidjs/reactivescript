import { Effect, Option, Schema } from 'effect'
import { Command, type Runtime, type Update } from 'foldkit'
import { type Document, type Html, type HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from './api.js'

// MODEL

const Column = Schema.Literals(['todo', 'doing', 'done'])
type Column = typeof Column.Type

const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
type Direction = typeof Direction.Type

const COLUMNS: ReadonlyArray<Column> = ['todo', 'doing', 'done']
const COLUMN_LABELS: Readonly<Record<Column, string>> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}
const WIP_LIMIT = 3

const BoardCard = Schema.Struct({
  key: Schema.Number,
  maybeId: Schema.Option(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
type BoardCard = typeof BoardCard.Type

const ChecklistItem = Schema.Struct({
  key: Schema.Number,
  maybeId: Schema.Option(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean,
})
type ChecklistItem = typeof ChecklistItem.Type

const ColumnState = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(BoardCard) },
})
type ColumnState = typeof ColumnState.Type

const Checklist = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { items: Schema.Array(ChecklistItem) },
})
type Checklist = typeof Checklist.Type

const Selection = Schema.Struct({
  key: Schema.Number,
  token: Schema.Number,
  renameTitle: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  checklist: Checklist,
  itemText: Schema.String,
  maybeItemError: Schema.Option(Schema.String),
})
type Selection = typeof Selection.Type

const Board = Schema.Struct({
  visit: Schema.Number,
  todo: ColumnState,
  doing: ColumnState,
  done: ColumnState,
  nextKey: Schema.Number,
  maybeSelection: Schema.Option(Selection),
  newCardTitle: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
})
type Board = typeof Board.Type

const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
type ArchivedCard = typeof ArchivedCard.Type

const ArchiveState = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: {
    cards: Schema.Array(ArchivedCard),
    maybeRestoreError: Schema.Option(Schema.String),
  },
})
type ArchiveState = typeof ArchiveState.Type

const Archive = Schema.Struct({
  visit: Schema.Number,
  state: ArchiveState,
})
type Archive = typeof Archive.Type

const Page = defineTaggedUnion({
  Board: { board: Board },
  Archive: { archive: Archive },
})
type Page = typeof Page.Type

export const Model = Schema.Struct({
  visits: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type

// MESSAGE

const ServerCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})

const ServerItem = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  SucceededFetchCards: {
    visit: Schema.Number,
    column: Column,
    cards: Schema.Array(ServerCard),
  },
  FailedFetchCards: {
    visit: Schema.Number,
    column: Column,
    error: Schema.String,
  },
  ClickedRetryColumn: { column: Column },
  UpdatedNewCardTitle: { value: Schema.String },
  SubmittedNewCard: {},
  SucceededAddCard: {
    visit: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
  },
  FailedAddCard: {
    visit: Schema.Number,
    key: Schema.Number,
    error: Schema.String,
  },
  ClickedCard: { key: Schema.Number },
  ClickedMoveCard: { key: Schema.Number, direction: Direction },
  SucceededMoveCard: { visit: Schema.Number },
  FailedMoveCard: {
    visit: Schema.Number,
    key: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
    error: Schema.String,
  },
  UpdatedRenameTitle: { value: Schema.String },
  SubmittedRename: {},
  SucceededRenameCard: { visit: Schema.Number },
  FailedRenameCard: {
    visit: Schema.Number,
    key: Schema.Number,
    previousTitle: Schema.String,
    error: Schema.String,
  },
  ClickedArchiveCard: {},
  SucceededArchiveCard: { visit: Schema.Number },
  FailedArchiveCard: {
    visit: Schema.Number,
    card: BoardCard,
    column: Column,
    index: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchChecklist: {
    visit: Schema.Number,
    token: Schema.Number,
    items: Schema.Array(ServerItem),
  },
  FailedFetchChecklist: {
    visit: Schema.Number,
    token: Schema.Number,
    error: Schema.String,
  },
  ClickedToggleItem: { key: Schema.Number },
  SucceededToggleItem: { visit: Schema.Number },
  FailedToggleItem: {
    visit: Schema.Number,
    token: Schema.Number,
    cardKey: Schema.Number,
    itemKey: Schema.Number,
    done: Schema.Boolean,
    error: Schema.String,
  },
  UpdatedItemText: { value: Schema.String },
  SubmittedItem: {},
  SucceededAddItem: {
    visit: Schema.Number,
    token: Schema.Number,
    itemKey: Schema.Number,
    id: Schema.Number,
  },
  FailedAddItem: {
    visit: Schema.Number,
    token: Schema.Number,
    cardKey: Schema.Number,
    itemKey: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchArchived: {
    visit: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { visit: Schema.Number, error: Schema.String },
  ClickedRestoreCard: { id: Schema.Number },
  SucceededRestoreCard: { visit: Schema.Number },
  FailedRestoreCard: {
    visit: Schema.Number,
    card: ArchivedCard,
    index: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type

// INIT

const initBoard = (visit: number): Board =>
  Board.make({
    visit,
    todo: ColumnState.Loading(),
    doing: ColumnState.Loading(),
    done: ColumnState.Loading(),
    nextKey: 0,
    maybeSelection: Option.none(),
    newCardTitle: '',
    maybeMoveError: Option.none(),
    maybeAddError: Option.none(),
    maybeArchiveError: Option.none(),
  })

const fetchColumns = (visit: number) =>
  COLUMNS.map(column => FetchCards({ visit, column }))

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
  model: Model.make({ visits: 1, page: Page.Board({ board: initBoard(1) }) }),
  commands: fetchColumns(1),
})

// UPDATE

type BoardStep = Update.Return<Board, Message>
type ArchiveStep = Update.Return<Archive, Message>

const cardsIn = (board: Board, column: Column): ReadonlyArray<BoardCard> =>
  ColumnState.match<ReadonlyArray<BoardCard>>(board[column], {
    Loading: () => [],
    Failed: () => [],
    Loaded: ({ cards }) => cards,
  })

const setColumn = (board: Board, column: Column, state: ColumnState): Board => {
  if (column === 'todo') {
    return modifyFields(board, { todo: () => state })
  }
  if (column === 'doing') {
    return modifyFields(board, { doing: () => state })
  }
  return modifyFields(board, { done: () => state })
}

const changeCards = (
  board: Board,
  column: Column,
  change: (cards: ReadonlyArray<BoardCard>) => ReadonlyArray<BoardCard>,
): Board =>
  ColumnState.match<Board>(board[column], {
    Loading: () => board,
    Failed: () => board,
    Loaded: ({ cards }) =>
      setColumn(board, column, ColumnState.Loaded({ cards: change(cards) })),
  })

const insertedAt = <A>(
  items: ReadonlyArray<A>,
  index: number,
  item: A,
): ReadonlyArray<A> => [...items.slice(0, index), item, ...items.slice(index)]

const changeCard = (
  board: Board,
  key: number,
  change: (card: BoardCard) => BoardCard,
): Board =>
  COLUMNS.reduce(
    (next, column) =>
      changeCards(next, column, cards =>
        cards.map(card => (card.key === key ? change(card) : card)),
      ),
    board,
  )

const withoutCard = (board: Board, key: number): Board =>
  COLUMNS.reduce(
    (next, column) =>
      changeCards(next, column, cards =>
        cards.filter(card => card.key !== key),
      ),
    board,
  )

const insertCard = (
  board: Board,
  column: Column,
  index: number,
  card: BoardCard,
): Board =>
  changeCards(board, column, cards => insertedAt(cards, index, card))

type CardLocation = Readonly<{
  column: Column
  index: number
  card: BoardCard
}>

const locateCard = (board: Board, key: number): Option.Option<CardLocation> => {
  const entries = COLUMNS.flatMap(column =>
    cardsIn(board, column).map((card, index) => ({ column, index, card })),
  )
  return Option.fromNullishOr(entries.find(entry => entry.card.key === key))
}

const placeCard = (
  board: Board,
  key: number,
  column: Column,
  index: number,
): Board =>
  Option.match(locateCard(board, key), {
    onNone: () => board,
    onSome: ({ card }) => insertCard(withoutCard(board, key), column, index, card),
  })

const serverIdOf = (board: Board, key: number): Option.Option<number> =>
  Option.flatMap(locateCard(board, key), ({ card }) => card.maybeId)

const changeSelection = (
  board: Board,
  change: (selection: Selection) => Selection,
): Board =>
  modifyFields(board, {
    maybeSelection: maybeSelection => Option.map(maybeSelection, change),
  })

const changeSelectionWhere = (
  board: Board,
  matches: (selection: Selection) => boolean,
  change: (selection: Selection) => Selection,
): Board =>
  changeSelection(board, selection =>
    matches(selection) ? change(selection) : selection,
  )

const itemsOf = (checklist: Checklist): ReadonlyArray<ChecklistItem> =>
  Checklist.match<ReadonlyArray<ChecklistItem>>(checklist, {
    Loading: () => [],
    Failed: () => [],
    Loaded: ({ items }) => items,
  })

const changeItem = (
  checklist: Checklist,
  key: number,
  change: (item: ChecklistItem) => ChecklistItem,
): Checklist =>
  Checklist.match<Checklist>(checklist, {
    Loading: () => checklist,
    Failed: () => checklist,
    Loaded: ({ items }) =>
      Checklist.Loaded({
        items: items.map(item => (item.key === key ? change(item) : item)),
      }),
  })

const removeItem = (checklist: Checklist, key: number): Checklist =>
  Checklist.match<Checklist>(checklist, {
    Loading: () => checklist,
    Failed: () => checklist,
    Loaded: ({ items }) =>
      Checklist.Loaded({ items: items.filter(item => item.key !== key) }),
  })

const appendItem = (checklist: Checklist, item: ChecklistItem): Checklist =>
  Checklist.match<Checklist>(checklist, {
    Loading: () => checklist,
    Failed: () => checklist,
    Loaded: ({ items }) => Checklist.Loaded({ items: [...items, item] }),
  })

type Destination = Readonly<{ column: Column; index: number }>

const destinationOf = (
  board: Board,
  column: Column,
  index: number,
  direction: Direction,
): Option.Option<Destination> => {
  if (direction === 'up') {
    return index > 0
      ? Option.some({ column, index: index - 1 })
      : Option.none()
  }
  if (direction === 'down') {
    return index < cardsIn(board, column).length - 1
      ? Option.some({ column, index: index + 1 })
      : Option.none()
  }
  const step = direction === 'left' ? -1 : 1
  return Option.map(
    Option.fromNullishOr(COLUMNS[COLUMNS.indexOf(column) + step]),
    target => ({ column: target, index: cardsIn(board, target).length }),
  )
}

const canMoveTo = (
  board: Board,
  from: Column,
  destination: Destination,
): boolean => {
  if (destination.column === from) {
    return true
  }
  if (!ColumnState.guards.Loaded(board[destination.column])) {
    return false
  }
  return destination.column !== 'doing' || cardsIn(board, 'doing').length < WIP_LIMIT
}

const openBoard = (model: Model): Update.Return<Model, Message> => {
  const visit = model.visits + 1
  return {
    model: modifyFields(model, {
      visits: () => visit,
      page: () => Page.Board({ board: initBoard(visit) }),
    }),
    commands: fetchColumns(visit),
  }
}

const openArchive = (model: Model): Update.Return<Model, Message> => {
  const visit = model.visits + 1
  return {
    model: modifyFields(model, {
      visits: () => visit,
      page: () =>
        Page.Archive({
          archive: Archive.make({ visit, state: ArchiveState.Loading() }),
        }),
    }),
    commands: [FetchArchived({ visit })],
  }
}

const runBoard = (
  model: Model,
  step: BoardStep,
): Update.Return<Model, Message> => {
  const next = modifyFields(model, {
    page: () => Page.Board({ board: step.model }),
  })
  return step.commands === undefined
    ? { model: next }
    : { model: next, commands: step.commands }
}

const runArchive = (
  model: Model,
  step: ArchiveStep,
): Update.Return<Model, Message> => {
  const next = modifyFields(model, {
    page: () => Page.Archive({ archive: step.model }),
  })
  return step.commands === undefined
    ? { model: next }
    : { model: next, commands: step.commands }
}

const onBoard = (
  model: Model,
  step: (board: Board) => BoardStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Board: ({ board }) => runBoard(model, step(board)),
    Archive: () => ({ model }),
  })

const onBoardVisit = (
  model: Model,
  visit: number,
  step: (board: Board) => BoardStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Board: ({ board }) =>
      board.visit === visit ? runBoard(model, step(board)) : { model },
    Archive: () => ({ model }),
  })

const onArchive = (
  model: Model,
  step: (archive: Archive) => ArchiveStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Board: () => ({ model }),
    Archive: ({ archive }) => runArchive(model, step(archive)),
  })

const onArchiveVisit = (
  model: Model,
  visit: number,
  step: (archive: Archive) => ArchiveStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Board: () => ({ model }),
    Archive: ({ archive }) =>
      archive.visit === visit ? runArchive(model, step(archive)) : { model },
  })

const onSelection = (
  board: Board,
  step: (selection: Selection) => BoardStep,
): BoardStep =>
  Option.match(board.maybeSelection, {
    onNone: () => ({ model: board }),
    onSome: step,
  })

const moveStep = (board: Board, key: number, direction: Direction): BoardStep =>
  Option.match(locateCard(board, key), {
    onNone: () => ({ model: board }),
    onSome: ({ column, index, card }) =>
      Option.match(destinationOf(board, column, index, direction), {
        onNone: () => ({ model: board }),
        onSome: destination =>
          Option.match(card.maybeId, {
            onNone: () => ({ model: board }),
            onSome: id =>
              canMoveTo(board, column, destination)
                ? {
                    model: modifyFields(
                      placeCard(board, key, destination.column, destination.index),
                      { maybeMoveError: () => Option.none() },
                    ),
                    commands: [
                      MoveCard({
                        visit: board.visit,
                        key,
                        id,
                        column: destination.column,
                        index: destination.index,
                        fromColumn: column,
                        fromIndex: index,
                      }),
                    ],
                  }
                : { model: board },
          }),
      }),
  })

const selectStep = (board: Board, key: number, id: number): BoardStep => {
  const token = board.nextKey + 1
  const selection = Selection.make({
    key,
    token,
    renameTitle: '',
    maybeRenameError: Option.none(),
    checklist: Checklist.Loading(),
    itemText: '',
    maybeItemError: Option.none(),
  })
  return {
    model: modifyFields(board, {
      nextKey: () => token,
      maybeSelection: () => Option.some(selection),
    }),
    commands: [FetchChecklist({ visit: board.visit, token, id })],
  }
}

const renameStep = (board: Board, selection: Selection): BoardStep => {
  const title = selection.renameTitle.trim()
  return Option.match(locateCard(board, selection.key), {
    onNone: () => ({ model: board }),
    onSome: ({ card }) =>
      Option.match(card.maybeId, {
        onNone: () => ({ model: board }),
        onSome: id =>
          title === ''
            ? { model: board }
            : {
                model: changeSelection(
                  changeCard(board, selection.key, current =>
                    modifyFields(current, { title: () => title }),
                  ),
                  current =>
                    modifyFields(current, {
                      maybeRenameError: () => Option.none(),
                    }),
                ),
                commands: [
                  RenameCard({
                    visit: board.visit,
                    key: selection.key,
                    id,
                    title,
                    previousTitle: card.title,
                  }),
                ],
              },
      }),
  })
}

const archiveStep = (board: Board, selection: Selection): BoardStep =>
  Option.match(locateCard(board, selection.key), {
    onNone: () => ({ model: board }),
    onSome: ({ column, index, card }) =>
      Option.match(card.maybeId, {
        onNone: () => ({ model: board }),
        onSome: id => ({
          model: modifyFields(withoutCard(board, selection.key), {
            maybeSelection: () => Option.none(),
            maybeArchiveError: () => Option.none(),
          }),
          commands: [
            ArchiveCard({ visit: board.visit, card, id, column, index }),
          ],
        }),
      }),
  })

const loadChecklist = (
  board: Board,
  token: number,
  items: ReadonlyArray<{ id: number; text: string; done: boolean }>,
): Board => {
  const firstKey = board.nextKey + 1
  const loaded = items.map((item, index) =>
    ChecklistItem.make({
      key: firstKey + index,
      maybeId: Option.some(item.id),
      text: item.text,
      done: item.done,
    }),
  )
  return modifyFields(
    changeSelectionWhere(
      board,
      selection => selection.token === token,
      selection =>
        modifyFields(selection, {
          checklist: () => Checklist.Loaded({ items: loaded }),
        }),
    ),
    { nextKey: () => board.nextKey + items.length },
  )
}

const toggleStep = (
  board: Board,
  selection: Selection,
  itemKey: number,
): BoardStep => {
  const maybeItem = Option.fromNullishOr(
    itemsOf(selection.checklist).find(item => item.key === itemKey),
  )
  return Option.match(maybeItem, {
    onNone: () => ({ model: board }),
    onSome: item =>
      Option.match(serverIdOf(board, selection.key), {
        onNone: () => ({ model: board }),
        onSome: cardId =>
          Option.match(item.maybeId, {
            onNone: () => ({ model: board }),
            onSome: itemId => {
              const nextDone = !item.done
              const counted = changeCard(board, selection.key, card =>
                modifyFields(card, {
                  done: current => current + (nextDone ? 1 : -1),
                }),
              )
              return {
                model: changeSelection(counted, current =>
                  modifyFields(current, {
                    checklist: checklist =>
                      changeItem(checklist, itemKey, changed =>
                        modifyFields(changed, { done: () => nextDone }),
                      ),
                    maybeItemError: () => Option.none(),
                  }),
                ),
                commands: [
                  ToggleItem({
                    visit: board.visit,
                    token: selection.token,
                    cardKey: selection.key,
                    cardId,
                    itemKey,
                    itemId,
                    done: nextDone,
                  }),
                ],
              }
            },
          }),
      }),
  })
}

const addItemStep = (board: Board, selection: Selection): BoardStep => {
  const text = selection.itemText.trim()
  if (text === '' || !Checklist.guards.Loaded(selection.checklist)) {
    return { model: board }
  }
  return Option.match(serverIdOf(board, selection.key), {
    onNone: () => ({ model: board }),
    onSome: cardId => {
      const itemKey = board.nextKey + 1
      const item = ChecklistItem.make({
        key: itemKey,
        maybeId: Option.none(),
        text,
        done: false,
      })
      const counted = changeCard(
        modifyFields(board, { nextKey: () => itemKey }),
        selection.key,
        card => modifyFields(card, { total: total => total + 1 }),
      )
      return {
        model: changeSelection(counted, current =>
          modifyFields(current, {
            checklist: checklist => appendItem(checklist, item),
            itemText: () => '',
            maybeItemError: () => Option.none(),
          }),
        ),
        commands: [
          AddItem({
            visit: board.visit,
            token: selection.token,
            cardKey: selection.key,
            cardId,
            itemKey,
            text,
          }),
        ],
      }
    },
  })
}

export const update = (model: Model, message: Message): Update.Return<Model, Message> =>
  Message.match<Update.Return<Model, Message>>(message, {
    ClickedBoardTab: () =>
      Page.match<Update.Return<Model, Message>>(model.page, {
        Board: () => ({ model }),
        Archive: () => openBoard(model),
      }),

    ClickedArchiveTab: () =>
      Page.match<Update.Return<Model, Message>>(model.page, {
        Board: () => openArchive(model),
        Archive: () => ({ model }),
      }),

    SucceededFetchCards: ({ visit, column, cards }) =>
      onBoardVisit(model, visit, board => ({
        model: loadColumn(board, column, cards),
      })),

    FailedFetchCards: ({ visit, column, error }) =>
      onBoardVisit(model, visit, board => ({
        model: setColumn(board, column, ColumnState.Failed({ error })),
      })),

    ClickedRetryColumn: ({ column }) =>
      onBoard(model, board =>
        ColumnState.guards.Failed(board[column])
          ? {
              model: setColumn(board, column, ColumnState.Loading()),
              commands: [FetchCards({ visit: board.visit, column })],
            }
          : { model: board },
      ),

    UpdatedNewCardTitle: ({ value }) =>
      onBoard(model, board => ({
        model: modifyFields(board, { newCardTitle: () => value }),
      })),

    SubmittedNewCard: () =>
      onBoard(model, board => {
        const title = board.newCardTitle.trim()
        if (title === '' || !ColumnState.guards.Loaded(board.todo)) {
          return { model: board }
        }
        const key = board.nextKey + 1
        const card = BoardCard.make({
          key,
          maybeId: Option.none(),
          title,
          done: 0,
          total: 0,
        })
        const added = changeCards(
          modifyFields(board, {
            nextKey: () => key,
            newCardTitle: () => '',
            maybeAddError: () => Option.none(),
          }),
          'todo',
          cards => [...cards, card],
        )
        return {
          model: added,
          commands: [AddCard({ visit: board.visit, key, title })],
        }
      }),

    SucceededAddCard: ({ visit, key, id }) =>
      onBoardVisit(model, visit, board => ({
        model: changeCard(board, key, card =>
          modifyFields(card, { maybeId: () => Option.some(id) }),
        ),
      })),

    FailedAddCard: ({ visit, key, error }) =>
      onBoardVisit(model, visit, board => ({
        model: modifyFields(withoutCard(board, key), {
          maybeAddError: () => Option.some(error),
        }),
      })),

    ClickedCard: ({ key }) =>
      onBoard(model, board =>
        Option.match(locateCard(board, key), {
          onNone: () => ({ model: board }),
          onSome: ({ card }) =>
            Option.match(card.maybeId, {
              onNone: () => ({ model: board }),
              onSome: id => selectStep(board, key, id),
            }),
        }),
      ),

    ClickedMoveCard: ({ key, direction }) =>
      onBoard(model, board => moveStep(board, key, direction)),

    SucceededMoveCard: ({ visit }) =>
      onBoardVisit(model, visit, board => ({ model: board })),

    FailedMoveCard: ({ visit, key, fromColumn, fromIndex, error }) =>
      onBoardVisit(model, visit, board => ({
        model: modifyFields(placeCard(board, key, fromColumn, fromIndex), {
          maybeMoveError: () => Option.some(error),
        }),
      })),

    UpdatedRenameTitle: ({ value }) =>
      onBoard(model, board => ({
        model: changeSelection(board, selection =>
          modifyFields(selection, { renameTitle: () => value }),
        ),
      })),

    SubmittedRename: () =>
      onBoard(model, board => onSelection(board, selection => renameStep(board, selection))),

    SucceededRenameCard: ({ visit }) =>
      onBoardVisit(model, visit, board => ({ model: board })),

    FailedRenameCard: ({ visit, key, previousTitle, error }) =>
      onBoardVisit(model, visit, board => {
        const reverted = changeCard(board, key, card =>
          modifyFields(card, { title: () => previousTitle }),
        )
        return {
          model: changeSelectionWhere(
            reverted,
            selection => selection.key === key,
            selection =>
              modifyFields(selection, {
                maybeRenameError: () => Option.some(error),
              }),
          ),
        }
      }),

    ClickedArchiveCard: () =>
      onBoard(model, board =>
        onSelection(board, selection => archiveStep(board, selection)),
      ),

    SucceededArchiveCard: ({ visit }) =>
      onBoardVisit(model, visit, board => ({ model: board })),

    FailedArchiveCard: ({ visit, card, column, index, error }) =>
      onBoardVisit(model, visit, board => ({
        model: modifyFields(insertCard(board, column, index, card), {
          maybeArchiveError: () => Option.some(error),
        }),
      })),

    SucceededFetchChecklist: ({ visit, token, items }) =>
      onBoardVisit(model, visit, board => ({
        model: loadChecklist(board, token, items),
      })),

    FailedFetchChecklist: ({ visit, token, error }) =>
      onBoardVisit(model, visit, board => ({
        model: changeSelectionWhere(
          board,
          selection => selection.token === token,
          selection =>
            modifyFields(selection, {
              checklist: () => Checklist.Failed({ error }),
            }),
        ),
      })),

    ClickedToggleItem: ({ key }) =>
      onBoard(model, board =>
        onSelection(board, selection => toggleStep(board, selection, key)),
      ),

    SucceededToggleItem: ({ visit }) =>
      onBoardVisit(model, visit, board => ({ model: board })),

    FailedToggleItem: ({ visit, token, cardKey, itemKey, done, error }) =>
      onBoardVisit(model, visit, board => {
        const reverted = changeCard(board, cardKey, card =>
          modifyFields(card, {
            done: current => current + (done ? -1 : 1),
          }),
        )
        return {
          model: changeSelectionWhere(
            reverted,
            selection => selection.token === token,
            selection =>
              modifyFields(selection, {
                checklist: checklist =>
                  changeItem(checklist, itemKey, item =>
                    modifyFields(item, { done: () => !done }),
                  ),
                maybeItemError: () => Option.some(error),
              }),
          ),
        }
      }),

    UpdatedItemText: ({ value }) =>
      onBoard(model, board => ({
        model: changeSelection(board, selection =>
          modifyFields(selection, { itemText: () => value }),
        ),
      })),

    SubmittedItem: () =>
      onBoard(model, board => onSelection(board, selection => addItemStep(board, selection))),

    SucceededAddItem: ({ visit, token, itemKey, id }) =>
      onBoardVisit(model, visit, board => ({
        model: changeSelectionWhere(
          board,
          selection => selection.token === token,
          selection =>
            modifyFields(selection, {
              checklist: checklist =>
                changeItem(checklist, itemKey, item =>
                  modifyFields(item, { maybeId: () => Option.some(id) }),
                ),
            }),
        ),
      })),

    FailedAddItem: ({ visit, token, cardKey, itemKey, error }) =>
      onBoardVisit(model, visit, board => {
        const reverted = changeCard(board, cardKey, card =>
          modifyFields(card, { total: total => total - 1 }),
        )
        return {
          model: changeSelectionWhere(
            reverted,
            selection => selection.token === token,
            selection =>
              modifyFields(selection, {
                checklist: checklist => removeItem(checklist, itemKey),
                maybeItemError: () => Option.some(error),
              }),
          ),
        }
      }),

    SucceededFetchArchived: ({ visit, cards }) =>
      onArchiveVisit(model, visit, archive => ({
        model: modifyFields(archive, {
          state: () =>
            ArchiveState.Loaded({
              cards,
              maybeRestoreError: Option.none(),
            }),
        }),
      })),

    FailedFetchArchived: ({ visit, error }) =>
      onArchiveVisit(model, visit, archive => ({
        model: modifyFields(archive, {
          state: () => ArchiveState.Failed({ error }),
        }),
      })),

    ClickedRestoreCard: ({ id }) =>
      onArchive(model, archive =>
        ArchiveState.guards.Loaded(archive.state)
          ? restoreStep(archive, archive.state.cards, id)
          : { model: archive },
      ),

    SucceededRestoreCard: ({ visit }) =>
      onArchiveVisit(model, visit, archive => ({ model: archive })),

    FailedRestoreCard: ({ visit, card, index, error }) =>
      onArchiveVisit(model, visit, archive => ({
        model: modifyFields(archive, {
          state: state =>
            ArchiveState.match<ArchiveState>(state, {
              Loading: () => state,
              Failed: () => state,
              Loaded: loaded =>
                ArchiveState.Loaded({
                  cards: insertedAt(loaded.cards, index, card),
                  maybeRestoreError: Option.some(error),
                }),
            }),
        }),
      })),
  })

const loadColumn = (
  board: Board,
  column: Column,
  cards: ReadonlyArray<{ id: number; title: string; done: number; total: number }>,
): Board => {
  const firstKey = board.nextKey + 1
  const loaded = cards.map((card, index) =>
    BoardCard.make({
      key: firstKey + index,
      maybeId: Option.some(card.id),
      title: card.title,
      done: card.done,
      total: card.total,
    }),
  )
  return modifyFields(
    setColumn(board, column, ColumnState.Loaded({ cards: loaded })),
    { nextKey: () => board.nextKey + cards.length },
  )
}

const restoreStep = (
  archive: Archive,
  cards: ReadonlyArray<ArchivedCard>,
  id: number,
): ArchiveStep =>
  Option.match(Option.fromNullishOr(cards.find(card => card.id === id)), {
    onNone: () => ({ model: archive }),
    onSome: card => {
      const index = cards.indexOf(card)
      return {
        model: modifyFields(archive, {
          state: () =>
            ArchiveState.Loaded({
              cards: cards.filter(candidate => candidate.id !== id),
              maybeRestoreError: Option.none(),
            }),
        }),
        commands: [RestoreCard({ visit: archive.visit, card, index })],
      }
    },
  })

// COMMAND

const attempt = <A>(run: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({
    try: run,
    catch: error => (error instanceof Error ? error.message : String(error)),
  })

const FetchCards = Command.define('FetchCards', {
  args: { visit: Schema.Number, column: Column },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ visit, column }) =>
    attempt(() => fetchCards(column)).pipe(
      Effect.map(cards => Message.SucceededFetchCards({ visit, column, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchCards({ visit, column, error })),
      ),
    ),
})

const MoveCard = Command.define('MoveCard', {
  args: {
    visit: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ visit, key, id, column, index, fromColumn, fromIndex }) =>
    attempt(() => moveCard(id, column, index)).pipe(
      Effect.map(() => Message.SucceededMoveCard({ visit })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedMoveCard({ visit, key, fromColumn, fromIndex, error }),
        ),
      ),
    ),
})

const AddCard = Command.define('AddCard', {
  args: { visit: Schema.Number, key: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ visit, key, title }) =>
    attempt(() => addCard('todo', title)).pipe(
      Effect.map(({ id }) => Message.SucceededAddCard({ visit, key, id })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ visit, key, error })),
      ),
    ),
})

const RenameCard = Command.define('RenameCard', {
  args: {
    visit: Schema.Number,
    key: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ visit, key, id, title, previousTitle }) =>
    attempt(() => renameCard(id, title)).pipe(
      Effect.map(() => Message.SucceededRenameCard({ visit })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedRenameCard({ visit, key, previousTitle, error }),
        ),
      ),
    ),
})

const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    visit: Schema.Number,
    card: BoardCard,
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ visit, card, id, column, index }) =>
    attempt(() => archiveCard(id)).pipe(
      Effect.map(() => Message.SucceededArchiveCard({ visit })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedArchiveCard({ visit, card, column, index, error }),
        ),
      ),
    ),
})

const FetchChecklist = Command.define('FetchChecklist', {
  args: { visit: Schema.Number, token: Schema.Number, id: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ visit, token, id }) =>
    attempt(() => fetchChecklist(id)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({ visit, token, items }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchChecklist({ visit, token, error })),
      ),
    ),
})

const ToggleItem = Command.define('ToggleItem', {
  args: {
    visit: Schema.Number,
    token: Schema.Number,
    cardKey: Schema.Number,
    cardId: Schema.Number,
    itemKey: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ visit, token, cardKey, cardId, itemKey, itemId, done }) =>
    attempt(() => toggleItem(cardId, itemId, done)).pipe(
      Effect.map(() => Message.SucceededToggleItem({ visit })),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedToggleItem({
            visit,
            token,
            cardKey,
            itemKey,
            done,
            error,
          }),
        ),
      ),
    ),
})

const AddItem = Command.define('AddItem', {
  args: {
    visit: Schema.Number,
    token: Schema.Number,
    cardKey: Schema.Number,
    cardId: Schema.Number,
    itemKey: Schema.Number,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ visit, token, cardKey, cardId, itemKey, text }) =>
    attempt(() => addItem(cardId, text)).pipe(
      Effect.map(({ id }) =>
        Message.SucceededAddItem({ visit, token, itemKey, id }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedAddItem({ visit, token, cardKey, itemKey, error }),
        ),
      ),
    ),
})

const FetchArchived = Command.define('FetchArchived', {
  args: { visit: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ visit }) =>
    attempt(() => fetchArchived()).pipe(
      Effect.map(cards => Message.SucceededFetchArchived({ visit, cards })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchArchived({ visit, error })),
      ),
    ),
})

const RestoreCard = Command.define('RestoreCard', {
  args: {
    visit: Schema.Number,
    card: ArchivedCard,
    index: Schema.Number,
  },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ visit, card, index }) =>
    attempt(() => restoreCard(card.id)).pipe(
      Effect.map(() => Message.SucceededRestoreCard({ visit })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ visit, card, index, error })),
      ),
    ),
})

// VIEW

const cardLabel = (card: BoardCard): string =>
  Option.match(card.maybeId, {
    onNone: () => card.title,
    onSome: id => `#${id} ${card.title}`,
  })

const destinationEnabled = (
  board: Board,
  column: Column,
  index: number,
  direction: Direction,
): Option.Option<boolean> =>
  Option.map(destinationOf(board, column, index, direction), destination =>
    canMoveTo(board, column, destination),
  )

const viewMoveButton = (
  board: Board,
  column: Column,
  card: BoardCard,
  index: number,
  direction: Direction,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(destinationEnabled(board, column, index, direction), {
    onNone: () => h.empty,
    onSome: enabled =>
      h.button(
        [
          h.Type('button'),
          h.DataAttribute('testid', direction),
          h.Disabled(!enabled),
          h.OnClick(Message.ClickedMoveCard({ key: card.key, direction })),
        ],
        [direction],
      ),
  })

const viewSavedCard = (
  board: Board,
  column: Column,
  card: BoardCard,
  index: number,
  id: number,
  h: HtmlBuilder<Message>,
): Html =>
  h.keyed('li')(String(card.key), [h.Class('flex items-center gap-2')], [
    h.div(
      [
        h.DataAttribute('testid', 'card'),
        h.Class('flex-1 rounded border px-2 py-1 cursor-pointer bg-white'),
        h.OnClick(Message.ClickedCard({ key: card.key })),
      ],
      [`#${id} ${card.title} · ${card.done}/${card.total}`],
    ),
    h.div(
      [h.Class('flex gap-1')],
      [
        viewMoveButton(board, column, card, index, 'left', h),
        viewMoveButton(board, column, card, index, 'right', h),
        viewMoveButton(board, column, card, index, 'up', h),
        viewMoveButton(board, column, card, index, 'down', h),
      ],
    ),
  ])

const viewPendingCard = (card: BoardCard, h: HtmlBuilder<Message>): Html =>
  h.keyed('li')(String(card.key), [h.Class('flex items-center gap-2')], [
    h.div(
      [
        h.DataAttribute('testid', 'card'),
        h.Class('flex-1 rounded border px-2 py-1 bg-white text-gray-500'),
      ],
      [`${card.title} (adding…)`],
    ),
  ])

const viewCard = (
  board: Board,
  column: Column,
  card: BoardCard,
  index: number,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(card.maybeId, {
    onNone: () => viewPendingCard(card, h),
    onSome: id => viewSavedCard(board, column, card, index, id, h),
  })

const headingText = (board: Board, column: Column): string =>
  ColumnState.match<string>(board[column], {
    Loading: () => COLUMN_LABELS[column],
    Failed: () => COLUMN_LABELS[column],
    Loaded: ({ cards }) => `${COLUMN_LABELS[column]} (${cards.length})`,
  })

const viewColumnBody = (
  board: Board,
  column: Column,
  h: HtmlBuilder<Message>,
): Html =>
  ColumnState.match<Html>(board[column], {
    Loading: () =>
      h.p([h.DataAttribute('testid', 'loading'), h.Class('text-gray-500')], [
        'loading',
      ]),
    Failed: ({ error }) =>
      h.div([h.Class('flex flex-col gap-2')], [
        h.p([h.Class('text-red-700')], [`error: ${error}`]),
        h.button(
          [
            h.Type('button'),
            h.DataAttribute('testid', `retry-${column}`),
            h.OnClick(Message.ClickedRetryColumn({ column })),
          ],
          ['retry'],
        ),
      ]),
    Loaded: ({ cards }) =>
      h.ul(
        [h.Class('flex flex-col gap-2')],
        cards.map((card, index) => viewCard(board, column, card, index, h)),
      ),
  })

const viewAddForm = (board: Board, h: HtmlBuilder<Message>): Html => {
  const loaded = ColumnState.guards.Loaded(board.todo)
  return h.div([h.Class('flex flex-col gap-2')], [
    h.form(
      [
        h.Class('flex gap-2'),
        h.OnSubmit(Message.SubmittedNewCard()),
      ],
      [
        h.input([
          h.Type('text'),
          h.DataAttribute('testid', 'new-card'),
          h.Placeholder('New card title'),
          h.AriaLabel('New card title'),
          h.Value(board.newCardTitle),
          h.OnInput(value => Message.UpdatedNewCardTitle({ value })),
          h.Class('flex-1 rounded border px-2 py-1'),
        ]),
        h.button(
          [
            h.Type('submit'),
            h.DataAttribute('testid', 'add-card'),
            h.Disabled(!loaded),
            h.Class('rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50'),
          ],
          ['add'],
        ),
      ],
    ),
    Option.match(board.maybeAddError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p(
          [h.DataAttribute('testid', 'add-error'), h.Class('text-red-700')],
          [`add error: ${error}`],
        ),
    }),
  ])
}

const viewColumn = (board: Board, column: Column, h: HtmlBuilder<Message>): Html =>
  h.section(
    [
      h.DataAttribute('testid', `col-${column}`),
      h.Class('flex flex-col gap-3 rounded bg-gray-100 p-3 min-h-64'),
    ],
    [
      h.h2(
        [h.DataAttribute('testid', `head-${column}`), h.Class('font-semibold')],
        [headingText(board, column)],
      ),
      viewColumnBody(board, column, h),
      column === 'todo' ? viewAddForm(board, h) : h.empty,
    ],
  )

const viewChecklist = (checklist: Checklist, h: HtmlBuilder<Message>): Html =>
  h.div([h.DataAttribute('testid', 'checklist'), h.Class('flex flex-col gap-2')], [
    Checklist.match<Html>(checklist, {
      Loading: () => h.p([h.Class('text-gray-500')], ['loading checklist']),
      Failed: ({ error }) =>
        h.p([h.Class('text-red-700')], [`checklist error: ${error}`]),
      Loaded: ({ items }) => {
        const done = items.filter(item => item.done).length
        return h.div([h.Class('flex flex-col gap-2')], [
          h.ul(
            [h.Class('flex flex-col gap-1')],
            items.map(item =>
              h.keyed('li')(String(item.key), [h.Class('flex items-center gap-2')], [
                h.span([h.DataAttribute('testid', 'item')], [
                  `${item.done ? '[x]' : '[ ]'} ${item.text}${Option.isNone(item.maybeId) ? ' (adding…)' : ''}`,
                ]),
                Option.match(item.maybeId, {
                  onNone: () => h.empty,
                  onSome: () =>
                    h.button(
                      [
                        h.Type('button'),
                        h.DataAttribute('testid', 'toggle'),
                        h.OnClick(Message.ClickedToggleItem({ key: item.key })),
                      ],
                      ['toggle'],
                    ),
                }),
              ]),
            ),
          ),
          h.p(
            [h.DataAttribute('testid', 'progress')],
            [`${done}/${items.length} done`],
          ),
        ])
      },
    }),
  ])

const viewSelection = (
  board: Board,
  selection: Selection,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(locateCard(board, selection.key), {
    onNone: () => h.p([], ['select a card']),
    onSome: ({ column, card }) =>
      h.div([h.Class('flex flex-col gap-4')], [
        h.h2([h.Class('text-lg font-semibold')], [cardLabel(card)]),
        h.p([], [`in ${COLUMN_LABELS[column]}`]),
        h.form([h.Class('flex gap-2'), h.OnSubmit(Message.SubmittedRename())], [
          h.input([
            h.Type('text'),
            h.DataAttribute('testid', 'title-input'),
            h.AriaLabel('Card title'),
            h.Value(selection.renameTitle),
            h.OnInput(value => Message.UpdatedRenameTitle({ value })),
            h.Class('flex-1 rounded border px-2 py-1'),
          ]),
          h.button(
            [
              h.Type('submit'),
              h.DataAttribute('testid', 'rename'),
              h.Class('rounded bg-blue-600 px-3 py-1 text-white'),
            ],
            ['rename'],
          ),
        ]),
        Option.match(selection.maybeRenameError, {
          onNone: () => h.empty,
          onSome: error =>
            h.p([h.Class('text-red-700')], [`rename error: ${error}`]),
        }),
        h.button(
          [
            h.Type('button'),
            h.DataAttribute('testid', 'archive'),
            h.OnClick(Message.ClickedArchiveCard()),
            h.Class('self-start rounded border px-3 py-1'),
          ],
          ['archive'],
        ),
        viewChecklist(selection.checklist, h),
        h.form([h.Class('flex gap-2'), h.OnSubmit(Message.SubmittedItem())], [
          h.input([
            h.Type('text'),
            h.DataAttribute('testid', 'item-input'),
            h.AriaLabel('New checklist item'),
            h.Value(selection.itemText),
            h.OnInput(value => Message.UpdatedItemText({ value })),
            h.Class('flex-1 rounded border px-2 py-1'),
          ]),
          h.button(
            [
              h.Type('submit'),
              h.DataAttribute('testid', 'add-item'),
              h.Disabled(!Checklist.guards.Loaded(selection.checklist)),
              h.Class('rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50'),
            ],
            ['add item'],
          ),
        ]),
        Option.match(selection.maybeItemError, {
          onNone: () => h.empty,
          onSome: error =>
            h.p([h.Class('text-red-700')], [`item error: ${error}`]),
        }),
      ]),
  })

const viewBoard = (board: Board, h: HtmlBuilder<Message>): Html =>
  h.div([h.DataAttribute('testid', 'board'), h.Class('flex flex-col gap-4')], [
    Option.match(board.maybeMoveError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p(
          [h.DataAttribute('testid', 'move-error'), h.Class('text-red-700')],
          [`move error: ${error}`],
        ),
    }),
    h.div(
      [h.Class('grid grid-cols-1 gap-4 md:grid-cols-3')],
      COLUMNS.map(column => viewColumn(board, column, h)),
    ),
    Option.match(board.maybeArchiveError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p(
          [h.DataAttribute('testid', 'archive-error'), h.Class('text-red-700')],
          [`archive error: ${error}`],
        ),
    }),
    h.section(
      [
        h.DataAttribute('testid', 'detail'),
        h.Class('rounded border bg-white p-4'),
      ],
      [
        Option.match(board.maybeSelection, {
          onNone: () => h.p([], ['select a card']),
          onSome: selection => viewSelection(board, selection, h),
        }),
      ],
    ),
  ])

const viewArchiveRows = (
  cards: ReadonlyArray<ArchivedCard>,
  maybeRestoreError: Option.Option<string>,
  h: HtmlBuilder<Message>,
): Html =>
  h.div([h.Class('flex flex-col gap-2')], [
    h.ul(
      [h.Class('flex flex-col gap-2')],
      cards.map(card =>
        h.keyed('li')(String(card.id), [h.Class('flex items-center gap-2')], [
          h.span(
            [h.DataAttribute('testid', 'archived-card'), h.Class('flex-1')],
            [`#${card.id} ${card.title}`],
          ),
          h.button(
            [
              h.Type('button'),
              h.DataAttribute('testid', 'restore'),
              h.OnClick(Message.ClickedRestoreCard({ id: card.id })),
            ],
            ['restore'],
          ),
        ]),
      ),
    ),
    Option.match(maybeRestoreError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p(
          [h.DataAttribute('testid', 'restore-error'), h.Class('text-red-700')],
          [`restore error: ${error}`],
        ),
    }),
  ])

const viewArchive = (archive: Archive, h: HtmlBuilder<Message>): Html =>
  h.section(
    [h.DataAttribute('testid', 'archived'), h.Class('rounded bg-gray-100 p-4')],
    [
      ArchiveState.match<Html>(archive.state, {
        Loading: () => h.p([h.Class('text-gray-500')], ['loading archive']),
        Failed: ({ error }) =>
          h.p([h.Class('text-red-700')], [`archive error: ${error}`]),
        Loaded: ({ cards, maybeRestoreError }) =>
          viewArchiveRows(cards, maybeRestoreError, h),
      }),
    ],
  )

const tabClass = 'rounded border px-3 py-1'

export const view = (model: Model, h: HtmlBuilder<Message>): Document => {
  const onBoardPage = Page.guards.Board(model.page)
  return {
    title: 'Sprint board',
    body: h.div([h.Class('mx-auto flex max-w-6xl flex-col gap-4 p-4')], [
      h.h1([h.Class('text-2xl font-bold')], ['Sprint board']),
      h.nav([h.Class('flex gap-2')], [
        h.button(
          [
            h.Type('button'),
            h.DataAttribute('testid', 'tab-board'),
            h.AriaCurrent(onBoardPage ? 'page' : 'false'),
            h.Class(tabClass),
            h.OnClick(Message.ClickedBoardTab()),
          ],
          ['Board'],
        ),
        h.button(
          [
            h.Type('button'),
            h.DataAttribute('testid', 'tab-archive'),
            h.AriaCurrent(onBoardPage ? 'false' : 'page'),
            h.Class(tabClass),
            h.OnClick(Message.ClickedArchiveTab()),
          ],
          ['Archive'],
        ),
      ]),
      Page.match<Html>(model.page, {
        Board: ({ board }) => viewBoard(board, h),
        Archive: ({ archive }) => viewArchive(archive, h),
      }),
    ]),
  }
}

