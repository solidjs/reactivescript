import { Array, Option } from 'effect'
import { type Update } from 'foldkit'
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
  cardsCount,
  changeCardDone,
  changeCardTotal,
  currentSelection,
  geometricTarget,
  hasId,
  initialBoard,
  insertAt,
  insertCard,
  isLoaded,
  isMoveAllowed,
  loadedItems,
  locateId,
  locateKey,
  mapCards,
  newSelection,
  removeCardKey,
  setColumn,
  updateSelection,
  updateSelectionFor,
  withItems,
} from './board'
import { Message } from './message'
import {
  ArchiveLoad,
  ArchiveState,
  BoardState,
  COLUMNS,
  Card,
  ChecklistItem,
  ChecklistLoad,
  ColumnLoad,
  Model,
  type MoveDirection,
  Page,
  Selection,
} from './model'

// UPDATE

type Step = Update.Return<Model, Message>

export const boardCommands = (generation: number) =>
  COLUMNS.map(column => FetchCards({ generation, column }))

const withBoard = (model: Model, board: BoardState): Model =>
  modifyFields(model, { page: () => Page.Board(board) })

const withArchive = (model: Model, archive: ArchiveState): Model =>
  modifyFields(model, { page: () => Page.Archive(archive) })

const onBoard = (
  model: Model,
  generation: number,
  step: (board: BoardState) => Step,
): Step =>
  model.generation === generation && model.page._tag === 'Board'
    ? step(model.page)
    : { model }

const onArchive = (
  model: Model,
  generation: number,
  step: (archive: ArchiveState) => Step,
): Step =>
  model.generation === generation && model.page._tag === 'Archive'
    ? step(model.page)
    : { model }

const openBoard = (model: Model): Step => {
  const generation = model.generation + 1
  return {
    model: modifyFields(model, {
      generation: () => generation,
      page: () => Page.Board(initialBoard),
    }),
    commands: boardCommands(generation),
  }
}

const openArchive = (model: Model): Step => {
  const generation = model.generation + 1
  return {
    model: modifyFields(model, {
      generation: () => generation,
      page: () =>
        Page.Archive({
          archived: ArchiveLoad.Loading(),
          maybeRestoreError: Option.none(),
        }),
    }),
    commands: [FetchArchived({ generation })],
  }
}

const changeItems = (
  selection: Selection,
  change: (items: ReadonlyArray<ChecklistItem>) => ReadonlyArray<ChecklistItem>,
): Selection =>
  Option.match(loadedItems(selection), {
    onNone: () => selection,
    onSome: items => withItems(selection, change(items)),
  })

const mapItem = (
  items: ReadonlyArray<ChecklistItem>,
  key: string,
  change: (item: ChecklistItem) => ChecklistItem,
): ReadonlyArray<ChecklistItem> =>
  items.map(item => (item.key === key ? change(item) : item))

const isSelected = (board: BoardState, cardId: number): boolean =>
  Option.match(currentSelection(board), {
    onNone: () => false,
    onSome: selection => selection.cardId === cardId,
  })

const clearRenameError = (selection: Selection): Selection =>
  modifyFields(selection, { maybeRenameError: () => Option.none() })

const clearItemError = (selection: Selection): Selection =>
  modifyFields(selection, { maybeItemError: () => Option.none() })

const moveStep = (
  model: Model,
  board: BoardState,
  key: string,
  direction: MoveDirection,
): Step =>
  Option.match(locateKey(board, key), {
    onNone: () => ({ model }),
    onSome: location =>
      Option.match(geometricTarget(board, location, direction), {
        onNone: () => ({ model }),
        onSome: target =>
          !isMoveAllowed(board, location, target)
            ? { model }
            : Option.match(location.card.maybeId, {
                onNone: () => ({ model }),
                onSome: id => {
                  const next = modifyFields(
                    insertCard(
                      removeCardKey(board, key),
                      target.column,
                      target.index,
                      location.card,
                    ),
                    { maybeMoveError: () => Option.none() },
                  )
                  return {
                    model: withBoard(model, next),
                    commands: [
                      MoveCard({
                        generation: model.generation,
                        key,
                        id,
                        column: target.column,
                        index: target.index,
                        fromColumn: location.column,
                        fromIndex: location.index,
                      }),
                    ],
                  }
                },
              }),
      }),
  })

