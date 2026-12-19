import { Array, Match, Option, Schema, String, pipe } from 'effect'
import { Runtime, type Update } from 'foldkit'
import { defineTaggedUnion } from 'foldkit/schema'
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
  ArchiveList,
  BoardOp,
  Checklist,
  ColumnId,
  ColumnState,
  Columns,
  Item,
  ItemOp,
  RestoreOp,
  columnIds,
} from './domain'
import { Message } from './message'

export { Message } from './message'
export { view } from './view'

// MODEL

export const ChecklistStatus = defineTaggedUnion({
  ChecklistLoading: {},
  ChecklistFailed: { error: Schema.String },
  ChecklistLoaded: {},
})
export type ChecklistStatus = typeof ChecklistStatus.Type

export const Selection = defineTaggedUnion({
  NoSelection: {},
  Selected: {
    cardId: Schema.Number,
    token: Schema.Number,
    checklist: ChecklistStatus,
  },
})
export type Selection = typeof Selection.Type

export const BoardModel = Schema.Struct({
  epoch: Schema.Number,
  nextOpId: Schema.Number,
  nextToken: Schema.Number,
  columns: Columns,
  boardOps: Schema.Array(BoardOp),
  itemOps: Schema.Array(ItemOp),
  checklists: Schema.Array(Checklist),
  selection: Selection,
  newCardInput: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  maybeRenameError: Schema.Option(Schema.String),
  maybeItemError: Schema.Option(Schema.String),
})
export type BoardModel = typeof BoardModel.Type

export const ArchiveModel = Schema.Struct({
  epoch: Schema.Number,
  nextOpId: Schema.Number,
  list: ArchiveList,
  restoreOps: Schema.Array(RestoreOp),
  maybeRestoreError: Schema.Option(Schema.String),
})
export type ArchiveModel = typeof ArchiveModel.Type

export const Page = defineTaggedUnion({
  BoardPage: { board: BoardModel },
  ArchivePage: { archive: ArchiveModel },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  nextEpoch: Schema.Number,
  page: Page,
})
export type Model = typeof Model.Type

type UpdateReturn = Update.Return<Model, Message>
type BoardReturn = Update.Return<BoardModel, Message>
type ArchiveReturn = Update.Return<ArchiveModel, Message>

// INIT

const openBoard = (epoch: number): BoardReturn => ({
  model: {
    epoch,
    nextOpId: 0,
    nextToken: 0,
    columns: {
      todo: ColumnState.ColumnLoading(),
      doing: ColumnState.ColumnLoading(),
      done: ColumnState.ColumnLoading(),
    },
    boardOps: [],
    itemOps: [],
    checklists: [],
    selection: Selection.NoSelection(),
    newCardInput: '',
    titleInput: '',
    itemInput: '',
    maybeMoveError: Option.none(),
    maybeAddError: Option.none(),
    maybeArchiveError: Option.none(),
    maybeRenameError: Option.none(),
    maybeItemError: Option.none(),
  },
  commands: Array.map(columnIds, column => FetchCards({ epoch, column })),
})

const openArchive = (epoch: number): ArchiveReturn => ({
  model: {
    epoch,
    nextOpId: 0,
    list: ArchiveList.ArchiveLoading(),
    restoreOps: [],
    maybeRestoreError: Option.none(),
  },
  commands: [FetchArchived({ epoch })],
})

const withBoardPage = (nextEpoch: number, boardStep: BoardReturn): UpdateReturn =>
  boardStep.commands === undefined
    ? { model: { nextEpoch, page: Page.BoardPage({ board: boardStep.model }) } }
    : {
        model: { nextEpoch, page: Page.BoardPage({ board: boardStep.model }) },
        commands: boardStep.commands,
      }

const withArchivePage = (
  nextEpoch: number,
  archiveStep: ArchiveReturn,
): UpdateReturn =>
  archiveStep.commands === undefined
    ? {
        model: {
          nextEpoch,
          page: Page.ArchivePage({ archive: archiveStep.model }),
        },
      }
    : {
        model: {
          nextEpoch,
          page: Page.ArchivePage({ archive: archiveStep.model }),
        },
        commands: archiveStep.commands,
      }

export const init: Runtime.ApplicationInit<Model, Message> = () =>
  withBoardPage(1, openBoard(0))

