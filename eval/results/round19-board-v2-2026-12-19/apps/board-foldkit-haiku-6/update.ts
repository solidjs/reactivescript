import { Array, Option, String } from 'effect'
import { Update } from 'foldkit'
import { modifyFields } from 'foldkit/struct'

import {
  AddCard,
  AddItem,
  ArchiveCard,
  FetchArchived,
  FetchCards,
  FetchChecklist,
  MoveCard,
  RenameCard,
  RestoreCard,
  ToggleItem,
} from './command'
import {
  canMoveInto,
  cardsIn,
  destinationFor,
  findItem,
  initialBoard,
  insertCard,
  isColumnLoaded,
  isSelectedKey,
  loadBoard,
  locate,
  mapColumn,
  placeCard,
  removeCard,
  updateCard,
  withSelectedSaved,
  type Destination,
  type Direction,
  type Located,
} from './board'
import {
  ArchivedCard,
  Card,
  ChecklistItem,
  cardFromServer,
  itemFromServer,
} from './domain'
import { Message } from './message'
import {
  Archive,
  ArchiveLoad,
  Board,
  Checklist,
  Load,
  Model,
  Page,
} from './model'

type UpdateReturn = Update.Return<Model, Message>
type BoardReturn = Update.Return<Board, Message>
type ArchiveReturn = Update.Return<Archive, Message>

const initialArchive: Archive = {
  load: ArchiveLoad.Loading(),
  maybeRestoreError: Option.none(),
}

const keepBoard = (model: Model, result: BoardReturn): UpdateReturn => ({
  ...result,
  model: modifyFields(model, {
    page: () => Page.BoardPage({ board: result.model }),
  }),
})

const keepArchive = (model: Model, result: ArchiveReturn): UpdateReturn => ({
  ...result,
  model: modifyFields(model, {
    page: () => Page.ArchivePage({ archive: result.model }),
  }),
})

const onBoard = (
  model: Model,
  visit: number,
  step: (board: Board) => BoardReturn,
): UpdateReturn =>
  model.visit === visit && model.page._tag === 'BoardPage'
    ? keepBoard(model, step(model.page.board))
    : { model }

const onArchive = (
  model: Model,
  visit: number,
  step: (archive: Archive) => ArchiveReturn,
): UpdateReturn =>
  model.visit === visit && model.page._tag === 'ArchivePage'
    ? keepArchive(model, step(model.page.archive))
    : { model }

const openBoard = (model: Model): UpdateReturn => {
  const visit = model.visit + 1
  return {
    model: modifyFields(model, {
      visit: () => visit,
      page: () => Page.BoardPage({ board: initialBoard }),
    }),
    commands: loadBoard(visit),
  }
}

const openArchive = (model: Model): UpdateReturn => {
  const visit = model.visit + 1
  return {
    model: modifyFields(model, {
      visit: () => visit,
      page: () => Page.ArchivePage({ archive: initialArchive }),
    }),
    commands: [FetchArchived({ visit })],
  }
}

const mapChecklistItems = (
  checklist: Checklist,
  step: (
    items: ReadonlyArray<ChecklistItem>,
  ) => ReadonlyArray<ChecklistItem>,
): Checklist =>
  Checklist.match<Checklist>(checklist, {
    NotSelected: () => checklist,
    Loading: () => checklist,
    Failed: () => checklist,
    Loaded: ({ items }) => Checklist.Loaded({ items: step(items) }),
  })

const setItemDone = (
  items: ReadonlyArray<ChecklistItem>,
  key: number,
  done: boolean,
): ReadonlyArray<ChecklistItem> =>
  Array.map(items, item =>
    item.key === key ? modifyFields(item, { done: () => done }) : item,
  )

const selectCard = (board: Board, key: number): Board =>
  modifyFields(board, {
    maybeSelectedKey: () => Option.some(key),
    renameDraft: () => '',
    maybeRenameError: () => Option.none(),
    checklist: () => Checklist.Loading(),
    itemDraft: () => '',
    maybeItemError: () => Option.none(),
  })