const addCardStep = (model: Model, board: BoardState): Step => {
  const title = board.newCardTitle.trim()
  if (title === '' || !isLoaded(board, 'todo')) {
    return { model }
  }
  const key = `new-${board.nextKey}`
  const card: Card = {
    key,
    maybeId: Option.none(),
    title,
    done: 0,
    total: 0,
  }
  const next = modifyFields(
    insertCard(board, 'todo', cardsCount(board, 'todo'), card),
    {
      newCardTitle: () => '',
      maybeAddError: () => Option.none(),
      nextKey: nextKey => nextKey + 1,
    },
  )
  return {
    model: withBoard(model, next),
    commands: [AddCard({ generation: model.generation, key, title })],
  }
}

const selectStep = (model: Model, board: BoardState, key: string): Step =>
  Option.match(locateKey(board, key), {
    onNone: () => ({ model }),
    onSome: ({ card }) =>
      Option.match(card.maybeId, {
        onNone: () => ({ model }),
        onSome: cardId =>
          isSelected(board, cardId)
            ? { model }
            : {
                model: withBoard(
                  model,
                  modifyFields(board, {
                    maybeSelection: () => Option.some(newSelection(cardId)),
                  }),
                ),
                commands: [
                  FetchChecklist({ generation: model.generation, cardId }),
                ],
              },
      }),
  })

const renameStep = (model: Model, board: BoardState): Step =>
  Option.match(currentSelection(board), {
    onNone: () => ({ model }),
    onSome: selection => {
      const title = selection.renameInput.trim()
      return Option.match(locateId(board, selection.cardId), {
        onNone: () => ({ model }),
        onSome: ({ card }) =>
          title === ''
            ? { model }
            : {
                model: withBoard(
                  model,
                  updateSelectionFor(
                    mapCards(
                      board,
                      candidate => hasId(candidate, selection.cardId),
                      candidate => modifyFields(candidate, { title: () => title }),
                    ),
                    selection.cardId,
                    clearRenameError,
                  ),
                ),
                commands: [
                  RenameCard({
                    generation: model.generation,
                    cardId: selection.cardId,
                    title,
                    previousTitle: card.title,
                  }),
                ],
              },
      })
    },
  })

const archiveStep = (model: Model, board: BoardState): Step =>
  Option.match(currentSelection(board), {
    onNone: () => ({ model }),
    onSome: ({ cardId }) =>
      Option.match(locateId(board, cardId), {
        onNone: () => ({ model }),
        onSome: location => ({
          model: withBoard(
            model,
            modifyFields(removeCardKey(board, location.card.key), {
              maybeSelection: () => Option.none(),
              maybeArchiveError: () => Option.none(),
            }),
          ),
          commands: [
            ArchiveCard({
              generation: model.generation,
              cardId,
              card: location.card,
              column: location.column,
              index: location.index,
            }),
          ],
        }),
      }),
  })

const toggleItemStep = (model: Model, board: BoardState, key: string): Step =>
  Option.match(currentSelection(board), {
    onNone: () => ({ model }),
    onSome: selection =>
      Option.match(loadedItems(selection), {
        onNone: () => ({ model }),
        onSome: items =>
          Option.match(Array.findFirst(items, item => item.key === key), {
            onNone: () => ({ model }),
            onSome: item =>
              Option.match(item.maybeId, {
                onNone: () => ({ model }),
                onSome: itemId => {
                  const done = !item.done
                  const nextSelection = clearItemError(
                    changeItems(selection, current =>
                      mapItem(current, key, found =>
                        modifyFields(found, { done: () => done }),
                      ),
                    ),
                  )
                  return {
                    model: withBoard(
                      model,
                      modifyFields(
                        changeCardDone(board, selection.cardId, done ? 1 : -1),
                        {
                          maybeSelection: () => Option.some(nextSelection),
                        },
                      ),
                    ),
                    commands: [
                      ToggleItem({
                        generation: model.generation,
                        cardId: selection.cardId,
                        key,
                        itemId,
                        done,
                      }),
                    ],
                  }
                },
              }),
          }),
      }),
  })