// UPDATE

const onBoard = (
  model: Model,
  maybeEpoch: Option.Option<number>,
  f: (board: BoardModel) => BoardReturn,
): UpdateReturn =>
  Page.match<UpdateReturn>(model.page, {
    BoardPage: ({ board }) =>
      Option.match(maybeEpoch, {
        onNone: () => withBoardPage(model.nextEpoch, f(board)),
        onSome: epoch =>
          epoch === board.epoch
            ? withBoardPage(model.nextEpoch, f(board))
            : { model },
      }),
    ArchivePage: () => ({ model }),
  })

const onArchive = (
  model: Model,
  maybeEpoch: Option.Option<number>,
  f: (archive: ArchiveModel) => ArchiveReturn,
): UpdateReturn =>
  Page.match<UpdateReturn>(model.page, {
    BoardPage: () => ({ model }),
    ArchivePage: ({ archive }) =>
      Option.match(maybeEpoch, {
        onNone: () => withArchivePage(model.nextEpoch, f(archive)),
        onSome: epoch =>
          epoch === archive.epoch
            ? withArchivePage(model.nextEpoch, f(archive))
            : { model },
      }),
  })

const setColumn = (
  columns: Columns,
  column: ColumnId,
  state: ColumnState,
): Columns => ({ ...columns, [column]: state })

const findBoardOp = (
  board: BoardModel,
  opId: number,
): Option.Option<BoardOp> =>
  Array.findFirst(board.boardOps, op => op.opId === opId)

const withoutBoardOp = (board: BoardModel, opId: number) =>
  Array.filter(board.boardOps, op => op.opId !== opId)

const replaceBoardOp = (
  board: BoardModel,
  opId: number,
  f: (op: BoardOp) => BoardOp,
) => Array.map(board.boardOps, op => (op.opId === opId ? f(op) : op))

const confirmBoardOp = (op: BoardOp): BoardOp =>
  BoardOp.match<BoardOp>(op, {
    MoveOp: moveOp => BoardOp.MoveOp({ ...moveOp, status: 'Confirmed' }),
    AddingCardOp: addingOp => addingOp,
    AddedCardOp: addedOp => addedOp,
    RenameOp: renameOp => BoardOp.RenameOp({ ...renameOp, status: 'Confirmed' }),
    ArchiveOp: archiveOp =>
      BoardOp.ArchiveOp({ ...archiveOp, status: 'Confirmed' }),
  })

const isSelected = (board: BoardModel, cardId: number): boolean =>
  board.selection._tag === 'Selected' && board.selection.cardId === cardId

const findItemOp = (board: BoardModel, opId: number): Option.Option<ItemOp> =>
  Array.findFirst(board.itemOps, op => op.opId === opId)

const withoutItemOp = (board: BoardModel, opId: number) =>
  Array.filter(board.itemOps, op => op.opId !== opId)

const updateChecklist = (
  checklists: ReadonlyArray<Checklist>,
  cardId: number,
  f: (items: ReadonlyArray<Item>) => ReadonlyArray<Item>,
): ReadonlyArray<Checklist> =>
  Array.map(checklists, checklist =>
    checklist.cardId === cardId
      ? { cardId, items: f(checklist.items) }
      : checklist,
  )

const putChecklist = (
  checklists: ReadonlyArray<Checklist>,
  cardId: number,
  items: ReadonlyArray<Item>,
): ReadonlyArray<Checklist> => [
  ...Array.filter(checklists, checklist => checklist.cardId !== cardId),
  { cardId, items },
]

const failItemOp = (
  board: BoardModel,
  opId: number,
  error: string,
): BoardReturn =>
  Option.match(findItemOp(board, opId), {
    onNone: () => ({ model: board }),
    onSome: op => ({
      model: modifyFields(board, {
        itemOps: () => withoutItemOp(board, opId),
        maybeItemError: maybeItemError =>
          isSelected(board, op.cardId) ? Option.some(error) : maybeItemError,
      }),
    }),
  })

