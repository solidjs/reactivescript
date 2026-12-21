import { Option } from 'effect'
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
  cardsIn,
  insertAt,
  insertCard,
  isAwaiting,
  isFailed,
  isLoaded,
  locateCard,
  moveTargetOf,
  relocateCard,
  removeAt,
  setCards,
  setColumn,
} from './board'
import { Message } from './message'
import {
  Archive,
  ArchivedList,
  Board,
  BoardCard,
  Checklist,
  ChecklistItem,
  ColumnOrder,
  ColumnState,
  Column,
  Model,
  MoveTarget,
  Page,
  Selection,
} from './model'

export { Model } from './model'
export { Message } from './message'
export { view } from './view'

// MODEL HELPERS

type Selected = Extract<Selection, { readonly _tag: 'Selected' }>
type SavedCard = Extract<BoardCard, { readonly _tag: 'Saved' }>

const withBoard = (
  model: Model,
  board: Board,
  sequence: number = model.sequence,
): Model =>
  modifyFields(model, {
    page: () => Page.Board(board),
    sequence: () => sequence,
  })

const withArchive = (
  model: Model,
  archive: Archive,
  sequence: number = model.sequence,
): Model =>
  modifyFields(model, {
    page: () => Page.Archive(archive),
    sequence: () => sequence,
  })

const onBoard = (
  model: Model,
  change: (board: Board, model: Model) => Update.Return<Model, Message>,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Board: board => change(board, model),
    Archive: () => ({ model }),
  })

const onArchive = (
  model: Model,
  change: (archive: Archive, model: Model) => Update.Return<Model, Message>,
): Update.Return<Model, Message> =>
  Page.match<Update.Return<Model, Message>>(model.page, {
    Archive: archive => change(archive, model),
    Board: () => ({ model }),
  })

const isOnBoard = (model: Model): boolean =>
  Page.match<boolean>(model.page, {
    Board: () => true,
    Archive: () => false,
  })

const selectedOf = (board: Board): Option.Option<Selected> =>
  Selection.match<Option.Option<Selected>>(board.selection, {
    Unselected: () => Option.none(),
    Selected: selected => Option.some(selected),
  })

const updateSelection = (
  board: Board,
  change: (selected: Selected) => Selected,
): Board =>
  modifyFields(board, {
    selection: selection =>
      Selection.match<Selection>(selection, {
        Unselected: () => selection,
        Selected: selected => change(selected),
      }),
  })

const checklistLoaded = (checklist: Checklist): boolean =>
  Checklist.match<boolean>(checklist, {
    Loading: () => false,
    Failed: () => false,
    Loaded: () => true,
  })

const checklistAwaiting = (checklist: Checklist, requestId: number): boolean =>
  Checklist.match<boolean>(checklist, {
    Loading: loading => loading.requestId === requestId,
    Failed: () => false,
    Loaded: () => false,
  })

const mapChecklistItems = (
  selected: Selected,
  change: (items: ReadonlyArray<ChecklistItem>) => ReadonlyArray<ChecklistItem>,
): Selected =>
  modifyFields(selected, {
    checklist: checklist =>
      Checklist.match<Checklist>(checklist, {
        Loading: () => checklist,
        Failed: () => checklist,
        Loaded: ({ items }) => Checklist.Loaded({ items: change(items) }),
      }),
  })

const mapCards = (
  board: Board,
  change: (card: BoardCard) => BoardCard,
): Board =>
  ColumnOrder.reduce(
    (next, column) =>
      isLoaded(next.columns[column])
        ? setCards(next, column, cardsIn(next, column).map(change))
        : next,
    board,
  )

const modifyCard = (
  board: Board,
  cardId: number,
  change: (card: SavedCard) => SavedCard,
): Board =>
  mapCards(board, card =>
    BoardCard.match<BoardCard>(card, {
      Saved: saved => (saved.id === cardId ? BoardCard.Saved(change(saved)) : card),
      Adding: () => card,
    }),
  )

const isArchivedAwaiting = (list: ArchivedList, requestId: number): boolean =>
  ArchivedList.match<boolean>(list, {
    Loading: loading => loading.requestId === requestId,
    Failed: () => false,
    Loaded: () => false,
  })