const selectStep = (visit: number, board: Board, key: number): BoardReturn =>
  Option.match(locate(board, key), {
    onNone: () => ({ model: board }),
    onSome: ({ card }) =>
      Option.match(card.maybeId, {
        onNone: () => ({ model: board }),
        onSome: id => ({
          model: selectCard(board, key),
          commands: [FetchChecklist({ visit, id })],
        }),
      }),
  })

const startMove = (
  visit: number,
  board: Board,
  located: Located,
  destination: Destination,
): BoardReturn =>
  Option.match(located.card.maybeId, {
    onNone: () => ({ model: board }),
    onSome: id => ({
      model: modifyFields(
        placeCard(board, located.card.key, destination.column, destination.index),
        { maybeMoveError: () => Option.none() },
      ),
      commands: [
        MoveCard({
          visit,
          key: located.card.key,
          id,
          column: destination.column,
          index: destination.index,
          fromColumn: located.column,
          fromIndex: located.index,
        }),
      ],
    }),
  })

const moveStep = (
  visit: number,
  board: Board,
  key: number,
  direction: Direction,
): BoardReturn =>
  Option.match(locate(board, key), {
    onNone: () => ({ model: board }),
    onSome: located =>
      Option.match(destinationFor(board, located, direction), {
        onNone: () => ({ model: board }),
        onSome: destination =>
          canMoveInto(board, located.column, destination.column)
            ? startMove(visit, board, located, destination)
            : { model: board },
      }),
  })

const addCardStep = (visit: number, board: Board): BoardReturn => {
  const title = board.newCardTitle.trim()
  if (String.isEmpty(title) || !isColumnLoaded(board, 'todo')) {
    return { model: board }
  }
  const key = board.nextKey
  const card: Card = {
    key,
    maybeId: Option.none(),
    title,
    done: 0,
    total: 0,
  }
  return {
    model: modifyFields(
      insertCard(board, 'todo', cardsIn(board, 'todo').length, card),
      {
        newCardTitle: () => '',
        maybeAddError: () => Option.none(),
        nextKey: next => next - 1,
      },
    ),
    commands: [AddCard({ visit, key, title })],
  }
}

const renameStep = (visit: number, board: Board): BoardReturn => {
  const title = board.renameDraft.trim()
  return withSelectedSaved<BoardReturn>(
    board,
    ({ card }, id) => {
      if (String.isEmpty(title)) {
        return { model: board }
      }
      return {
        model: modifyFields(
          updateCard(board, card.key, next =>
            modifyFields(next, { title: () => title }),
          ),
          { maybeRenameError: () => Option.none() },
        ),
        commands: [
          RenameCard({
            visit,
            key: card.key,
            id,
            title,
            previousTitle: card.title,
          }),
        ],
      }
    },
    { model: board },
  )
}

const archiveStep = (visit: number, board: Board): BoardReturn =>
  withSelectedSaved<BoardReturn>(
    board,
    ({ column, index, card }, id) => ({
      model: modifyFields(removeCard(board, card.key), {
        maybeSelectedKey: () => Option.none(),
        maybeArchiveError: () => Option.none(),
        renameDraft: () => '',
        maybeRenameError: () => Option.none(),
        checklist: () => Checklist.NotSelected(),
        itemDraft: () => '',
        maybeItemError: () => Option.none(),
      }),
      commands: [ArchiveCard({ visit, id, card, column, index })],
    }),
    { model: board },
  )

const checklistLoadedStep = (
  board: Board,
  card: Card,
  items: ReadonlyArray<ChecklistItem>,
): BoardReturn => {
  const doneCount = Array.filter(items, item => item.done).length
  return {
    model: modifyFields(
      updateCard(board, card.key, next =>
        modifyFields(next, {
          done: () => doneCount,
          total: () => items.length,
        }),
      ),
      { checklist: () => Checklist.Loaded({ items }) },
    ),
  }
}

