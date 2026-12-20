import { Effect, Option, Schema } from 'effect'
import { Command, Runtime, type Update } from 'foldkit'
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
import {
  columnBodyOf,
  keepCards,
  locate,
  loadedItems,
  mapCardById,
  mapCards,
  mapChecklistItems,
  mapSelected,
  mapSelectedWhen,
  movesFor,
  placeCard,
  removeCardAt,
  withColumnBody,
} from './board'
import { Message } from './message'
import {
  Archived,
  ArchiveList,
  ArchiveModel,
  BoardModel,
  Card,
  CardData,
  Checklist,
  ChecklistItem,
  Column,
  ColumnStatus,
  Direction,
  ItemData,
  Model,
  Page,
  Selection,
} from './model'

export { Message } from './message'
export { Model } from './model'
export { view } from './view'

// COMMAND

const failureMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failureMessage })

export const FetchCards = Command.define('FetchCards', {
  args: { column: Column },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ column }) =>
    attempt(() => fetchCards(column)).pipe(
      Effect.map(cards => Message.SucceededFetchCards({ column, cards })),
      Effect.catch(message =>
        Effect.succeed(Message.FailedFetchCards({ column, message })),
      ),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    id: Schema.Number,
    column: Column,
    index: Schema.Number,
    fromColumn: Column,
    fromIndex: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ id, column, index, fromColumn, fromIndex }) =>
    attempt(() => moveCard(id, column, index)).pipe(
      Effect.map(() => Message.SucceededMoveCard({ id })),
      Effect.catch(message =>
        Effect.succeed(
          Message.FailedMoveCard({ id, fromColumn, fromIndex, message }),
        ),
      ),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { key: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ key, title }) =>
    attempt(() => addCard('todo', title)).pipe(
      Effect.map(({ id }) => Message.SucceededAddCard({ key, id })),
      Effect.catch(message =>
        Effect.succeed(Message.FailedAddCard({ key, message })),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: {
    id: Schema.Number,
    title: Schema.String,
    previousTitle: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ id, title, previousTitle }) =>
    attempt(() => renameCard(id, title)).pipe(
      Effect.map(() => Message.SucceededRenameCard({ id })),
      Effect.catch(message =>
        Effect.succeed(
          Message.FailedRenameCard({ id, previousTitle, message }),
        ),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: {
    id: Schema.Number,
    card: Card,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ id, card, column, index }) =>
    attempt(() => archiveCard(id)).pipe(
      Effect.map(() => Message.SucceededArchiveCard({ id })),
      Effect.catch(message =>
        Effect.succeed(
          Message.FailedArchiveCard({ card, column, index, message }),
        ),
      ),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { cardId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ cardId }) =>
    attempt(() => fetchChecklist(cardId)).pipe(
      Effect.map(items => Message.SucceededFetchChecklist({ cardId, items })),
      Effect.catch(message =>
        Effect.succeed(Message.FailedFetchChecklist({ cardId, message })),
      ),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ cardId, itemId, done }) =>
    attempt(() => toggleItem(cardId, itemId, done)).pipe(
      Effect.map(() => Message.SucceededToggleItem({ cardId, itemId })),
      Effect.catch(message =>
        Effect.succeed(
          Message.FailedToggleItem({ cardId, itemId, done, message }),
        ),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: { cardId: Schema.Number, key: Schema.Number, text: Schema.String },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ cardId, key, text }) =>
    attempt(() => addItem(cardId, text)).pipe(
      Effect.map(({ id }) => Message.SucceededAddItem({ cardId, key, id })),
      Effect.catch(message =>
        Effect.succeed(Message.FailedAddItem({ cardId, key, message })),
      ),
    ),
})

export const FetchArchived = Command.define('FetchArchived', {
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: attempt(() => fetchArchived()).pipe(
    Effect.map(cards => Message.SucceededFetchArchived({ cards })),
    Effect.catch(message =>
      Effect.succeed(Message.FailedFetchArchived({ message })),
    ),
  ),
})