// INIT

const freshBoard = (sequence: number): Board => ({
  columns: {
    todo: ColumnState.Loading({ requestId: sequence + 1 }),
    doing: ColumnState.Loading({ requestId: sequence + 2 }),
    done: ColumnState.Loading({ requestId: sequence + 3 }),
  },
  newCardTitle: '',
  addError: Option.none(),
  moveError: Option.none(),
  archiveError: Option.none(),
  selection: Selection.Unselected(),
})

const startBoard = (sequence: number): Update.Return<Model, Message> => ({
  model: { sequence: sequence + 3, page: Page.Board(freshBoard(sequence)) },
  commands: [
    FetchCards({ column: 'todo', requestId: sequence + 1 }),
    FetchCards({ column: 'doing', requestId: sequence + 2 }),
    FetchCards({ column: 'done', requestId: sequence + 3 }),
  ],
})

const startArchive = (sequence: number): Update.Return<Model, Message> => ({
  model: {
    sequence: sequence + 1,
    page: Page.Archive({
      archived: ArchivedList.Loading({ requestId: sequence + 1 }),
      restoreError: Option.none(),
    }),
  },
  commands: [FetchArchived({ requestId: sequence + 1 })],
})

export const init = (): Update.Return<Model, Message> => startBoard(0)

// UPDATE

type Located = Readonly<{ column: Column; index: number; saved: SavedCard }>

const selectedSaved = (board: Board): Option.Option<Located> =>
  Option.flatMap(selectedOf(board), selected =>
    Option.flatMap(locateCard(board, selected.cardId), ({ column, index, card }) =>
      BoardCard.match<Option.Option<Located>>(card, {
        Saved: saved => Option.some({ column, index, saved }),
        Adding: () => Option.none(),
      }),
    ),
  )

const setItemDone = (item: ChecklistItem, itemId: number, done: boolean): ChecklistItem =>
  ChecklistItem.match<ChecklistItem>(item, {
    Saved: saved =>
      saved.id === itemId ? ChecklistItem.Saved({ id: saved.id, text: saved.text, done }) : item,
    Adding: () => item,
  })

const settleItem = (item: ChecklistItem, localId: number, itemId: number): ChecklistItem =>
  ChecklistItem.match<ChecklistItem>(item, {
    Saved: () => item,
    Adding: adding =>
      adding.localId === localId
        ? ChecklistItem.Saved({ id: itemId, text: adding.text, done: false })
        : item,
  })

const withoutAddingItem = (items: ReadonlyArray<ChecklistItem>, localId: number): ReadonlyArray<ChecklistItem> =>
  items.filter(item =>
    ChecklistItem.match<boolean>(item, {
      Saved: () => true,
      Adding: adding => adding.localId !== localId,
    }),
  )

const withoutAddingCard = (cards: ReadonlyArray<BoardCard>, localId: number): ReadonlyArray<BoardCard> =>
  cards.filter(card =>
    BoardCard.match<boolean>(card, {
      Saved: () => true,
      Adding: adding => adding.localId !== localId,
    }),
  )

const settleCard = (card: BoardCard, localId: number, cardId: number): BoardCard =>
  BoardCard.match<BoardCard>(card, {
    Saved: () => card,
    Adding: adding =>
      adding.localId === localId
        ? BoardCard.Saved({ id: cardId, title: adding.title, done: 0, total: 0 })
        : card,
  })