const updateBoard = (board: BoardModel, message: Message): BoardReturn =>
  Message.match<BoardReturn>(message, {
    ClickedTab: () => ({ model: board }),

    ClickedRetry: ({ column }) =>
      board.columns[column]._tag === 'ColumnFailed'
        ? {
            model: modifyFields(board, {
              columns: columns =>
                setColumn(columns, column, ColumnState.ColumnLoading()),
            }),
            commands: [FetchCards({ epoch: board.epoch, column })],
          }
        : { model: board },
    SucceededFetchCards: ({ column, cards }) => ({
      model: modifyFields(board, {
        columns: columns =>
          setColumn(columns, column, ColumnState.ColumnLoaded({ cards })),
      }),
    }),
    FailedFetchCards: ({ column, error }) => ({
      model: modifyFields(board, {
        columns: columns =>
          setColumn(columns, column, ColumnState.ColumnFailed({ error })),
      }),
    }),

    ClickedMove: ({ cardId, column, index }) => ({
      model: modifyFields(board, {
        nextOpId: opId => opId + 1,
        boardOps: ops => [
          ...ops,
          BoardOp.MoveOp({
            opId: board.nextOpId,
            cardId,
            column,
            index,
            status: 'Pending',
          }),
        ],
        maybeMoveError: () => Option.none(),
      }),
      commands: [
        MoveCard({
          epoch: board.epoch,
          opId: board.nextOpId,
          cardId,
          column,
          index,
        }),
      ],
    }),
    SucceededMoveCard: ({ opId }) => ({
      model: modifyFields(board, {
        boardOps: () => replaceBoardOp(board, opId, confirmBoardOp),
      }),
    }),
    FailedMoveCard: ({ opId, error }) => ({
      model: modifyFields(board, {
        boardOps: () => withoutBoardOp(board, opId),
        maybeMoveError: () => Option.some(error),
      }),
    }),

    UpdatedNewCardInput: ({ value }) => ({
      model: modifyFields(board, { newCardInput: () => value }),
    }),
    ClickedAddCard: () => {
      const title = String.trim(board.newCardInput)
      if (String.isEmpty(title) || board.columns.todo._tag !== 'ColumnLoaded') {
        return { model: board }
      }
      return {
        model: modifyFields(board, {
          nextOpId: opId => opId + 1,
          boardOps: ops => [
            ...ops,
            BoardOp.AddingCardOp({ opId: board.nextOpId, title }),
          ],
          newCardInput: () => '',
          maybeAddError: () => Option.none(),
        }),
        commands: [AddCard({ epoch: board.epoch, opId: board.nextOpId, title })],
      }
    },
    SucceededAddCard: ({ opId, id, title }) => ({
      model: modifyFields(board, {
        boardOps: () =>
          replaceBoardOp(board, opId, () =>
            BoardOp.AddedCardOp({ opId, id, title }),
          ),
      }),
    }),
    FailedAddCard: ({ opId, error }) => ({
      model: modifyFields(board, {
        boardOps: () => withoutBoardOp(board, opId),
        maybeAddError: () => Option.some(error),
      }),
    }),

    ClickedCard: ({ cardId }) => {
      if (isSelected(board, cardId)) {
        return { model: board }
      }
      const token = board.nextToken
      return {
        model: modifyFields(board, {
          nextToken: nextToken => nextToken + 1,
          selection: () =>
            Selection.Selected({
              cardId,
              token,
              checklist: ChecklistStatus.ChecklistLoading(),
            }),
          titleInput: () => '',
          itemInput: () => '',
          maybeRenameError: () => Option.none(),
          maybeItemError: () => Option.none(),
        }),
        commands: [FetchChecklist({ epoch: board.epoch, token, cardId })],
      }
    },

    UpdatedTitleInput: ({ value }) => ({
      model: modifyFields(board, { titleInput: () => value }),
    }),
    ClickedRename: () => {
      const title = String.trim(board.titleInput)
      if (board.selection._tag !== 'Selected' || String.isEmpty(title)) {
        return { model: board }
      }
      const cardId = board.selection.cardId
      return {
        model: modifyFields(board, {
          nextOpId: opId => opId + 1,
          boardOps: ops => [
            ...ops,
            BoardOp.RenameOp({
              opId: board.nextOpId,
              cardId,
              title,
              status: 'Pending',
            }),
          ],
          maybeRenameError: () => Option.none(),
        }),
        commands: [
          RenameCard({ epoch: board.epoch, opId: board.nextOpId, cardId, title }),
        ],
      }
    },
    SucceededRenameCard: ({ opId, title }) => ({
      model: modifyFields(board, {
        boardOps: () =>
          replaceBoardOp(board, opId, op =>
            op._tag === 'RenameOp'
              ? BoardOp.RenameOp({ ...op, title, status: 'Confirmed' })
              : op,
          ),
      }),
    }),
    FailedRenameCard: ({ opId, error }) =>
      Option.match(findBoardOp(board, opId), {
        onNone: () => ({ model: board }),
        onSome: op => ({
          model: modifyFields(board, {
            boardOps: () => withoutBoardOp(board, opId),
            maybeRenameError: maybeRenameError =>
              op._tag === 'RenameOp' && isSelected(board, op.cardId)
                ? Option.some(error)
                : maybeRenameError,
          }),
        }),
      }),

    ClickedArchive: () => {
      if (board.selection._tag !== 'Selected') {
        return { model: board }
      }
      const cardId = board.selection.cardId
      return {
        model: modifyFields(board, {
          nextOpId: opId => opId + 1,
          boardOps: ops => [
            ...ops,
            BoardOp.ArchiveOp({
              opId: board.nextOpId,
              cardId,
              status: 'Pending',
            }),
          ],
          selection: () => Selection.NoSelection(),
          titleInput: () => '',
          itemInput: () => '',
          maybeRenameError: () => Option.none(),
          maybeItemError: () => Option.none(),
          maybeArchiveError: () => Option.none(),
        }),
        commands: [
          ArchiveCard({ epoch: board.epoch, opId: board.nextOpId, cardId }),
        ],
      }
    },
    SucceededArchiveCard: ({ opId }) => ({
      model: modifyFields(board, {
        boardOps: () => replaceBoardOp(board, opId, confirmBoardOp),
      }),
    }),
    FailedArchiveCard: ({ opId, error }) => ({
      model: modifyFields(board, {
        boardOps: () => withoutBoardOp(board, opId),
        maybeArchiveError: () => Option.some(error),
      }),
    }),

    SucceededFetchChecklist: ({ token, cardId, items }) =>
      board.selection._tag === 'Selected' && board.selection.token === token
        ? {
            model: modifyFields(board, {
              checklists: checklists => putChecklist(checklists, cardId, items),
              selection: () =>
                Selection.Selected({
                  cardId,
                  token,
                  checklist: ChecklistStatus.ChecklistLoaded(),
                }),
            }),
          }
        : { model: board },
    FailedFetchChecklist: ({ token, cardId, error }) =>
      board.selection._tag === 'Selected' && board.selection.token === token
        ? {
            model: modifyFields(board, {
              selection: () =>
                Selection.Selected({
                  cardId,
                  token,
                  checklist: ChecklistStatus.ChecklistFailed({ error }),
                }),
            }),
          }
        : { model: board },

    ClickedToggle: ({ itemId, done }) => {
      if (
        board.selection._tag !== 'Selected' ||
        board.selection.checklist._tag !== 'ChecklistLoaded'
      ) {
        return { model: board }
      }
      const cardId = board.selection.cardId
      return {
        model: modifyFields(board, {
          nextOpId: opId => opId + 1,
          itemOps: ops => [
            ...ops,
            ItemOp.ToggleOp({ opId: board.nextOpId, cardId, itemId, done }),
          ],
          maybeItemError: () => Option.none(),
        }),
        commands: [
          ToggleItem({
            epoch: board.epoch,
            opId: board.nextOpId,
            cardId,
            itemId,
            done,
          }),
        ],
      }
    },
    SucceededToggleItem: ({ opId, itemId, done }) =>
      Option.match(findItemOp(board, opId), {
        onNone: () => ({ model: board }),
        onSome: op => ({
          model: modifyFields(board, {
            itemOps: () => withoutItemOp(board, opId),
            checklists: checklists =>
              updateChecklist(checklists, op.cardId, items =>
                Array.map(items, item =>
                  item.id === itemId ? { ...item, done } : item,
                ),
              ),
          }),
        }),
      }),
    FailedToggleItem: ({ opId, error }) => failItemOp(board, opId, error),

    UpdatedItemInput: ({ value }) => ({
      model: modifyFields(board, { itemInput: () => value }),
    }),
    ClickedAddItem: () => {
      const text = String.trim(board.itemInput)
      if (
        board.selection._tag !== 'Selected' ||
        board.selection.checklist._tag !== 'ChecklistLoaded' ||
        String.isEmpty(text)
      ) {
        return { model: board }
      }
      const cardId = board.selection.cardId
      return {
        model: modifyFields(board, {
          nextOpId: opId => opId + 1,
          itemOps: ops => [
            ...ops,
            ItemOp.AddingItemOp({ opId: board.nextOpId, cardId, text }),
          ],
          itemInput: () => '',
          maybeItemError: () => Option.none(),
        }),
        commands: [
          AddItem({ epoch: board.epoch, opId: board.nextOpId, cardId, text }),
        ],
      }
    },
    SucceededAddItem: ({ opId, item }) =>
      Option.match(findItemOp(board, opId), {
        onNone: () => ({ model: board }),
        onSome: op => ({
          model: modifyFields(board, {
            itemOps: () => withoutItemOp(board, opId),
            checklists: checklists =>
              updateChecklist(checklists, op.cardId, items =>
                Array.some(items, existing => existing.id === item.id)
                  ? items
                  : [...items, item],
              ),
          }),
        }),
      }),
    FailedAddItem: ({ opId, error }) => failItemOp(board, opId, error),

    SucceededFetchArchived: () => ({ model: board }),
    FailedFetchArchived: () => ({ model: board }),
    ClickedRestore: () => ({ model: board }),
    SucceededRestoreCard: () => ({ model: board }),
    FailedRestoreCard: () => ({ model: board }),
  })