export const RestoreCard = Command.define('RestoreCard', {
  args: { card: Archived, index: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ card, index }) =>
    attempt(() => restoreCard(card.id)).pipe(
      Effect.map(() => Message.SucceededRestoreCard({ id: card.id })),
      Effect.catch(message =>
        Effect.succeed(Message.FailedRestoreCard({ card, index, message })),
      ),
    ),
})

// INIT

const emptyBoard: BoardModel = {
  todo: { status: ColumnStatus.Loading(), cards: [] },
  doing: { status: ColumnStatus.Loading(), cards: [] },
  done: { status: ColumnStatus.Loading(), cards: [] },
  nextKey: 1,
  draftNewCard: '',
  maybeAddError: Option.none(),
  maybeMoveError: Option.none(),
  maybeArchiveError: Option.none(),
  selection: Selection.NothingSelected(),
}

const openBoard = (): Update.Return<Model, Message> => ({
  model: { page: Page.BoardPage({ board: emptyBoard }) },
  commands: [
    FetchCards({ column: 'todo' }),
    FetchCards({ column: 'doing' }),
    FetchCards({ column: 'done' }),
  ],
})

const openArchive = (): Update.Return<Model, Message> => ({
  model: {
    page: Page.ArchivePage({
      archive: {
        list: ArchiveList.Loading(),
        maybeRestoreError: Option.none(),
      },
    }),
  },
  commands: [FetchArchived()],
})

export const init: Runtime.ApplicationInit<Model, Message> = () => openBoard()

// UPDATE

type BoardStep = Update.Return<BoardModel, Message>
type ArchiveStep = Update.Return<ArchiveModel, Message>

const onBoard = (
  model: Model,
  step: (board: BoardModel) => BoardStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    BoardPage: ({ board }) => {
      const next = step(board)
      return {
        model: modifyFields(model, {
          page: () => Page.BoardPage({ board: next.model }),
        }),
        commands: next.commands ?? [],
      }
    },
    ArchivePage: () => ({ model }),
  })

const onArchive = (
  model: Model,
  step: (archive: ArchiveModel) => ArchiveStep,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    BoardPage: () => ({ model }),
    ArchivePage: ({ archive }) => {
      const next = step(archive)
      return {
        model: modifyFields(model, {
          page: () => Page.ArchivePage({ archive: next.model }),
        }),
        commands: next.commands ?? [],
      }
    },
  })

const loadColumn = (
  board: BoardModel,
  column: Column,
  cards: ReadonlyArray<CardData>,
): BoardModel => {
  const incomingIds = cards.map(card => card.id)
  const incoming = cards.map(
    (card, index): Card => ({
      key: board.nextKey + index,
      id: Option.some(card.id),
      title: card.title,
      done: card.done,
      total: card.total,
    }),
  )
  const kept = columnBodyOf(board, column).cards.filter(card =>
    Option.match(card.id, {
      onNone: () => true,
      onSome: id => !incomingIds.includes(id),
    }),
  )
  const loaded = withColumnBody(board, column, body =>
    modifyFields(body, {
      status: () => ColumnStatus.Loaded(),
      cards: () => [...incoming, ...kept],
    }),
  )
  return modifyFields(loaded, { nextKey: nextKey => nextKey + cards.length })
}

const startMove = (board: BoardModel, id: number, direction: Direction): BoardStep => {
  const cleared = modifyFields(board, { maybeMoveError: () => Option.none() })
  const maybeLocation = locate(cleared, id)
  if (Option.isNone(maybeLocation)) {
    return { model: cleared }
  }
  const location = maybeLocation.value
  const move = movesFor(cleared, location.column, location.index).find(
    candidate => candidate.direction === direction,
  )
  if (move === undefined || move.disabled) {
    return { model: cleared }
  }
  return {
    model: placeCard(
      removeCardAt(cleared, location),
      move.column,
      move.index,
      location.card,
    ),
    commands: [
      MoveCard({
        id,
        column: move.column,
        index: move.index,
        fromColumn: location.column,
        fromIndex: location.index,
      }),
    ],
  }
}