const addItemStep = (visit: number, board: Board): BoardReturn => {
  const text = board.itemDraft.trim()
  if (String.isEmpty(text) || board.checklist._tag !== 'Loaded') {
    return { model: board }
  }
  return withSelectedSaved<BoardReturn>(
    board,
    ({ card }, cardId) => {
      const key = board.nextKey
      const item: ChecklistItem = {
        key,
        maybeId: Option.none(),
        text,
        done: false,
      }
      const counted = updateCard(board, card.key, next =>
        modifyFields(next, { total: total => total + 1 }),
      )
      return {
        model: modifyFields(counted, {
          checklist: checklist =>
            mapChecklistItems(checklist, items => [...items, item]),
          itemDraft: () => '',
          maybeItemError: () => Option.none(),
          nextKey: next => next - 1,
        }),
        commands: [AddItem({ visit, cardKey: card.key, key, cardId, text })],
      }
    },
    { model: board },
  )
}

const toggleItemStep = (
  visit: number,
  board: Board,
  itemKey: number,
  cardKey: number,
  cardId: number,
  itemId: number,
  done: boolean,
): BoardReturn => {
  const counted = updateCard(board, cardKey, next =>
    modifyFields(next, {
      done: count => (done ? count + 1 : count - 1),
    }),
  )
  return {
    model: modifyFields(counted, {
      checklist: checklist =>
        mapChecklistItems(checklist, items => setItemDone(items, itemKey, done)),
      maybeItemError: () => Option.none(),
    }),
    commands: [
      ToggleItem({
        visit,
        cardKey,
        key: itemKey,
        cardId,
        itemId,
        done,
      }),
    ],
  }
}

const clickToggleStep = (visit: number, board: Board, key: number): BoardReturn =>
  withSelectedSaved<BoardReturn>(
    board,
    ({ card }, cardId) =>
      Option.match(findItem(board, key), {
        onNone: () => ({ model: board }),
        onSome: item =>
          Option.match(item.maybeId, {
            onNone: () => ({ model: board }),
            onSome: itemId =>
              toggleItemStep(
                visit,
                board,
                key,
                card.key,
                cardId,
                itemId,
                !item.done,
              ),
          }),
      }),
    { model: board },
  )

const archiveRows = (archive: Archive): ReadonlyArray<ArchivedCard> =>
  ArchiveLoad.match<ReadonlyArray<ArchivedCard>>(archive.load, {
    Loading: () => [],
    Failed: () => [],
    Loaded: ({ cards }) => cards,
  })

const restoreStep = (visit: number, archive: Archive, id: number): ArchiveReturn => {
  const rows = archiveRows(archive)
  return Option.match(Array.findFirstIndex(rows, row => row.id === id), {
    onNone: () => ({ model: archive }),
    onSome: index =>
      Option.match(Array.get(rows, index), {
        onNone: () => ({ model: archive }),
        onSome: card => ({
          model: modifyFields(archive, {
            load: () =>
              ArchiveLoad.Loaded({
                cards: Array.filter(rows, row => row.id !== id),
              }),
            maybeRestoreError: () => Option.none(),
          }),
          commands: [RestoreCard({ visit, card, index })],
        }),
      }),
  })
}

const insertRow = (
  load: ArchiveLoad,
  card: ArchivedCard,
  index: number,
): ArchiveLoad =>
  ArchiveLoad.match<ArchiveLoad>(load, {
    Loading: () => load,
    Failed: () => load,
    Loaded: ({ cards }) =>
      ArchiveLoad.Loaded({
        cards: [...cards.slice(0, index), card, ...cards.slice(index)],
      }),
  })