const addItemStep = (model: Model, board: BoardState): Step =>
  Option.match(currentSelection(board), {
    onNone: () => ({ model }),
    onSome: selection => {
      const text = selection.itemInput.trim()
      return Option.match(loadedItems(selection), {
        onNone: () => ({ model }),
        onSome: () => {
          if (text === '') {
            return { model }
          }
          const key = `new-${board.nextKey}`
          const item: ChecklistItem = {
            key,
            maybeId: Option.none(),
            text,
            done: false,
          }
          const nextSelection = changeItems(
            modifyFields(selection, {
              itemInput: () => '',
              maybeItemError: () => Option.none(),
            }),
            current => [...current, item],
          )
          return {
            model: withBoard(
              model,
              modifyFields(changeCardTotal(board, selection.cardId, 1), {
                nextKey: nextKey => nextKey + 1,
                maybeSelection: () => Option.some(nextSelection),
              }),
            ),
            commands: [
              AddItem({
                generation: model.generation,
                cardId: selection.cardId,
                key,
                text,
              }),
            ],
          }
        },
      })
    },
  })

const restoreStep = (model: Model, archive: ArchiveState, id: number): Step => {
  if (archive.archived._tag !== 'Loaded') {
    return { model }
  }
  const rows = archive.archived.rows
  return Option.match(
    Array.findFirst(
      rows.map((row, index) => ({ row, index })),
      ({ row }) => row.id === id,
    ),
    {
      onNone: () => ({ model }),
      onSome: ({ row, index }) => ({
        model: withArchive(
          model,
          modifyFields(archive, {
            archived: () =>
              ArchiveLoad.Loaded({ rows: rows.filter(candidate => candidate.id !== id) }),
            maybeRestoreError: () => Option.none(),
          }),
        ),
        commands: [RestoreCard({ generation: model.generation, row, index })],
      }),
    },
  )
}

