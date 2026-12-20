import { Array, Match, Option, String } from 'effect'
import { Runtime, type Update } from 'foldkit'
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
  BoardOp,
  COLUMN_IDS,
  type ColumnId,
  ColumnState,
  type Columns,
  WIP_LIMIT,
  appendCard,
  findCard,
  isLoaded,
  moveCard,
  neighbourColumn,
  parseColumnId,
  removeCard,
  shownBoard,
  shownCards,
  shownChecklist,
  updateCard,
} from './domain'
import { type Direction, Message } from './message'
import {
  type Archive,
  ArchiveList,
  type Board,
  Checklist,
  Model,
  Page,
  Selection,
} from './model'

export { Message } from './message'
export { Model } from './model'
export { view } from './view'

type Commands = Update.Commands<Message>
type BoardStep = Readonly<{ board: Board; commands: Commands }>
type ArchiveStep = Readonly<{ archive: Archive; commands: Commands }>

const NO_COMMANDS: Commands = Array.empty()

const boardOnly = (board: Board): BoardStep => ({
  board,
  commands: NO_COMMANDS,
})

const archiveOnly = (archive: Archive): ArchiveStep => ({
  archive,
  commands: NO_COMMANDS,
})

// INIT

const openBoard = (pageId: number): BoardStep => ({
  board: {
    pageId,
    columns: {
      todo: ColumnState.ColumnLoading({ requestId: pageId }),
      doing: ColumnState.ColumnLoading({ requestId: pageId }),
      done: ColumnState.ColumnLoading({ requestId: pageId }),
    },
    ops: [],
    newCardInput: '',
    maybeMoveError: Option.none(),
    maybeAddError: Option.none(),
    maybeArchiveError: Option.none(),
    selection: Selection.NothingSelected(),
  },
  commands: Array.map(COLUMN_IDS, column =>
    FetchCards({ pageId, column, requestId: pageId }),
  ),
})

const openArchive = (pageId: number): ArchiveStep => ({
  archive: {
    pageId,
    list: ArchiveList.ArchiveLoading(),
    restoring: [],
    maybeRestoreError: Option.none(),
  },
  commands: [FetchArchived({ pageId })],
})

const boardModel = (step: BoardStep, nextId: number) => ({
  model: { page: Page.BoardPage({ board: step.board }), nextId },
  commands: step.commands,
})

const archiveModel = (step: ArchiveStep, nextId: number) => ({
  model: { page: Page.ArchivePage({ archive: step.archive }), nextId },
  commands: step.commands,
})

export const init: Runtime.ApplicationInit<Model, Message> = () =>
  boardModel(openBoard(0), 1)

// PAGE ROUTING

const onBoard = (
  model: Model,
  maybePageId: Option.Option<number>,
  step: (board: Board, freshId: number) => BoardStep,
): Update.Return<Model, Message> =>
  Page.match(model.page, {
    BoardPage: ({ board }) =>
      Option.match(maybePageId, {
        onNone: () => true,
        onSome: pageId => pageId === board.pageId,
      })
        ? boardModel(step(board, model.nextId), model.nextId + 1)
        : { model },
    ArchivePage: () => ({ model }),
  })

const onArchive = (
  model: Model,
  maybePageId: Option.Option<number>,
  step: (archive: Archive, freshId: number) => ArchiveStep,
): Update.Return<Model, Message> =>
  Page.match(model.page, {
    BoardPage: () => ({ model }),
    ArchivePage: ({ archive }) =>
      Option.match(maybePageId, {
        onNone: () => true,
        onSome: pageId => pageId === archive.pageId,
      })
        ? archiveModel(step(archive, model.nextId), model.nextId + 1)
        : { model },
  })

// BOARD HELPERS

const withColumns = (board: Board, columns: Columns): Board =>
  modifyFields(board, { columns: () => columns })

const findOp = (board: Board, opId: number): Option.Option<BoardOp> =>
  Array.findFirst(board.ops, op => op.opId === opId)