const updateArchive = (archive: ArchiveModel, message: Message): ArchiveReturn =>
  Match.value(message).pipe(
    Match.tags({
      SucceededFetchArchived: ({ rows }) => ({
        model: modifyFields(archive, {
          list: () => ArchiveList.ArchiveLoaded({ rows }),
        }),
      }),
      FailedFetchArchived: ({ error }) => ({
        model: modifyFields(archive, {
          list: () => ArchiveList.ArchiveFailed({ error }),
        }),
      }),
      ClickedRestore: ({ cardId }) => ({
        model: modifyFields(archive, {
          nextOpId: opId => opId + 1,
          restoreOps: ops => [...ops, { opId: archive.nextOpId, cardId }],
          maybeRestoreError: () => Option.none(),
        }),
        commands: [
          RestoreCard({ epoch: archive.epoch, opId: archive.nextOpId, cardId }),
        ],
      }),
      SucceededRestoreCard: ({ opId }) =>
        Option.match(
          Array.findFirst(archive.restoreOps, op => op.opId === opId),
          {
            onNone: () => ({ model: archive }),
            onSome: op => ({
              model: modifyFields(archive, {
                restoreOps: ops => Array.filter(ops, other => other.opId !== opId),
                list: list =>
                  list._tag === 'ArchiveLoaded'
                    ? ArchiveList.ArchiveLoaded({
                        rows: Array.filter(list.rows, row => row.id !== op.cardId),
                      })
                    : list,
              }),
            }),
          },
        ),
      FailedRestoreCard: ({ opId, error }) => ({
        model: modifyFields(archive, {
          restoreOps: ops => Array.filter(ops, other => other.opId !== opId),
          maybeRestoreError: () => Option.some(error),
        }),
      }),
    }),
    Match.orElse((): ArchiveReturn => ({ model: archive })),
  )

const epochOf = (message: Message): Option.Option<number> =>
  'epoch' in message ? Option.some(message.epoch) : Option.none()

export const update = (model: Model, message: Message): UpdateReturn => {
  if (message._tag === 'ClickedTab') {
    const isOpen = pipe(
      model.page,
      Page.match({
        BoardPage: () => message.tab === 'board',
        ArchivePage: () => message.tab === 'archive',
      }),
    )
    if (isOpen) {
      return { model }
    }
    return message.tab === 'board'
      ? withBoardPage(model.nextEpoch + 1, openBoard(model.nextEpoch))
      : withArchivePage(model.nextEpoch + 1, openArchive(model.nextEpoch))
  }
  const maybeEpoch = epochOf(message)
  return Page.match<UpdateReturn>(model.page, {
    BoardPage: () =>
      onBoard(model, maybeEpoch, board => updateBoard(board, message)),
    ArchivePage: () =>
      onArchive(model, maybeEpoch, archive => updateArchive(archive, message)),
  })
}