export const update = (model: Model, message: Message): UpdateReturn => {
  const onBoardNow = (step: (board: Board) => BoardReturn): UpdateReturn =>
    onBoard(model, model.visit, step)
  const onArchiveNow = (step: (archive: Archive) => ArchiveReturn): UpdateReturn =>
    onArchive(model, model.visit, step)

  return Message.match<UpdateReturn>(message, {
    ClickedBoardTab: () =>
      model.page._tag === 'BoardPage' ? { model } : openBoard(model),
    ClickedArchiveTab: () =>
      model.page._tag === 'ArchivePage' ? { model } : openArchive(model),

    SucceededFetchCards: ({ visit, column, cards }) =>
      onBoard(model, visit, board => ({
        model: mapColumn(board, column, next =>
          modifyFields(next, {
            load: () => Load.Loaded(),
            cards: () => Array.map(cards, cardFromServer),
          }),
        ),
      })),
    FailedFetchCards: ({ visit, column, error }) =>
      onBoard(model, visit, board => ({
        model: mapColumn(board, column, next =>
          modifyFields(next, { load: () => Load.Failed({ error }) }),
        ),
      })),
    ClickedRetryColumn: ({ column }) =>
      onBoardNow(board => ({
        model: mapColumn(board, column, next =>
          modifyFields(next, { load: () => Load.Loading() }),
        ),
        commands: [FetchCards({ visit: model.visit, column })],
      })),

    SelectedCard: ({ key }) => onBoardNow(board => selectStep(model.visit, board, key)),

    ClickedMoveLeft: ({ key }) =>
      onBoardNow(board => moveStep(model.visit, board, key, 'left')),
    ClickedMoveRight: ({ key }) =>
      onBoardNow(board => moveStep(model.visit, board, key, 'right')),
    ClickedMoveUp: ({ key }) =>
      onBoardNow(board => moveStep(model.visit, board, key, 'up')),
    ClickedMoveDown: ({ key }) =>
      onBoardNow(board => moveStep(model.visit, board, key, 'down')),
    SucceededMoveCard: () => ({ model }),
    FailedMoveCard: ({ visit, key, fromColumn, fromIndex, error }) =>
      onBoard(model, visit, board => ({
        model: modifyFields(placeCard(board, key, fromColumn, fromIndex), {
          maybeMoveError: () => Option.some(error),
        }),
      })),

    UpdatedNewCardTitle: ({ value }) =>
      onBoardNow(board => ({
        model: modifyFields(board, { newCardTitle: () => value }),
      })),
    ClickedAddCard: () => onBoardNow(board => addCardStep(model.visit, board)),
    SucceededAddCard: ({ visit, key, id }) =>
      onBoard(model, visit, board => ({
        model: updateCard(board, key, card =>
          modifyFields(card, { maybeId: () => Option.some(id) }),
        ),
      })),
    FailedAddCard: ({ visit, key, error }) =>
      onBoard(model, visit, board => ({
        model: modifyFields(removeCard(board, key), {
          maybeAddError: () => Option.some(error),
        }),
      })),

    UpdatedRenameDraft: ({ value }) =>
      onBoardNow(board => ({
        model: modifyFields(board, { renameDraft: () => value }),
      })),
    ClickedRename: () => onBoardNow(board => renameStep(model.visit, board)),
    SucceededRenameCard: () => ({ model }),
    FailedRenameCard: ({ visit, key, previousTitle, error }) =>
      onBoard(model, visit, board => {
        const reverted = updateCard(board, key, next =>
          modifyFields(next, { title: () => previousTitle }),
        )
        return {
          model: isSelectedKey(reverted, key)
            ? modifyFields(reverted, {
                maybeRenameError: () => Option.some(error),
              })
            : reverted,
        }
      }),

    ClickedArchive: () => onBoardNow(board => archiveStep(model.visit, board)),
    SucceededArchiveCard: () => ({ model }),
    FailedArchiveCard: ({ visit, card, column, index, error }) =>
      onBoard(model, visit, board => ({
        model: modifyFields(insertCard(board, column, index, card), {
          maybeArchiveError: () => Option.some(error),
        }),
      })),

    SucceededFetchChecklist: ({ visit, id, items }) =>
      onBoard(model, visit, board =>
        withSelectedSaved<BoardReturn>(
          board,
          ({ card }, selectedId) =>
            selectedId === id
              ? checklistLoadedStep(board, card, Array.map(items, itemFromServer))
              : { model: board },
          { model: board },
        ),
      ),
    FailedFetchChecklist: ({ visit, id, error }) =>
      onBoard(model, visit, board =>
        withSelectedSaved<BoardReturn>(
          board,
          (_located, selectedId) =>
            selectedId === id
              ? {
                  model: modifyFields(board, {
                    checklist: () => Checklist.Failed({ error }),
                  }),
                }
              : { model: board },
          { model: board },
        ),
      ),

    UpdatedItemDraft: ({ value }) =>
      onBoardNow(board => ({
        model: modifyFields(board, { itemDraft: () => value }),
      })),
    ClickedAddItem: () => onBoardNow(board => addItemStep(model.visit, board)),
    SucceededAddItem: ({ visit, key, id }) =>
      onBoard(model, visit, board => ({
        model: modifyFields(board, {
          checklist: checklist =>
            mapChecklistItems(checklist, items =>
              Array.map(items, item =>
                item.key === key
                  ? modifyFields(item, { maybeId: () => Option.some(id) })
                  : item,
              ),
            ),
        }),
      })),
    FailedAddItem: ({ visit, cardKey, key, error }) =>
      onBoard(model, visit, board => {
        const withoutItem = modifyFields(board, {
          checklist: checklist =>
            mapChecklistItems(checklist, items =>
              Array.filter(items, item => item.key !== key),
            ),
        })
        const counted = updateCard(withoutItem, cardKey, next =>
          modifyFields(next, { total: total => total - 1 }),
        )
        return {
          model: isSelectedKey(counted, cardKey)
            ? modifyFields(counted, {
                maybeItemError: () => Option.some(error),
              })
            : counted,
        }
      }),
    ClickedToggleItem: ({ key }) =>
      onBoardNow(board => clickToggleStep(model.visit, board, key)),
    SucceededToggleItem: () => ({ model }),
    FailedToggleItem: ({ visit, cardKey, key, done, error }) =>
      onBoard(model, visit, board => {
        const reverted = modifyFields(board, {
          checklist: checklist =>
            mapChecklistItems(checklist, items =>
              setItemDone(items, key, !done),
            ),
        })
        const counted = updateCard(reverted, cardKey, next =>
          modifyFields(next, {
            done: count => (done ? count - 1 : count + 1),
          }),
        )
        return {
          model: isSelectedKey(counted, cardKey)
            ? modifyFields(counted, {
                maybeItemError: () => Option.some(error),
              })
            : counted,
        }
      }),

    SucceededFetchArchived: ({ visit, cards }) =>
      onArchive(model, visit, archive => ({
        model: modifyFields(archive, {
          load: () => ArchiveLoad.Loaded({ cards }),
        }),
      })),
    FailedFetchArchived: ({ visit, error }) =>
      onArchive(model, visit, archive => ({
        model: modifyFields(archive, {
          load: () => ArchiveLoad.Failed({ error }),
        }),
      })),
    ClickedRestore: ({ id }) =>
      onArchiveNow(archive => restoreStep(model.visit, archive, id)),
    SucceededRestoreCard: () => ({ model }),
    FailedRestoreCard: ({ visit, card, index, error }) =>
      onArchive(model, visit, archive => ({
        model: modifyFields(archive, {
          load: load => insertRow(load, card, index),
          maybeRestoreError: () => Option.some(error),
        }),
      })),
  })
}