const selectCard = (board: BoardModel, cardId: number): BoardStep => ({
  model: modifyFields(board, {
    selection: () =>
      Selection.Selected({
        cardId,
        checklist: Checklist.Loading(),
        renameDraft: '',
        maybeRenameError: Option.none(),
        itemDraft: '',
        maybeItemError: Option.none(),
      }),
  }),
  commands: [FetchChecklist({ cardId })],
})

const startRename = (board: BoardModel): BoardStep =>
  Selection.match<BoardStep>(board.selection, {
    NothingSelected: () => ({ model: board }),
    Selected: ({ cardId, renameDraft }) => {
      const title = renameDraft.trim()
      const maybeLocation = locate(board, cardId)
      if (title === '' || Option.isNone(maybeLocation)) {
        return { model: board }
      }
      const previousTitle = maybeLocation.value.card.title
      const renamed = mapSelected(
        mapCardById(board, cardId, card => modifyFields(card, { title: () => title })),
        selected => modifyFields(selected, { maybeRenameError: () => Option.none() }),
      )
      return {
        model: renamed,
        commands: [RenameCard({ id: cardId, title, previousTitle })],
      }
    },
  })

const startArchive = (board: BoardModel): BoardStep =>
  Selection.match<BoardStep>(board.selection, {
    NothingSelected: () => ({ model: board }),
    Selected: ({ cardId }) => {
      const maybeLocation = locate(board, cardId)
      if (Option.isNone(maybeLocation)) {
        return { model: board }
      }
      const location = maybeLocation.value
      return {
        model: modifyFields(removeCardAt(board, location), {
          selection: () => Selection.NothingSelected(),
          maybeArchiveError: () => Option.none(),
        }),
        commands: [
          ArchiveCard({
            id: cardId,
            card: location.card,
            column: location.column,
            index: location.index,
          }),
        ],
      }
    },
  })

const startToggle = (board: BoardModel, itemId: number): BoardStep =>
  Selection.match<BoardStep>(board.selection, {
    NothingSelected: () => ({ model: board }),
    Selected: selected => {
      const maybeItems = loadedItems(selected.checklist)
      if (Option.isNone(maybeItems)) {
        return { model: board }
      }
      const item = maybeItems.value.find(candidate =>
        Option.contains(candidate.id, itemId),
      )
      if (item === undefined) {
        return { model: board }
      }
      const done = !item.done
      const delta = done ? 1 : -1
      const counted = mapCardById(board, selected.cardId, card =>
        modifyFields(card, { done: count => Math.max(0, count + delta) }),
      )
      return {
        model: mapSelected(counted, current =>
          modifyFields(
            mapChecklistItems(current, items =>
              items.map(candidate =>
                Option.contains(candidate.id, itemId)
                  ? modifyFields(candidate, { done: () => done })
                  : candidate,
              ),
            ),
            { maybeItemError: () => Option.none() },
          ),
        ),
        commands: [ToggleItem({ cardId: selected.cardId, itemId, done })],
      }
    },
  })

const startAddItem = (board: BoardModel): BoardStep =>
  Selection.match<BoardStep>(board.selection, {
    NothingSelected: () => ({ model: board }),
    Selected: selected => {
      const text = selected.itemDraft.trim()
      const maybeItems = loadedItems(selected.checklist)
      if (text === '' || Option.isNone(maybeItems)) {
        return { model: board }
      }
      const key = board.nextKey
      const pending: ChecklistItem = {
        key,
        id: Option.none(),
        text,
        done: false,
      }
      const counted = mapCardById(board, selected.cardId, card =>
        modifyFields(card, { total: count => count + 1 }),
      )
      const added = mapSelected(counted, current =>
        modifyFields(
          mapChecklistItems(current, items => [...items, pending]),
          {
            itemDraft: () => '',
            maybeItemError: () => Option.none(),
          },
        ),
      )
      return {
        model: modifyFields(added, { nextKey: count => count + 1 }),
        commands: [AddItem({ cardId: selected.cardId, key, text })],
      }
    },
  })