export const update = (model: Model, message: Message): Update.Return<Model, Message> =>
  Message.match<Update.Return<Model, Message>>(message, {
    ClickedBoardTab: () => (isOnBoard(model) ? { model } : startBoard(model.sequence)),
    ClickedArchiveTab: () => (isOnBoard(model) ? startArchive(model.sequence) : { model }),

    SucceededFetchCards: ({ column, requestId, cards }) =>
      onBoard(model, (board, current) => ({
        model: isAwaiting(board.columns[column], requestId)
          ? withBoard(current, setCards(board, column, cards.map(card => BoardCard.Saved(card))))
          : current,
      })),

    FailedFetchCards: ({ column, requestId, error }) =>
      onBoard(model, (board, current) => ({
        model: isAwaiting(board.columns[column], requestId)
          ? withBoard(current, setColumn(board, column, ColumnState.Failed({ requestId, error })))
          : current,
      })),

    ClickedRetryFetchCards: ({ column }) =>
      onBoard(model, (board, current) => {
        const requestId = current.sequence + 1
        return isFailed(board.columns[column])
          ? {
              model: withBoard(
                current,
                setColumn(board, column, ColumnState.Loading({ requestId })),
                requestId,
              ),
              commands: [FetchCards({ column, requestId })],
            }
          : { model: current }
      }),

    ClickedCard: ({ cardId }) =>
      onBoard(model, (board, current) => {
        const requestId = current.sequence + 1
        return Option.match(locateCard(board, cardId), {
          onNone: () => ({ model: current }),
          onSome: () => ({
            model: withBoard(
              current,
              modifyFields(board, {
                selection: () =>
                  Selection.Selected({
                    cardId,
                    checklist: Checklist.Loading({ requestId }),
                    renameInput: '',
                    renameError: Option.none(),
                    itemInput: '',
                    itemError: Option.none(),
                  }),
              }),
              requestId,
            ),
            commands: [FetchChecklist({ cardId, requestId })],
          }),
        })
      }),

    ClickedMoveCard: ({ cardId, direction }) =>
      onBoard(model, (board, current) => {
        const cleared = modifyFields(board, { moveError: () => Option.none() })
        return Option.match(locateCard(board, cardId), {
          onNone: () => ({ model: withBoard(current, cleared) }),
          onSome: location =>
            MoveTarget.match<Update.Return<Model, Message>>(moveTargetOf(board, location, direction), {
              Hidden: () => ({ model: withBoard(current, cleared) }),
              Blocked: () => ({ model: withBoard(current, cleared) }),
              Allowed: ({ column, index }) => ({
                model: withBoard(current, relocateCard(cleared, location, { column, index })),
                commands: [
                  MoveCard({
                    cardId,
                    column,
                    index,
                    fromColumn: location.column,
                    fromIndex: location.index,
                  }),
                ],
              }),
            }),
        })
      }),

    SucceededMoveCard: () => ({ model }),

    FailedMoveCard: ({ cardId, fromColumn, fromIndex, error }) =>
      onBoard(model, (board, current) => {
        const withError = (nextBoard: Board): Board =>
          modifyFields(nextBoard, { moveError: () => Option.some(error) })
        return Option.match(locateCard(board, cardId), {
          onNone: () => ({ model: withBoard(current, withError(board)) }),
          onSome: location => ({
            model: withBoard(
              current,
              withError(relocateCard(board, location, { column: fromColumn, index: fromIndex })),
            ),
          }),
        })
      }),

    UpdatedNewCardTitle: ({ value }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(current, modifyFields(board, { newCardTitle: () => value })),
      })),

    ClickedAddCard: () =>
      onBoard(model, (board, current) => {
        const title = board.newCardTitle.trim()
        const localId = current.sequence + 1
        if (!isLoaded(board.columns.todo) || title === '') {
          return { model: current }
        }
        const added = setCards(board, 'todo', [
          ...cardsIn(board, 'todo'),
          BoardCard.Adding({ localId, title }),
        ])
        return {
          model: withBoard(
            current,
            modifyFields(added, {
              newCardTitle: () => '',
              addError: () => Option.none(),
            }),
            localId,
          ),
          commands: [AddCard({ localId, title })],
        }
      }),

    SucceededAddCard: ({ localId, cardId }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          setCards(
            board,
            'todo',
            cardsIn(board, 'todo').map(card => settleCard(card, localId, cardId)),
          ),
        ),
      })),

    FailedAddCard: ({ localId, error }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          modifyFields(
            isLoaded(board.columns.todo)
              ? setCards(board, 'todo', withoutAddingCard(cardsIn(board, 'todo'), localId))
              : board,
            { addError: () => Option.some(error) },
          ),
        ),
      })),

    UpdatedRenameInput: ({ value }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          updateSelection(board, selected => modifyFields(selected, { renameInput: () => value })),
        ),
      })),

    ClickedRenameCard: () =>
      onBoard(model, (board, current) =>
        Option.match(selectedSaved(board), {
          onNone: () => ({ model: current }),
          onSome: ({ saved }) => {
            const selected = selectedOf(board)
            const title = Option.match(selected, {
              onNone: () => '',
              onSome: ({ renameInput }) => renameInput.trim(),
            })
            if (title === '') {
              return { model: current }
            }
            const renamed = modifyCard(board, saved.id, card => modifyFields(card, { title: () => title }))
            const nextBoard = updateSelection(renamed, selectedCard =>
              modifyFields(selectedCard, { renameError: () => Option.none() }),
            )
            return {
              model: withBoard(current, nextBoard),
              commands: [RenameCard({ cardId: saved.id, title, previousTitle: saved.title })],
            }
          },
        }),
      ),

    SucceededRenameCard: () => ({ model }),

    FailedRenameCard: ({ cardId, previousTitle, error }) =>
      onBoard(model, (board, current) => {
        const reverted = modifyCard(board, cardId, card => modifyFields(card, { title: () => previousTitle }))
        return {
          model: withBoard(
            current,
            updateSelection(reverted, selected =>
              selected.cardId === cardId
                ? modifyFields(selected, { renameError: () => Option.some(error) })
                : selected,
            ),
          ),
        }
      }),

    ClickedArchiveCard: () =>
      onBoard(model, (board, current) =>
        Option.match(selectedSaved(board), {
          onNone: () => ({ model: current }),
          onSome: ({ column, index, saved }) => {
            const removed = setCards(board, column, removeAt(cardsIn(board, column), index))
            const nextBoard = modifyFields(removed, {
              selection: () => Selection.Unselected(),
              archiveError: () => Option.none(),
            })
            return {
              model: withBoard(current, nextBoard),
              commands: [
                ArchiveCard({
                  cardId: saved.id,
                  title: saved.title,
                  done: saved.done,
                  total: saved.total,
                  column,
                  index,
                }),
              ],
            }
          },
        }),
      ),

    SucceededArchiveCard: () => ({ model }),

    FailedArchiveCard: ({ cardId, title, done, total, column, index, error }) =>
      onBoard(model, (board, current) => {
        const restored = insertCard(
          board,
          { column, index },
          BoardCard.Saved({ id: cardId, title, done, total }),
        )
        return {
          model: withBoard(
            current,
            modifyFields(restored, { archiveError: () => Option.some(error) }),
          ),
        }
      }),

    SucceededFetchChecklist: ({ requestId, items }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          updateSelection(board, selected =>
            checklistAwaiting(selected.checklist, requestId)
              ? modifyFields(selected, {
                  checklist: () =>
                    Checklist.Loaded({
                      items: items.map(item => ChecklistItem.Saved(item)),
                    }),
                })
              : selected,
          ),
        ),
      })),

    FailedFetchChecklist: ({ requestId, error }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          updateSelection(board, selected =>
            checklistAwaiting(selected.checklist, requestId)
              ? modifyFields(selected, {
                  checklist: () => Checklist.Failed({ requestId, error }),
                })
              : selected,
          ),
        ),
      })),

    ClickedToggleItem: ({ itemId, done }) =>
      onBoard(model, (board, current) =>
        Option.match(selectedOf(board), {
          onNone: () => ({ model: current }),
          onSome: selected =>
            checklistLoaded(selected.checklist)
              ? {
                  model: withBoard(
                    current,
                    modifyCard(
                      updateSelection(board, selectedCard =>
                        modifyFields(
                          mapChecklistItems(selectedCard, items =>
                            items.map(item => setItemDone(item, itemId, done)),
                          ),
                          { itemError: () => Option.none() },
                        ),
                      ),
                      selected.cardId,
                      card => modifyFields(card, { done: count => count + (done ? 1 : -1) }),
                    ),
                  ),
                  commands: [ToggleItem({ cardId: selected.cardId, itemId, done })],
                }
              : { model: current },
        }),
      ),

    SucceededToggleItem: () => ({ model }),

    FailedToggleItem: ({ cardId, itemId, done, error }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          modifyCard(
            updateSelection(board, selected =>
              selected.cardId === cardId
                ? modifyFields(
                    mapChecklistItems(selected, items =>
                      items.map(item => setItemDone(item, itemId, !done)),
                    ),
                    { itemError: () => Option.some(error) },
                  )
                : selected,
            ),
            cardId,
            card => modifyFields(card, { done: count => count + (done ? -1 : 1) }),
          ),
        ),
      })),

    UpdatedItemInput: ({ value }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          updateSelection(board, selected => modifyFields(selected, { itemInput: () => value })),
        ),
      })),

    ClickedAddItem: () =>
      onBoard(model, (board, current) =>
        Option.match(selectedOf(board), {
          onNone: () => ({ model: current }),
          onSome: selected => {
            const text = selected.itemInput.trim()
            if (!checklistLoaded(selected.checklist) || text === '') {
              return { model: current }
            }
            const localId = current.sequence + 1
            const nextBoard = modifyCard(
              updateSelection(board, selectedCard =>
                modifyFields(
                  mapChecklistItems(selectedCard, items => [
                    ...items,
                    ChecklistItem.Adding({ localId, text }),
                  ]),
                  { itemInput: () => '', itemError: () => Option.none() },
                ),
              ),
              selected.cardId,
              card => modifyFields(card, { total: count => count + 1 }),
            )
            return {
              model: withBoard(current, nextBoard, localId),
              commands: [AddItem({ cardId: selected.cardId, localId, text })],
            }
          },
        }),
      ),

    SucceededAddItem: ({ cardId, localId, itemId }) =>
      onBoard(model, (board, current) => ({
        model: withBoard(
          current,
          updateSelection(board, selected =>
            selected.cardId === cardId
              ? mapChecklistItems(selected, items =>
                  items.map(item => settleItem(item, localId, itemId)),
                )
              : selected,
          ),
        ),
      })),

    FailedAddItem: ({ cardId, localId, error }) =>
      onBoard(model, (board, current) => {
        const withError = updateSelection(board, selected =>
          selected.cardId === cardId
            ? modifyFields(
                mapChecklistItems(selected, items => withoutAddingItem(items, localId)),
                { itemError: () => Option.some(error) },
              )
            : selected,
        )
        return {
          model: withBoard(
            current,
            modifyCard(withError, cardId, card => modifyFields(card, { total: count => count - 1 })),
          ),
        }
      }),

    SucceededFetchArchived: ({ requestId, cards }) =>
      onArchive(model, (archive, current) => ({
        model: withArchive(
          current,
          isArchivedAwaiting(archive.archived, requestId)
            ? modifyFields(archive, { archived: () => ArchivedList.Loaded({ cards }) })
            : archive,
        ),
      })),

    FailedFetchArchived: ({ requestId, error }) =>
      onArchive(model, (archive, current) => ({
        model: withArchive(
          current,
          isArchivedAwaiting(archive.archived, requestId)
            ? modifyFields(archive, { archived: () => ArchivedList.Failed({ requestId, error }) })
            : archive,
        ),
      })),

    ClickedRestoreCard: ({ cardId }) =>
      onArchive(model, (archive, current) =>
        ArchivedList.match<Update.Return<Model, Message>>(archive.archived, {
          Loading: () => ({ model: current }),
          Failed: () => ({ model: current }),
          Loaded: ({ cards }) => {
            const index = cards.findIndex(card => card.id === cardId)
            const row = cards[index]
            if (row === undefined) {
              return { model: current }
            }
            return {
              model: withArchive(
                current,
                modifyFields(archive, {
                  archived: () => ArchivedList.Loaded({ cards: removeAt(cards, index) }),
                  restoreError: () => Option.none(),
                }),
              ),
              commands: [RestoreCard({ cardId, title: row.title, index })],
            }
          },
        }),
      ),

    SucceededRestoreCard: () => ({ model }),

    FailedRestoreCard: ({ cardId, title, index, error }) =>
      onArchive(model, (archive, current) => {
        const restored = ArchivedList.match<ArchivedList>(archive.archived, {
          Loading: () => archive.archived,
          Failed: () => archive.archived,
          Loaded: ({ cards }) =>
            ArchivedList.Loaded({ cards: insertAt(cards, index, { id: cardId, title }) }),
        })
        return {
          model: withArchive(
            current,
            modifyFields(archive, {
              archived: () => restored,
              restoreError: () => Option.some(error),
            }),
          ),
        }
      }),
  })