export const update = (model: Model, message: Message) =>
  Message.match<Step>(message, {
    ClickedBoardTab: () =>
      model.page._tag === 'Board' ? { model } : openBoard(model),
    ClickedArchiveTab: () =>
      model.page._tag === 'Archive' ? { model } : openArchive(model),

    ClickedRetryFetchCards: ({ column }) =>
      onBoard(model, model.generation, board => {
        const load = board[column]
        return load._tag === 'Failed'
          ? {
              model: withBoard(model, setColumn(board, column, ColumnLoad.Loading())),
              commands: [FetchCards({ generation: model.generation, column })],
            }
          : { model }
      }),
    SucceededFetchCards: ({ generation, column, cards }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          setColumn(board, column, ColumnLoad.Loaded({ cards })),
        ),
      })),
    FailedFetchCards: ({ generation, column, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          setColumn(board, column, ColumnLoad.Failed({ error })),
        ),
      })),

    ClickedMoveCard: ({ key, direction }) =>
      onBoard(model, model.generation, board =>
        moveStep(model, board, key, direction),
      ),
    SucceededMoveCard: ({ generation }) =>
      onBoard(model, generation, () => ({ model })),
    FailedMoveCard: ({ generation, key, fromColumn, fromIndex, error }) =>
      onBoard(model, generation, board =>
        Option.match(locateKey(board, key), {
          onNone: () => ({
            model: withBoard(
              model,
              modifyFields(board, { maybeMoveError: () => Option.some(error) }),
            ),
          }),
          onSome: location => ({
            model: withBoard(
              model,
              modifyFields(
                insertCard(
                  removeCardKey(board, key),
                  fromColumn,
                  fromIndex,
                  location.card,
                ),
                { maybeMoveError: () => Option.some(error) },
              ),
            ),
          }),
        }),
      ),

    UpdatedNewCardTitle: ({ value }) =>
      onBoard(model, model.generation, board => ({
        model: withBoard(model, modifyFields(board, { newCardTitle: () => value })),
      })),
    ClickedAddCard: () =>
      onBoard(model, model.generation, board => addCardStep(model, board)),
    SucceededAddCard: ({ generation, key, id }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          mapCards(
            board,
            card => card.key === key,
            card => modifyFields(card, { maybeId: () => Option.some(id) }),
          ),
        ),
      })),
    FailedAddCard: ({ generation, key, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          modifyFields(removeCardKey(board, key), {
            maybeAddError: () => Option.some(error),
          }),
        ),
      })),

    ClickedCard: ({ key }) =>
      onBoard(model, model.generation, board => selectStep(model, board, key)),
    SucceededFetchChecklist: ({ generation, cardId, items }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          updateSelectionFor(board, cardId, selection =>
            modifyFields(selection, {
              checklist: () => ChecklistLoad.Loaded({ items }),
            }),
          ),
        ),
      })),
    FailedFetchChecklist: ({ generation, cardId, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          updateSelectionFor(board, cardId, selection =>
            modifyFields(selection, {
              checklist: () => ChecklistLoad.Failed({ error }),
            }),
          ),
        ),
      })),

    UpdatedTitleInput: ({ value }) =>
      onBoard(model, model.generation, board => ({
        model: withBoard(
          model,
          updateSelection(board, selection =>
            modifyFields(selection, { renameInput: () => value }),
          ),
        ),
      })),
    ClickedRename: () =>
      onBoard(model, model.generation, board => renameStep(model, board)),
    SucceededRenameCard: ({ generation }) =>
      onBoard(model, generation, () => ({ model })),
    FailedRenameCard: ({ generation, cardId, previousTitle, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          updateSelectionFor(
            mapCards(
              board,
              card => hasId(card, cardId),
              card => modifyFields(card, { title: () => previousTitle }),
            ),
            cardId,
            selection =>
              modifyFields(selection, {
                maybeRenameError: () => Option.some(error),
              }),
          ),
        ),
      })),

    ClickedArchive: () =>
      onBoard(model, model.generation, board => archiveStep(model, board)),
    SucceededArchiveCard: ({ generation }) =>
      onBoard(model, generation, () => ({ model })),
    FailedArchiveCard: ({ generation, card, column, index, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          modifyFields(insertCard(board, column, index, card), {
            maybeArchiveError: () => Option.some(error),
          }),
        ),
      })),

    ClickedToggleItem: ({ key }) =>
      onBoard(model, model.generation, board => toggleItemStep(model, board, key)),
    SucceededToggleItem: ({ generation }) =>
      onBoard(model, generation, () => ({ model })),
    FailedToggleItem: ({ generation, cardId, key, done, error }) =>
      onBoard(model, generation, board => {
        const reverted = changeCardDone(board, cardId, done ? -1 : 1)
        return {
          model: withBoard(
            model,
            updateSelectionFor(reverted, cardId, selection =>
              changeItems(
                modifyFields(selection, {
                  maybeItemError: () => Option.some(error),
                }),
                current =>
                  mapItem(current, key, found =>
                    modifyFields(found, { done: () => !done }),
                  ),
              ),
            ),
          ),
        }
      }),

    UpdatedItemInput: ({ value }) =>
      onBoard(model, model.generation, board => ({
        model: withBoard(
          model,
          updateSelection(board, selection =>
            modifyFields(selection, { itemInput: () => value }),
          ),
        ),
      })),
    ClickedAddItem: () =>
      onBoard(model, model.generation, board => addItemStep(model, board)),
    SucceededAddItem: ({ generation, cardId, key, itemId }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          updateSelectionFor(board, cardId, selection =>
            changeItems(selection, current =>
              mapItem(current, key, found =>
                modifyFields(found, { maybeId: () => Option.some(itemId) }),
              ),
            ),
          ),
        ),
      })),
    FailedAddItem: ({ generation, cardId, key, error }) =>
      onBoard(model, generation, board => ({
        model: withBoard(
          model,
          updateSelectionFor(
            changeCardTotal(board, cardId, -1),
            cardId,
            selection =>
              modifyFields(
                changeItems(selection, current =>
                  current.filter(item => item.key !== key),
                ),
                { maybeItemError: () => Option.some(error) },
              ),
          ),
        ),
      })),

    SucceededFetchArchived: ({ generation, rows }) =>
      onArchive(model, generation, archive => ({
        model: withArchive(
          model,
          modifyFields(archive, {
            archived: () => ArchiveLoad.Loaded({ rows }),
          }),
        ),
      })),
    FailedFetchArchived: ({ generation, error }) =>
      onArchive(model, generation, archive => ({
        model: withArchive(
          model,
          modifyFields(archive, {
            archived: () => ArchiveLoad.Failed({ error }),
          }),
        ),
      })),
    ClickedRestoreCard: ({ id }) =>
      onArchive(model, model.generation, archive =>
        restoreStep(model, archive, id),
      ),
    SucceededRestoreCard: ({ generation }) =>
      onArchive(model, generation, () => ({ model })),
    FailedRestoreCard: ({ generation, row, index, error }) =>
      onArchive(model, generation, archive => {
        if (archive.archived._tag !== 'Loaded') {
          return { model }
        }
        const rows = archive.archived.rows
        return {
          model: withArchive(
            model,
            modifyFields(archive, {
              archived: () =>
                ArchiveLoad.Loaded({ rows: insertAt(rows, index, row) }),
              maybeRestoreError: () => Option.some(error),
            }),
          ),
        }
      }),
  })