export const update = (model: Model, message: Message) =>
  Message.match<Update.Return<Model, Message>>(message, {
    ClickedBoardTab: () => openBoard(),
    ClickedArchiveTab: () => openArchive(),

    SucceededFetchCards: ({ column, cards }) =>
      onBoard(model, board => ({ model: loadColumn(board, column, cards) })),
    FailedFetchCards: ({ column, message }) =>
      onBoard(model, board => ({
        model: withColumnBody(board, column, body =>
          modifyFields(body, {
            status: () => ColumnStatus.Failed({ message }),
          }),
        ),
      })),
    ClickedRetryFetchCards: ({ column }) =>
      onBoard(model, board => ({
        model: withColumnBody(board, column, body =>
          modifyFields(body, { status: () => ColumnStatus.Loading() }),
        ),
        commands: [FetchCards({ column })],
      })),

    UpdatedNewCardDraft: ({ text }) =>
      onBoard(model, board => ({
        model: modifyFields(board, { draftNewCard: () => text }),
      })),
    ClickedAddCard: () =>
      onBoard(model, board => {
        const title = board.draftNewCard.trim()
        if (title === '') {
          return { model: board }
        }
        const key = board.nextKey
        const card: Card = { key, id: Option.none(), title, done: 0, total: 0 }
        const added = withColumnBody(board, 'todo', body =>
          modifyFields(body, { cards: cards => [...cards, card] }),
        )
        return {
          model: modifyFields(added, {
            nextKey: count => count + 1,
            draftNewCard: () => '',
            maybeAddError: () => Option.none(),
          }),
          commands: [AddCard({ key, title })],
        }
      }),
    SucceededAddCard: ({ key, id }) =>
      onBoard(model, board => ({
        model: mapCards(board, card =>
          card.key === key
            ? modifyFields(card, { id: () => Option.some(id) })
            : card,
        ),
      })),
    FailedAddCard: ({ key, message }) =>
      onBoard(model, board => ({
        model: modifyFields(
          keepCards(board, card => card.key !== key),
          { maybeAddError: () => Option.some(message) },
        ),
      })),

    ClickedMoveCard: ({ id, direction }) =>
      onBoard(model, board => startMove(board, id, direction)),
    SucceededMoveCard: () => ({ model }),
    FailedMoveCard: ({ id, fromColumn, fromIndex, message }) =>
      onBoard(model, board => {
        const maybeLocation = locate(board, id)
        const restored = Option.isNone(maybeLocation)
          ? board
          : placeCard(
              removeCardAt(board, maybeLocation.value),
              fromColumn,
              fromIndex,
              maybeLocation.value.card,
            )
        return {
          model: modifyFields(restored, {
            maybeMoveError: () => Option.some(message),
          }),
        }
      }),

    ClickedCard: ({ id }) =>
      onBoard(model, board =>
        Selection.match<BoardStep>(board.selection, {
          NothingSelected: () => selectCard(board, id),
          Selected: selected =>
            selected.cardId === id ? { model: board } : selectCard(board, id),
        }),
      ),

    UpdatedRenameDraft: ({ text }) =>
      onBoard(model, board => ({
        model: mapSelected(board, selected =>
          modifyFields(selected, { renameDraft: () => text }),
        ),
      })),
    ClickedRename: () => onBoard(model, board => startRename(board)),
    SucceededRenameCard: () => ({ model }),
    FailedRenameCard: ({ id, previousTitle, message }) =>
      onBoard(model, board => ({
        model: mapSelectedWhen(
          mapCardById(board, id, card =>
            modifyFields(card, { title: () => previousTitle }),
          ),
          id,
          selected =>
            modifyFields(selected, { maybeRenameError: () => Option.some(message) }),
        ),
      })),

    ClickedArchiveCard: () => onBoard(model, board => startArchive(board)),
    SucceededArchiveCard: () => ({ model }),
    FailedArchiveCard: ({ card, column, index, message }) =>
      onBoard(model, board => ({
        model: modifyFields(placeCard(board, column, index, card), {
          maybeArchiveError: () => Option.some(message),
        }),
      })),

    SucceededFetchChecklist: ({ cardId, items }) =>
      onBoard(model, board => {
        const keyed = items.map(
          (item: ItemData, index): ChecklistItem => ({
            key: board.nextKey + index,
            id: Option.some(item.id),
            text: item.text,
            done: item.done,
          }),
        )
        return {
          model: modifyFields(
            mapSelectedWhen(board, cardId, selected =>
              modifyFields(selected, {
                checklist: () => Checklist.Loaded({ items: keyed }),
              }),
            ),
            { nextKey: count => count + items.length },
          ),
        }
      }),
    FailedFetchChecklist: ({ cardId, message }) =>
      onBoard(model, board => ({
        model: mapSelectedWhen(board, cardId, selected =>
          modifyFields(selected, {
            checklist: () => Checklist.Failed({ message }),
          }),
        ),
      })),

    ClickedToggleItem: ({ itemId }) =>
      onBoard(model, board => startToggle(board, itemId)),
    SucceededToggleItem: () => ({ model }),
    FailedToggleItem: ({ cardId, itemId, done, message }) =>
      onBoard(model, board => {
        const delta = done ? -1 : 1
        const counted = mapCardById(board, cardId, card =>
          modifyFields(card, { done: count => Math.max(0, count + delta) }),
        )
        return {
          model: mapSelectedWhen(counted, cardId, selected =>
            modifyFields(
              mapChecklistItems(selected, items =>
                items.map(item =>
                  Option.contains(item.id, itemId)
                    ? modifyFields(item, { done: () => !done })
                    : item,
                ),
              ),
              { maybeItemError: () => Option.some(message) },
            ),
          ),
        }
      }),

    UpdatedItemDraft: ({ text }) =>
      onBoard(model, board => ({
        model: mapSelected(board, selected =>
          modifyFields(selected, { itemDraft: () => text }),
        ),
      })),
    ClickedAddItem: () => onBoard(model, board => startAddItem(board)),
    SucceededAddItem: ({ cardId, key, id }) =>
      onBoard(model, board => ({
        model: mapSelectedWhen(board, cardId, selected =>
          mapChecklistItems(selected, items =>
            items.map(item =>
              item.key === key
                ? modifyFields(item, { id: () => Option.some(id) })
                : item,
            ),
          ),
        ),
      })),
    FailedAddItem: ({ cardId, key, message }) =>
      onBoard(model, board => {
        const counted = mapCardById(board, cardId, card =>
          modifyFields(card, { total: count => Math.max(0, count - 1) }),
        )
        return {
          model: mapSelectedWhen(counted, cardId, selected =>
            modifyFields(
              mapChecklistItems(selected, items =>
                items.filter(item => item.key !== key),
              ),
              { maybeItemError: () => Option.some(message) },
            ),
          ),
        }
      }),

    SucceededFetchArchived: ({ cards }) =>
      onArchive(model, archive => ({
        model: modifyFields(archive, {
          list: () => ArchiveList.Loaded({ cards }),
        }),
      })),
    FailedFetchArchived: ({ message }) =>
      onArchive(model, archive => ({
        model: modifyFields(archive, {
          list: () => ArchiveList.Failed({ message }),
        }),
      })),
    ClickedRestoreCard: ({ id }) =>
      onArchive(model, archive =>
        ArchiveList.match<ArchiveStep>(archive.list, {
          Loading: () => ({ model: archive }),
          Failed: () => ({ model: archive }),
          Loaded: ({ cards }) => {
            const index = cards.findIndex(card => card.id === id)
            const card = cards[index]
            if (card === undefined) {
              return { model: archive }
            }
            return {
              model: modifyFields(archive, {
                list: () =>
                  ArchiveList.Loaded({
                    cards: cards.filter(candidate => candidate.id !== id),
                  }),
                maybeRestoreError: () => Option.none(),
              }),
              commands: [RestoreCard({ card, index })],
            }
          },
        }),
      ),
    SucceededRestoreCard: () => ({ model }),
    FailedRestoreCard: ({ card, index, message }) =>
      onArchive(model, archive => ({
        model: modifyFields(archive, {
          list: list =>
            ArchiveList.match<ArchiveList>(list, {
              Loading: () => list,
              Failed: () => list,
              Loaded: ({ cards }) =>
                ArchiveList.Loaded({
                  cards: [...cards.slice(0, index), card, ...cards.slice(index)],
                }),
            }),
          maybeRestoreError: () => Option.some(message),
        }),
      })),
  })