const withoutOp = (board: Board, opId: number): Board =>
  modifyFields(board, {
    ops: ops => Array.filter(ops, op => op.opId !== opId),
  })

const addOp = (board: Board, op: BoardOp): Board =>
  modifyFields(board, { ops: ops => [...ops, op] })

const settleOp = (
  board: Board,
  opId: number,
  settle: (op: BoardOp, board: Board) => Board,
): BoardStep =>
  Option.match(findOp(board, opId), {
    onNone: () => boardOnly(board),
    onSome: op => boardOnly(settle(op, withoutOp(board, opId))),
  })

const selectedCardId = (board: Board): Option.Option<number> =>
  Selection.match(board.selection, {
    NothingSelected: () => Option.none(),
    CardSelected: ({ cardId }) => Option.some(cardId),
  })

const modifySelected = (
  board: Board,
  f: (
    selected: Extract<Selection, { _tag: 'CardSelected' }>,
  ) => Extract<Selection, { _tag: 'CardSelected' }>,
): Board =>
  Selection.match(board.selection, {
    NothingSelected: () => board,
    CardSelected: selected =>
      modifyFields(board, { selection: () => f(selected) }),
  })

const setErrorForCard = (
  board: Board,
  cardId: number,
  error: string,
  field: 'maybeRenameError' | 'maybeItemError',
): Board =>
  modifySelected(board, selected =>
    selected.cardId === cardId
      ? { ...selected, [field]: Option.some(error) }
      : selected,
  )

const opCardId = (op: BoardOp): Option.Option<number> =>
  BoardOp.match(op, {
    MoveOp: ({ cardId }) => Option.some(cardId),
    RenameOp: ({ cardId }) => Option.some(cardId),
    ArchiveOp: ({ cardId }) => Option.some(cardId),
    AddCardOp: () => Option.none(),
    ToggleOp: ({ cardId }) => Option.some(cardId),
    AddItemOp: ({ cardId }) => Option.some(cardId),
  })

const asCount = (done: boolean): number => (done ? 1 : 0)

// MOVING

const moveTarget = (
  board: Board,
  cardId: number,
  direction: Direction,
): Option.Option<{ column: ColumnId; index: number }> => {
  const shown = shownBoard(board.columns, board.ops)
  return Option.flatMap(findCard(shown.columns, cardId), found => {
    const count = shownCards(shown, found.column).length
    const across = (step: -1 | 1) =>
      Option.flatMap(neighbourColumn(found.column, step), column => {
        const target = shownCards(shown, column)
        const overLimit = column === 'doing' && target.length >= WIP_LIMIT
        return isLoaded(shown, column) && !overLimit
          ? Option.some({ column, index: target.length })
          : Option.none()
      })
    const within = (index: number) =>
      index >= 0 && index < count
        ? Option.some({ column: found.column, index })
        : Option.none()
    return Match.value(direction).pipe(
      Match.when('left', () => across(-1)),
      Match.when('right', () => across(1)),
      Match.when('up', () => within(found.index - 1)),
      Match.when('down', () => within(found.index + 1)),
      Match.exhaustive,
    )
  })
}

const clickedMoveCard = (
  board: Board,
  opId: number,
  cardId: number,
  direction: Direction,
): BoardStep =>
  Option.match(moveTarget(board, cardId, direction), {
    onNone: () => boardOnly(board),
    onSome: ({ column, index }) => ({
      board: modifyFields(addOp(board, BoardOp.MoveOp({ opId, cardId, column, index })), {
        maybeMoveError: () => Option.none(),
      }),
      commands: [
        MoveCard({ pageId: board.pageId, opId, cardId, column, index }),
      ],
    }),
  })

// CHECKLIST

const checklistItems = (board: Board, cardId: number) =>
  Selection.match(board.selection, {
    NothingSelected: () => Option.none(),
    CardSelected: selected =>
      selected.cardId === cardId && selected.checklist._tag === 'ChecklistLoaded'
        ? Option.some(selected.checklist.items)
        : Option.none(),
  })

const modifyChecklistItems = (
  board: Board,
  cardId: number,
  f: (
    items: Extract<Checklist, { _tag: 'ChecklistLoaded' }>['items'],
  ) => Extract<Checklist, { _tag: 'ChecklistLoaded' }>['items'],
): Board =>
  modifySelected(board, selected =>
    selected.cardId === cardId && selected.checklist._tag === 'ChecklistLoaded'
      ? {
          ...selected,
          checklist: Checklist.ChecklistLoaded({
            items: f(selected.checklist.items),
          }),
        }
      : selected,
  )

const clickedToggleItem = (
  board: Board,
  opId: number,
  itemId: number,
): BoardStep =>
  Option.match(selectedCardId(board), {
    onNone: () => boardOnly(board),
    onSome: cardId =>
      Option.match(checklistItems(board, cardId), {
        onNone: () => boardOnly(board),
        onSome: items => {
          const maybeBase = Array.findFirst(items, item => item.id === itemId)
          const maybeShown = Array.findFirst(
            shownChecklist(items, cardId, board.ops),
            row => row._tag === 'SavedItem' && row.item.id === itemId,
          )
          return Option.match(Option.all([maybeBase, maybeShown]), {
            onNone: () => boardOnly(board),
            onSome: ([base, shown]) => {
              const done = shown._tag === 'SavedItem' ? !shown.item.done : true
              return {
                board: modifySelected(
                  addOp(
                    board,
                    BoardOp.ToggleOp({
                      opId,
                      cardId,
                      itemId,
                      done,
                      priorDone: base.done,
                    }),
                  ),
                  selected => ({
                    ...selected,
                    maybeItemError: Option.none(),
                  }),
                ),
                commands: [
                  ToggleItem({
                    pageId: board.pageId,
                    opId,
                    cardId,
                    itemId,
                    done,
                  }),
                ],
              }
            },
          })
        },
      }),
  })

const succeededToggleItem = (
  board: Board,
  op: BoardOp,
  done: boolean,
): Board => {
  if (op._tag !== 'ToggleOp') {
    return board
  }
  const delta = asCount(done) - asCount(op.priorDone)
  const withCard = withColumns(
    board,
    updateCard(board.columns, op.cardId, card => ({
      ...card,
      done: card.done + delta,
    })),
  )
  const withPriors = modifyFields(withCard, {
    ops: ops =>
      Array.map(ops, other =>
        other._tag === 'ToggleOp' &&
        other.cardId === op.cardId &&
        other.itemId === op.itemId
          ? BoardOp.ToggleOp({ ...other, priorDone: done })
          : other,
      ),
  })
  return modifyChecklistItems(withPriors, op.cardId, items =>
    Array.map(items, item =>
      item.id === op.itemId ? { ...item, done } : item,
    ),
  )
}

// UPDATE

export const update = (model: Model, message: Message) =>
  Message.match<Update.Return<Model, Message>>(message, {
    ClickedBoardTab: () =>
      Page.match(model.page, {
        BoardPage: () => ({ model }),
        ArchivePage: () =>
          boardModel(openBoard(model.nextId), model.nextId + 1),
      }),

    ClickedArchiveTab: () =>
      Page.match(model.page, {
        BoardPage: () =>
          archiveModel(openArchive(model.nextId), model.nextId + 1),
        ArchivePage: () => ({ model }),
      }),

    SucceededFetchCards: ({ pageId, column, requestId, cards }) =>
      onBoard(model, Option.some(pageId), board => {
        const state = board.columns[column]
        return boardOnly(
          state._tag === 'ColumnLoading' && state.requestId === requestId
            ? withColumns(board, {
                ...board.columns,
                [column]: ColumnState.ColumnLoaded({ cards }),
              })
            : board,
        )
      }),

    FailedFetchCards: ({ pageId, column, requestId, error }) =>
      onBoard(model, Option.some(pageId), board => {
        const state = board.columns[column]
        return boardOnly(
          state._tag === 'ColumnLoading' && state.requestId === requestId
            ? withColumns(board, {
                ...board.columns,
                [column]: ColumnState.ColumnFailed({ error }),
              })
            : board,
        )
      }),

    ClickedRetryColumn: ({ column }) =>
      onBoard(model, Option.none(), (board, requestId) =>
        board.columns[column]._tag === 'ColumnFailed'
          ? {
              board: withColumns(board, {
                ...board.columns,
                [column]: ColumnState.ColumnLoading({ requestId }),
              }),
              commands: [
                FetchCards({ pageId: board.pageId, column, requestId }),
              ],
            }
          : boardOnly(board),
      ),

    ClickedMoveCard: ({ cardId, direction }) =>
      onBoard(model, Option.none(), (board, opId) =>
        clickedMoveCard(board, opId, cardId, direction),
      ),

    SucceededMoveCard: ({ pageId, opId, column, index }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          op._tag === 'MoveOp'
            ? withColumns(
                settled,
                moveCard(
                  settled.columns,
                  op.cardId,
                  Option.getOrElse(parseColumnId(column), () => op.column),
                  index,
                ),
              )
            : settled,
        ),
      ),

    FailedMoveCard: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (_op, settled) =>
          modifyFields(settled, { maybeMoveError: () => Option.some(error) }),
        ),
      ),

    UpdatedNewCardInput: ({ value }) =>
      onBoard(model, Option.none(), board =>
        boardOnly(modifyFields(board, { newCardInput: () => value })),
      ),

    ClickedAddCard: () =>
      onBoard(model, Option.none(), (board, opId) => {
        const title = String.trim(board.newCardInput)
        if (String.isEmpty(title)) {
          return boardOnly(board)
        }
        return {
          board: modifyFields(addOp(board, BoardOp.AddCardOp({ opId, title })), {
            newCardInput: () => '',
            maybeAddError: () => Option.none(),
          }),
          commands: [AddCard({ pageId: board.pageId, opId, title })],
        }
      }),

    SucceededAddCard: ({ pageId, opId, id, title }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (_op, settled) =>
          withColumns(
            settled,
            appendCard(settled.columns, 'todo', { id, title, done: 0, total: 0 }),
          ),
        ),
      ),

    FailedAddCard: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (_op, settled) =>
          modifyFields(settled, { maybeAddError: () => Option.some(error) }),
        ),
      ),

    ClickedCard: ({ cardId }) =>
      onBoard(model, Option.none(), (board, requestId) => {
        const alreadySelected = Option.contains(selectedCardId(board), cardId)
        const shown = shownBoard(board.columns, board.ops)
        if (alreadySelected || Option.isNone(findCard(shown.columns, cardId))) {
          return boardOnly(board)
        }
        return {
          board: modifyFields(board, {
            selection: () =>
              Selection.CardSelected({
                cardId,
                titleInput: '',
                itemInput: '',
                checklist: Checklist.ChecklistLoading({ requestId }),
                maybeRenameError: Option.none(),
                maybeItemError: Option.none(),
              }),
          }),
          commands: [
            FetchChecklist({ pageId: board.pageId, cardId, requestId }),
          ],
        }
      }),

    UpdatedTitleInput: ({ value }) =>
      onBoard(model, Option.none(), board =>
        boardOnly(
          modifySelected(board, selected => ({ ...selected, titleInput: value })),
        ),
      ),

    ClickedRename: () =>
      onBoard(model, Option.none(), (board, opId) =>
        Selection.match(board.selection, {
          NothingSelected: () => boardOnly(board),
          CardSelected: selected => {
            const title = String.trim(selected.titleInput)
            const shown = shownBoard(board.columns, board.ops)
            if (
              String.isEmpty(title) ||
              Option.isNone(findCard(shown.columns, selected.cardId))
            ) {
              return boardOnly(board)
            }
            const cardId = selected.cardId
            return {
              board: modifySelected(
                addOp(board, BoardOp.RenameOp({ opId, cardId, title })),
                current => ({ ...current, maybeRenameError: Option.none() }),
              ),
              commands: [
                RenameCard({ pageId: board.pageId, opId, cardId, title }),
              ],
            }
          },
        }),
      ),

    SucceededRenameCard: ({ pageId, opId, title }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          op._tag === 'RenameOp'
            ? withColumns(
                settled,
                updateCard(settled.columns, op.cardId, card => ({
                  ...card,
                  title,
                })),
              )
            : settled,
        ),
      ),

    FailedRenameCard: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          Option.match(opCardId(op), {
            onNone: () => settled,
            onSome: cardId =>
              setErrorForCard(settled, cardId, error, 'maybeRenameError'),
          }),
        ),
      ),

    ClickedArchive: () =>
      onBoard(model, Option.none(), (board, opId) =>
        Option.match(selectedCardId(board), {
          onNone: () => boardOnly(board),
          onSome: cardId => {
            const shown = shownBoard(board.columns, board.ops)
            if (Option.isNone(findCard(shown.columns, cardId))) {
              return boardOnly(board)
            }
            return {
              board: modifyFields(
                addOp(board, BoardOp.ArchiveOp({ opId, cardId })),
                {
                  selection: () => Selection.NothingSelected(),
                  maybeArchiveError: () => Option.none(),
                },
              ),
              commands: [ArchiveCard({ pageId: board.pageId, opId, cardId })],
            }
          },
        }),
      ),

    SucceededArchiveCard: ({ pageId, opId }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          op._tag === 'ArchiveOp'
            ? withColumns(settled, removeCard(settled.columns, op.cardId))
            : settled,
        ),
      ),

    FailedArchiveCard: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (_op, settled) =>
          modifyFields(settled, {
            maybeArchiveError: () => Option.some(error),
          }),
        ),
      ),

    SucceededFetchChecklist: ({ pageId, cardId, requestId, items }) =>
      onBoard(model, Option.some(pageId), board =>
        boardOnly(
          modifySelected(board, selected =>
            selected.cardId === cardId &&
            selected.checklist._tag === 'ChecklistLoading' &&
            selected.checklist.requestId === requestId
              ? { ...selected, checklist: Checklist.ChecklistLoaded({ items }) }
              : selected,
          ),
        ),
      ),

    FailedFetchChecklist: ({ pageId, cardId, requestId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        boardOnly(
          modifySelected(board, selected =>
            selected.cardId === cardId &&
            selected.checklist._tag === 'ChecklistLoading' &&
            selected.checklist.requestId === requestId
              ? { ...selected, checklist: Checklist.ChecklistFailed({ error }) }
              : selected,
          ),
        ),
      ),

    ClickedToggleItem: ({ itemId }) =>
      onBoard(model, Option.none(), (board, opId) =>
        clickedToggleItem(board, opId, itemId),
      ),

    SucceededToggleItem: ({ pageId, opId, done }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          succeededToggleItem(settled, op, done),
        ),
      ),

    FailedToggleItem: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          Option.match(opCardId(op), {
            onNone: () => settled,
            onSome: cardId =>
              setErrorForCard(settled, cardId, error, 'maybeItemError'),
          }),
        ),
      ),

    UpdatedItemInput: ({ value }) =>
      onBoard(model, Option.none(), board =>
        boardOnly(
          modifySelected(board, selected => ({ ...selected, itemInput: value })),
        ),
      ),

    ClickedAddItem: () =>
      onBoard(model, Option.none(), (board, opId) =>
        Selection.match(board.selection, {
          NothingSelected: () => boardOnly(board),
          CardSelected: selected => {
            const text = String.trim(selected.itemInput)
            if (String.isEmpty(text)) {
              return boardOnly(board)
            }
            const cardId = selected.cardId
            return {
              board: modifySelected(
                addOp(board, BoardOp.AddItemOp({ opId, cardId, text })),
                current => ({
                  ...current,
                  itemInput: '',
                  maybeItemError: Option.none(),
                }),
              ),
              commands: [AddItem({ pageId: board.pageId, opId, cardId, text })],
            }
          },
        }),
      ),

    SucceededAddItem: ({ pageId, opId, item }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) => {
          if (op._tag !== 'AddItemOp') {
            return settled
          }
          const counted = withColumns(
            settled,
            updateCard(settled.columns, op.cardId, card => ({
              ...card,
              done: card.done + asCount(item.done),
              total: card.total + 1,
            })),
          )
          return modifyChecklistItems(counted, op.cardId, items =>
            Array.some(items, existing => existing.id === item.id)
              ? items
              : [...items, item],
          )
        }),
      ),

    FailedAddItem: ({ pageId, opId, error }) =>
      onBoard(model, Option.some(pageId), board =>
        settleOp(board, opId, (op, settled) =>
          Option.match(opCardId(op), {
            onNone: () => settled,
            onSome: cardId =>
              setErrorForCard(settled, cardId, error, 'maybeItemError'),
          }),
        ),
      ),

    SucceededFetchArchived: ({ pageId, cards }) =>
      onArchive(model, Option.some(pageId), archive =>
        archiveOnly(
          archive.list._tag === 'ArchiveLoading'
            ? modifyFields(archive, {
                list: () => ArchiveList.ArchiveLoaded({ cards }),
              })
            : archive,
        ),
      ),

    FailedFetchArchived: ({ pageId, error }) =>
      onArchive(model, Option.some(pageId), archive =>
        archiveOnly(
          archive.list._tag === 'ArchiveLoading'
            ? modifyFields(archive, {
                list: () => ArchiveList.ArchiveFailed({ error }),
              })
            : archive,
        ),
      ),

    ClickedRetryArchive: () =>
      onArchive(model, Option.none(), archive =>
        archive.list._tag === 'ArchiveFailed'
          ? {
              archive: modifyFields(archive, {
                list: () => ArchiveList.ArchiveLoading(),
              }),
              commands: [FetchArchived({ pageId: archive.pageId })],
            }
          : archiveOnly(archive),
      ),

    ClickedRestore: ({ cardId }) =>
      onArchive(model, Option.none(), (archive, opId) => {
        const listed =
          archive.list._tag === 'ArchiveLoaded' &&
          Array.some(archive.list.cards, card => card.id === cardId)
        const restoring = Array.some(
          archive.restoring,
          restore => restore.cardId === cardId,
        )
        if (!listed || restoring) {
          return archiveOnly(archive)
        }
        return {
          archive: modifyFields(archive, {
            restoring: current => [...current, { opId, cardId }],
            maybeRestoreError: () => Option.none(),
          }),
          commands: [RestoreCard({ pageId: archive.pageId, opId, cardId })],
        }
      }),

    SucceededRestoreCard: ({ pageId, opId }) =>
      onArchive(model, Option.some(pageId), archive =>
        Option.match(
          Array.findFirst(archive.restoring, restore => restore.opId === opId),
          {
            onNone: () => archiveOnly(archive),
            onSome: ({ cardId }) =>
              archiveOnly(
                modifyFields(archive, {
                  restoring: current =>
                    Array.filter(current, restore => restore.opId !== opId),
                  list: list =>
                    list._tag === 'ArchiveLoaded'
                      ? ArchiveList.ArchiveLoaded({
                          cards: Array.filter(
                            list.cards,
                            card => card.id !== cardId,
                          ),
                        })
                      : list,
                }),
              ),
          },
        ),
      ),

    FailedRestoreCard: ({ pageId, opId, error }) =>
      onArchive(model, Option.some(pageId), archive =>
        Array.some(archive.restoring, restore => restore.opId === opId)
          ? archiveOnly(
              modifyFields(archive, {
                restoring: current =>
                  Array.filter(current, restore => restore.opId !== opId),
                maybeRestoreError: () => Option.some(error),
              }),
            )
          : archiveOnly(archive),
      ),
  })
