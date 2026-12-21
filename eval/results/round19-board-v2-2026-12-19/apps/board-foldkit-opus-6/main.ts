import { Array, Effect, Option, Schema, String } from 'effect'
import { Command, Runtime, type Update } from 'foldkit'
import { Document, Html, HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import * as Api from './api.js'
import {
  BoardOp,
  COLUMNS,
  Card,
  ChecklistState,
  Column,
  ColumnState,
  Columns,
  Item,
  type ShownCard,
  type ShownColumns,
  type ShownItem,
  WIP_LIMIT,
  appendConfirmedCard,
  columnName,
  findCard,
  modifyConfirmedCard,
  moveConfirmedCard,
  removeConfirmedCard,
  showColumns,
  showItems,
} from './domain'

// MODEL

const Selection = defineTaggedUnion({
  NoSelection: {},
  Selected: {
    cardId: Schema.Number,
    titleInput: Schema.String,
    itemInput: Schema.String,
    maybeRenameError: Schema.Option(Schema.String),
    maybeItemError: Schema.Option(Schema.String),
    checklist: ChecklistState,
  },
})
type Selection = typeof Selection.Type
type Selected = typeof Selection.Selected.Type

const Board = Schema.Struct({
  columns: Columns,
  ops: Schema.Array(BoardOp),
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  selection: Selection,
})
type Board = typeof Board.Type

const ArchivedCard = Schema.Struct({ id: Schema.Number, title: Schema.String })
type ArchivedCard = typeof ArchivedCard.Type

const ArchiveList = defineTaggedUnion({
  ArchiveLoading: { requestId: Schema.Number },
  ArchiveFailed: { error: Schema.String },
  ArchiveLoaded: { cards: Schema.Array(ArchivedCard) },
})
type ArchiveList = typeof ArchiveList.Type

const Restoring = Schema.Struct({ opId: Schema.Number, cardId: Schema.Number })

const Archive = Schema.Struct({
  list: ArchiveList,
  restoring: Schema.Array(Restoring),
  maybeRestoreError: Schema.Option(Schema.String),
})
type Archive = typeof Archive.Type

const Page = defineTaggedUnion({
  BoardPage: { board: Board },
  ArchivePage: { archive: Archive },
})
type Page = typeof Page.Type

export const Model = Schema.Struct({ page: Page, nextId: Schema.Number })
export type Model = typeof Model.Type

// MESSAGE

const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
type Direction = typeof Direction.Type

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  SucceededFetchCards: {
    requestId: Schema.Number,
    column: Column,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    requestId: Schema.Number,
    column: Column,
    error: Schema.String,
  },
  ClickedRetry: { column: Column },
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  SucceededMoveCard: {
    opId: Schema.Number,
    column: Schema.String,
    index: Schema.Number,
  },
  FailedMoveCard: { opId: Schema.Number, error: Schema.String },
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: {
    opId: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
  },
  FailedAddCard: { opId: Schema.Number, error: Schema.String },
  ClickedCard: { cardId: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, error: Schema.String },
  ClickedArchive: {},
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, error: Schema.String },
  SucceededFetchChecklist: {
    requestId: Schema.Number,
    items: Schema.Array(Item),
  },
  FailedFetchChecklist: { requestId: Schema.Number, error: Schema.String },
  ClickedToggle: { itemId: Schema.Number },
  SucceededToggleItem: { opId: Schema.Number },
  FailedToggleItem: { opId: Schema.Number, error: Schema.String },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, error: Schema.String },
  SucceededFetchArchived: {
    requestId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: { requestId: Schema.Number, error: Schema.String },
  ClickedRestore: { cardId: Schema.Number },
  SucceededRestoreCard: { opId: Schema.Number },
  FailedRestoreCard: { opId: Schema.Number, error: Schema.String },
})
export type Message = typeof Message.Type

// COMMAND

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : globalThis.String(error)

const callApi = <A, Success, Failure>(
  request: () => Promise<A>,
  onSuccess: (value: A) => Success,
  onFailure: (error: string) => Failure,
): Effect.Effect<Success | Failure> =>
  Effect.tryPromise({ try: request, catch: errorMessage }).pipe(
    Effect.map((value): Success | Failure => onSuccess(value)),
    Effect.catch(error => Effect.succeed(onFailure(error))),
  )

const FetchCards = Command.define('FetchCards', {
  args: { requestId: Schema.Number, column: Column },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ requestId, column }) =>
    callApi(
      () => Api.fetchCards(column),
      cards =>
        Message.SucceededFetchCards({
          requestId,
          column,
          cards: Array.map(cards, ({ id, title, done, total }) => ({
            id,
            title,
            done,
            total,
          })),
        }),
      error => Message.FailedFetchCards({ requestId, column, error }),
    ),
})

const MoveCard = Command.define('MoveCard', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ opId, cardId, column, index }) =>
    callApi(
      () => Api.moveCard(cardId, column, index),
      moved =>
        Message.SucceededMoveCard({
          opId,
          column: moved.column,
          index: moved.index,
        }),
      error => Message.FailedMoveCard({ opId, error }),
    ),
})

const AddCard = Command.define('AddCard', {
  args: { opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ opId, title }) =>
    callApi(
      () => Api.addCard('todo', title),
      added =>
        Message.SucceededAddCard({ opId, id: added.id, title: added.title }),
      error => Message.FailedAddCard({ opId, error }),
    ),
})

const RenameCard = Command.define('RenameCard', {
  args: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ opId, cardId, title }) =>
    callApi(
      () => Api.renameCard(cardId, title),
      renamed => Message.SucceededRenameCard({ opId, title: renamed.title }),
      error => Message.FailedRenameCard({ opId, error }),
    ),
})

const ArchiveCard = Command.define('ArchiveCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ opId, cardId }) =>
    callApi(
      () => Api.archiveCard(cardId),
      () => Message.SucceededArchiveCard({ opId }),
      error => Message.FailedArchiveCard({ opId, error }),
    ),
})

const FetchChecklist = Command.define('FetchChecklist', {
  args: { requestId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ requestId, cardId }) =>
    callApi(
      () => Api.fetchChecklist(cardId),
      items =>
        Message.SucceededFetchChecklist({
          requestId,
          items: Array.map(items, ({ id, text, done }) => ({ id, text, done })),
        }),
      error => Message.FailedFetchChecklist({ requestId, error }),
    ),
})

const ToggleItem = Command.define('ToggleItem', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ opId, cardId, itemId, done }) =>
    callApi(
      () => Api.toggleItem(cardId, itemId, done),
      () => Message.SucceededToggleItem({ opId }),
      error => Message.FailedToggleItem({ opId, error }),
    ),
})

const AddItem = Command.define('AddItem', {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ opId, cardId, text }) =>
    callApi(
      () => Api.addItem(cardId, text),
      item =>
        Message.SucceededAddItem({
          opId,
          item: { id: item.id, text: item.text, done: item.done },
        }),
      error => Message.FailedAddItem({ opId, error }),
    ),
})

const FetchArchived = Command.define('FetchArchived', {
  args: { requestId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ requestId }) =>
    callApi(
      () => Api.fetchArchived(),
      cards =>
        Message.SucceededFetchArchived({
          requestId,
          cards: Array.map(cards, ({ id, title }) => ({ id, title })),
        }),
      error => Message.FailedFetchArchived({ requestId, error }),
    ),
})

const RestoreCard = Command.define('RestoreCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ opId, cardId }) =>
    callApi(
      () => Api.restoreCard(cardId),
      () => Message.SucceededRestoreCard({ opId }),
      error => Message.FailedRestoreCard({ opId, error }),
    ),
})

// INIT

type UpdateReturn = Update.Return<Model, Message>
type PageStep<P> = Readonly<{
  page: P
  usedIds: number
  commands?: Update.Commands<Message>
}>

const openBoard = (firstId: number): PageStep<Board> => ({
  page: {
    columns: {
      todo: ColumnState.ColumnLoading({ requestId: firstId }),
      doing: ColumnState.ColumnLoading({ requestId: firstId + 1 }),
      done: ColumnState.ColumnLoading({ requestId: firstId + 2 }),
    },
    ops: [],
    newCardInput: '',
    maybeMoveError: Option.none(),
    maybeAddError: Option.none(),
    maybeArchiveError: Option.none(),
    selection: Selection.NoSelection(),
  },
  usedIds: 3,
  commands: Array.map(COLUMNS, (column, offset) =>
    FetchCards({ requestId: firstId + offset, column }),
  ),
})

const openArchive = (firstId: number): PageStep<Archive> => ({
  page: {
    list: ArchiveList.ArchiveLoading({ requestId: firstId }),
    restoring: [],
    maybeRestoreError: Option.none(),
  },
  usedIds: 1,
  commands: [FetchArchived({ requestId: firstId })],
})

const toReturn = <P>(
  model: Model,
  step: PageStep<P>,
  toPage: (page: P) => Page,
): UpdateReturn => {
  const nextModel: Model = modifyFields(model, {
    page: () => toPage(step.page),
    nextId: nextId => nextId + step.usedIds,
  })
  return step.commands === undefined
    ? { model: nextModel }
    : { model: nextModel, commands: step.commands }
}

export const init: Runtime.ApplicationInit<Model, Message> = () => {
  const boardOpen = openBoard(0)
  return {
    model: { page: Page.BoardPage({ board: boardOpen.page }), nextId: 3 },
    ...(boardOpen.commands === undefined
      ? {}
      : { commands: boardOpen.commands }),
  }
}

// UPDATE

const unchanged = <P>(page: P): PageStep<P> => ({ page, usedIds: 0 })

const onBoard = (
  model: Model,
  f: (board: Board, freshId: number) => PageStep<Board>,
): UpdateReturn =>
  Page.match(model.page, {
    ArchivePage: () => ({ model }),
    BoardPage: ({ board }) =>
      toReturn(model, f(board, model.nextId), board =>
        Page.BoardPage({ board }),
      ),
  })

const onArchive = (
  model: Model,
  f: (archive: Archive, freshId: number) => PageStep<Archive>,
): UpdateReturn =>
  Page.match(model.page, {
    BoardPage: () => ({ model }),
    ArchivePage: ({ archive }) =>
      toReturn(model, f(archive, model.nextId), archive =>
        Page.ArchivePage({ archive }),
      ),
  })

const onSelected = (
  board: Board,
  f: (selected: Selected) => PageStep<Board>,
): PageStep<Board> =>
  Selection.match(board.selection, {
    NoSelection: () => unchanged(board),
    Selected: selected => f(selected),
  })

const withSelected = (
  board: Board,
  f: (selected: Selected) => Selected,
): Board =>
  modifyFields(board, {
    selection: selection =>
      Selection.match(selection, {
        NoSelection: () => selection,
        Selected: selected => Selection.Selected(f(selected)),
      }),
  })

const withSelectedCard = (
  board: Board,
  cardId: number,
  f: (selected: Selected) => Selected,
): Board =>
  withSelected(board, selected =>
    selected.cardId === cardId ? f(selected) : selected,
  )

const findOp = <Tag extends BoardOp['_tag']>(
  board: Board,
  opId: number,
  tag: Tag,
): Option.Option<Extract<BoardOp, { _tag: Tag }>> =>
  Array.findFirst(
    board.ops,
    (op): op is Extract<BoardOp, { _tag: Tag }> =>
      op.opId === opId && op._tag === tag,
  )

const withoutOp = (board: Board, opId: number): Board =>
  modifyFields(board, {
    ops: ops => Array.filter(ops, op => op.opId !== opId),
  })

const settleOp = <Tag extends BoardOp['_tag']>(
  board: Board,
  opId: number,
  tag: Tag,
  f: (op: Extract<BoardOp, { _tag: Tag }>, board: Board) => Board,
): PageStep<Board> =>
  Option.match(findOp(board, opId, tag), {
    onNone: () => unchanged(board),
    onSome: op => unchanged(f(op, withoutOp(board, opId))),
  })

const nonEmpty = (text: string): Option.Option<string> =>
  Option.liftPredicate(String.trim(text), String.isNonEmpty)

const neighbour = (column: Column, step: number): Option.Option<Column> =>
  Array.get(COLUMNS, COLUMNS.indexOf(column) + step)

const isDoingFull = (shown: ShownColumns): boolean =>
  Option.match(shown.doing, {
    onNone: () => false,
    onSome: cards => cards.length >= WIP_LIMIT,
  })

type MoveTarget = Readonly<{ column: Column; index: number }>

const moveTarget = (
  shown: ShownColumns,
  cardId: number,
  direction: Direction,
): Option.Option<MoveTarget> =>
  Option.flatMap(findCard(shown, cardId), ({ column, index }) => {
    const columnLength = Option.match(shown[column], {
      onNone: () => 0,
      onSome: cards => cards.length,
    })
    const across = (step: number): Option.Option<MoveTarget> =>
      Option.flatMap(neighbour(column, step), target =>
        target === 'doing' && isDoingFull(shown)
          ? Option.none()
          : Option.map(shown[target], cards => ({
              column: target,
              index: cards.length,
            })),
      )
    return direction === 'left'
      ? across(-1)
      : direction === 'right'
        ? across(1)
        : direction === 'up'
          ? Option.liftPredicate({ column, index: index - 1 }, () => index > 0)
          : Option.liftPredicate(
              { column, index: index + 1 },
              () => index < columnLength - 1,
            )
  })

const loadedChecklistItems = (
  selected: Selected,
): Option.Option<ReadonlyArray<Item>> =>
  ChecklistState.match(selected.checklist, {
    ChecklistLoading: () => Option.none(),
    ChecklistFailed: () => Option.none(),
    ChecklistLoaded: ({ items }) => Option.some(items),
  })

const modifyChecklistItems = (
  selected: Selected,
  f: (items: ReadonlyArray<Item>) => ReadonlyArray<Item>,
): Selected =>
  ChecklistState.match(selected.checklist, {
    ChecklistLoading: () => selected,
    ChecklistFailed: () => selected,
    ChecklistLoaded: ({ items }) =>
      modifyFields(selected, {
        checklist: () => ChecklistState.ChecklistLoaded({ items: f(items) }),
      }),
  })

const setColumn = (
  board: Board,
  column: Column,
  state: ColumnState,
): Board =>
  modifyFields(board, {
    columns: columns => ({ ...columns, [column]: state }),
  })

const isRequest = (state: ColumnState, requestId: number): boolean =>
  ColumnState.match(state, {
    ColumnLoading: loading => loading.requestId === requestId,
    ColumnFailed: () => false,
    ColumnLoaded: () => false,
  })

const isChecklistRequest = (selected: Selected, requestId: number): boolean =>
  ChecklistState.match(selected.checklist, {
    ChecklistLoading: loading => loading.requestId === requestId,
    ChecklistFailed: () => false,
    ChecklistLoaded: () => false,
  })

const isArchiveRequest = (list: ArchiveList, requestId: number): boolean =>
  ArchiveList.match(list, {
    ArchiveLoading: loading => loading.requestId === requestId,
    ArchiveFailed: () => false,
    ArchiveLoaded: () => false,
  })

const passToggleBaseOn = (
  board: Board,
  declined: Extract<BoardOp, { _tag: 'ToggleOp' }>,
): Board => {
  const maybeNextIndex = Array.findFirstIndex(
    board.ops,
    op =>
      op._tag === 'ToggleOp' &&
      op.opId > declined.opId &&
      op.cardId === declined.cardId &&
      op.itemId === declined.itemId,
  )
  return Option.match(maybeNextIndex, {
    onNone: () => board,
    onSome: index =>
      modifyFields(board, {
        ops: ops =>
          Array.map(ops, (op, opIndex) =>
            opIndex === index && op._tag === 'ToggleOp'
              ? BoardOp.ToggleOp({ ...op, from: declined.from })
              : op,
          ),
      }),
  })
}

export const update = (model: Model, message: Message): UpdateReturn =>
  Message.match<UpdateReturn>(message, {
    ClickedBoardTab: () =>
      Page.match(model.page, {
        BoardPage: () => ({ model }),
        ArchivePage: () =>
          toReturn(model, openBoard(model.nextId), board =>
            Page.BoardPage({ board }),
          ),
      }),

    ClickedArchiveTab: () =>
      Page.match(model.page, {
        ArchivePage: () => ({ model }),
        BoardPage: () =>
          toReturn(model, openArchive(model.nextId), archive =>
            Page.ArchivePage({ archive }),
          ),
      }),

    SucceededFetchCards: ({ requestId, column, cards }) =>
      onBoard(model, board =>
        unchanged(
          isRequest(board.columns[column], requestId)
            ? setColumn(board, column, ColumnState.ColumnLoaded({ cards }))
            : board,
        ),
      ),

    FailedFetchCards: ({ requestId, column, error }) =>
      onBoard(model, board =>
        unchanged(
          isRequest(board.columns[column], requestId)
            ? setColumn(board, column, ColumnState.ColumnFailed({ error }))
            : board,
        ),
      ),

    ClickedRetry: ({ column }) =>
      onBoard(model, (board, requestId) =>
        ColumnState.match(board.columns[column], {
          ColumnLoading: () => unchanged(board),
          ColumnLoaded: () => unchanged(board),
          ColumnFailed: () => ({
            page: setColumn(
              board,
              column,
              ColumnState.ColumnLoading({ requestId }),
            ),
            usedIds: 1,
            commands: [FetchCards({ requestId, column })],
          }),
        }),
      ),

    ClickedMove: ({ cardId, direction }) =>
      onBoard(model, (board, opId) =>
        Option.match(
          moveTarget(showColumns(board.columns, board.ops), cardId, direction),
          {
            onNone: () => unchanged(board),
            onSome: ({ column, index }) => ({
              page: modifyFields(board, {
                ops: ops => [
                  ...ops,
                  BoardOp.MoveOp({ opId, cardId, column, index }),
                ],
                maybeMoveError: () => Option.none(),
              }),
              usedIds: 1,
              commands: [MoveCard({ opId, cardId, column, index })],
            }),
          },
        ),
      ),

    SucceededMoveCard: ({ opId, column, index }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'MoveOp', (op, settled) =>
          modifyFields(settled, {
            columns: columns =>
              moveConfirmedCard(
                columns,
                op.cardId,
                Schema.is(Column)(column) ? column : op.column,
                index,
              ),
          }),
        ),
      ),

    FailedMoveCard: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'MoveOp', (_op, settled) =>
          modifyFields(settled, { maybeMoveError: () => Option.some(error) }),
        ),
      ),

    UpdatedNewCard: ({ value }) =>
      onBoard(model, board =>
        unchanged(modifyFields(board, { newCardInput: () => value })),
      ),

    ClickedAddCard: () =>
      onBoard(model, (board, opId) =>
        Option.match(nonEmpty(board.newCardInput), {
          onNone: () => unchanged(board),
          onSome: title => ({
            page: modifyFields(board, {
              ops: ops => [...ops, BoardOp.AddCardOp({ opId, title })],
              newCardInput: () => '',
              maybeAddError: () => Option.none(),
            }),
            usedIds: 1,
            commands: [AddCard({ opId, title })],
          }),
        }),
      ),

    SucceededAddCard: ({ opId, id, title }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'AddCardOp', (_op, settled) =>
          modifyFields(settled, {
            columns: columns =>
              appendConfirmedCard(columns, 'todo', {
                id,
                title,
                done: 0,
                total: 0,
              }),
          }),
        ),
      ),

    FailedAddCard: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'AddCardOp', (_op, settled) =>
          modifyFields(settled, { maybeAddError: () => Option.some(error) }),
        ),
      ),

    ClickedCard: ({ cardId }) =>
      onBoard(model, (board, requestId) =>
        Selection.match(board.selection, {
          NoSelection: () => false,
          Selected: selected => selected.cardId === cardId,
        })
          ? unchanged(board)
          : {
              page: modifyFields(board, {
                selection: () =>
                  Selection.Selected({
                    cardId,
                    titleInput: '',
                    itemInput: '',
                    maybeRenameError: Option.none(),
                    maybeItemError: Option.none(),
                    checklist: ChecklistState.ChecklistLoading({ requestId }),
                  }),
              }),
              usedIds: 1,
              commands: [FetchChecklist({ requestId, cardId })],
            },
      ),

    UpdatedTitleInput: ({ value }) =>
      onBoard(model, board =>
        unchanged(
          withSelected(board, selected =>
            modifyFields(selected, { titleInput: () => value }),
          ),
        ),
      ),

    ClickedRename: () =>
      onBoard(model, (board, opId) =>
        onSelected(board, selected =>
          Option.match(nonEmpty(selected.titleInput), {
            onNone: () => unchanged(board),
            onSome: title => ({
              page: modifyFields(
                withSelected(board, current =>
                  modifyFields(current, {
                    maybeRenameError: () => Option.none(),
                  }),
                ),
                {
                  ops: ops => [
                    ...ops,
                    BoardOp.RenameOp({ opId, cardId: selected.cardId, title }),
                  ],
                },
              ),
              usedIds: 1,
              commands: [RenameCard({ opId, cardId: selected.cardId, title })],
            }),
          }),
        ),
      ),

    SucceededRenameCard: ({ opId, title }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'RenameOp', (op, settled) =>
          modifyFields(settled, {
            columns: columns =>
              modifyConfirmedCard(columns, op.cardId, card =>
                modifyFields(card, { title: () => title }),
              ),
          }),
        ),
      ),

    FailedRenameCard: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'RenameOp', (op, settled) =>
          withSelectedCard(settled, op.cardId, selected =>
            modifyFields(selected, {
              maybeRenameError: () => Option.some(error),
            }),
          ),
        ),
      ),

    ClickedArchive: () =>
      onBoard(model, (board, opId) =>
        onSelected(board, ({ cardId }) => ({
          page: modifyFields(board, {
            ops: ops => [...ops, BoardOp.ArchiveOp({ opId, cardId })],
            selection: () => Selection.NoSelection(),
            maybeArchiveError: () => Option.none(),
          }),
          usedIds: 1,
          commands: [ArchiveCard({ opId, cardId })],
        })),
      ),

    SucceededArchiveCard: ({ opId }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'ArchiveOp', (op, settled) =>
          modifyFields(settled, {
            columns: columns => removeConfirmedCard(columns, op.cardId),
          }),
        ),
      ),

    FailedArchiveCard: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'ArchiveOp', (_op, settled) =>
          modifyFields(settled, {
            maybeArchiveError: () => Option.some(error),
          }),
        ),
      ),

    SucceededFetchChecklist: ({ requestId, items }) =>
      onBoard(model, board =>
        unchanged(
          withSelected(board, selected =>
            isChecklistRequest(selected, requestId)
              ? modifyFields(selected, {
                  checklist: () => ChecklistState.ChecklistLoaded({ items }),
                })
              : selected,
          ),
        ),
      ),

    FailedFetchChecklist: ({ requestId, error }) =>
      onBoard(model, board =>
        unchanged(
          withSelected(board, selected =>
            isChecklistRequest(selected, requestId)
              ? modifyFields(selected, {
                  checklist: () => ChecklistState.ChecklistFailed({ error }),
                })
              : selected,
          ),
        ),
      ),

    ClickedToggle: ({ itemId }) =>
      onBoard(model, (board, opId) =>
        onSelected(board, selected => {
          const maybeItem = Option.flatMap(
            loadedChecklistItems(selected),
            items =>
              Array.findFirst(
                showItems(items, selected.cardId, board.ops),
                item => Option.contains(item.maybeId, itemId),
              ),
          )
          return Option.match(maybeItem, {
            onNone: () => unchanged(board),
            onSome: item => {
              const cardId = selected.cardId
              const to = !item.done
              return {
                page: modifyFields(
                  withSelected(board, current =>
                    modifyFields(current, {
                      maybeItemError: () => Option.none(),
                    }),
                  ),
                  {
                    ops: ops => [
                      ...ops,
                      BoardOp.ToggleOp({
                        opId,
                        cardId,
                        itemId,
                        from: item.done,
                        to,
                      }),
                    ],
                  },
                ),
                usedIds: 1,
                commands: [ToggleItem({ opId, cardId, itemId, done: to })],
              }
            },
          })
        }),
      ),

    SucceededToggleItem: ({ opId }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'ToggleOp', (op, settled) =>
          withSelectedCard(
            modifyFields(settled, {
              columns: columns =>
                modifyConfirmedCard(columns, op.cardId, card =>
                  modifyFields(card, {
                    done: done => done + Number(op.to) - Number(op.from),
                  }),
                ),
            }),
            op.cardId,
            selected =>
              modifyChecklistItems(selected, items =>
                Array.map(items, item =>
                  item.id === op.itemId
                    ? modifyFields(item, { done: () => op.to })
                    : item,
                ),
              ),
          ),
        ),
      ),

    FailedToggleItem: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'ToggleOp', (op, settled) =>
          withSelectedCard(passToggleBaseOn(settled, op), op.cardId, selected =>
            modifyFields(selected, { maybeItemError: () => Option.some(error) }),
          ),
        ),
      ),

    UpdatedItemInput: ({ value }) =>
      onBoard(model, board =>
        unchanged(
          withSelected(board, selected =>
            modifyFields(selected, { itemInput: () => value }),
          ),
        ),
      ),

    ClickedAddItem: () =>
      onBoard(model, (board, opId) =>
        onSelected(board, selected =>
          Option.match(nonEmpty(selected.itemInput), {
            onNone: () => unchanged(board),
            onSome: text => ({
              page: modifyFields(
                withSelected(board, current =>
                  modifyFields(current, {
                    itemInput: () => '',
                    maybeItemError: () => Option.none(),
                  }),
                ),
                {
                  ops: ops => [
                    ...ops,
                    BoardOp.AddItemOp({ opId, cardId: selected.cardId, text }),
                  ],
                },
              ),
              usedIds: 1,
              commands: [AddItem({ opId, cardId: selected.cardId, text })],
            }),
          }),
        ),
      ),

    SucceededAddItem: ({ opId, item }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'AddItemOp', (op, settled) =>
          withSelectedCard(
            modifyFields(settled, {
              columns: columns =>
                modifyConfirmedCard(columns, op.cardId, card =>
                  modifyFields(card, {
                    total: total => total + 1,
                    done: done => done + Number(item.done),
                  }),
                ),
            }),
            op.cardId,
            selected => modifyChecklistItems(selected, items => [...items, item]),
          ),
        ),
      ),

    FailedAddItem: ({ opId, error }) =>
      onBoard(model, board =>
        settleOp(board, opId, 'AddItemOp', (op, settled) =>
          withSelectedCard(settled, op.cardId, selected =>
            modifyFields(selected, { maybeItemError: () => Option.some(error) }),
          ),
        ),
      ),

    SucceededFetchArchived: ({ requestId, cards }) =>
      onArchive(model, archive =>
        unchanged(
          isArchiveRequest(archive.list, requestId)
            ? modifyFields(archive, {
                list: () => ArchiveList.ArchiveLoaded({ cards }),
              })
            : archive,
        ),
      ),

    FailedFetchArchived: ({ requestId, error }) =>
      onArchive(model, archive =>
        unchanged(
          isArchiveRequest(archive.list, requestId)
            ? modifyFields(archive, {
                list: () => ArchiveList.ArchiveFailed({ error }),
              })
            : archive,
        ),
      ),

    ClickedRestore: ({ cardId }) =>
      onArchive(model, (archive, opId) =>
        Array.some(archive.restoring, restoring => restoring.cardId === cardId)
          ? unchanged(archive)
          : {
              page: modifyFields(archive, {
                restoring: restoring => [...restoring, { opId, cardId }],
                maybeRestoreError: () => Option.none(),
              }),
              usedIds: 1,
              commands: [RestoreCard({ opId, cardId })],
            },
      ),

    SucceededRestoreCard: ({ opId }) =>
      onArchive(model, archive =>
        Option.match(
          Array.findFirst(archive.restoring, restoring => restoring.opId === opId),
          {
            onNone: () => unchanged(archive),
            onSome: ({ cardId }) =>
              unchanged(
                modifyFields(archive, {
                  restoring: restoring =>
                    Array.filter(restoring, entry => entry.opId !== opId),
                  list: list =>
                    ArchiveList.match(list, {
                      ArchiveLoading: () => list,
                      ArchiveFailed: () => list,
                      ArchiveLoaded: ({ cards }) =>
                        ArchiveList.ArchiveLoaded({
                          cards: Array.filter(cards, card => card.id !== cardId),
                        }),
                    }),
                }),
              ),
          },
        ),
      ),

    FailedRestoreCard: ({ opId, error }) =>
      onArchive(model, archive =>
        Array.some(archive.restoring, restoring => restoring.opId === opId)
          ? unchanged(
              modifyFields(archive, {
                restoring: restoring =>
                  Array.filter(restoring, entry => entry.opId !== opId),
                maybeRestoreError: () => Option.some(error),
              }),
            )
          : unchanged(archive),
      ),
  })

// VIEW

type H = HtmlBuilder<Message>

const testId = (h: H, id: string) => h.DataAttribute('testid', id)

const tabsView = (page: Page, h: H): Html => {
  const isBoard = page._tag === 'BoardPage'
  return h.nav(
    [h.Class('tabs'), h.Role('tablist')],
    [
      h.button(
        [
          testId(h, 'tab-board'),
          h.Type('button'),
          h.Role('tab'),
          h.AriaSelected(isBoard),
          h.Class(isBoard ? 'tab active' : 'tab'),
          h.OnClick(Message.ClickedBoardTab()),
        ],
        ['Board'],
      ),
      h.button(
        [
          testId(h, 'tab-archive'),
          h.Type('button'),
          h.Role('tab'),
          h.AriaSelected(!isBoard),
          h.Class(isBoard ? 'tab' : 'tab active'),
          h.OnClick(Message.ClickedArchiveTab()),
        ],
        ['Archive'],
      ),
    ],
  )
}

const errorLine = (
  maybeError: Option.Option<string>,
  id: string,
  label: string,
  h: H,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p(
        [testId(h, id), h.Class('error'), h.Role('alert')],
        [`${label}: ${error}`],
      ),
  })

const moveButton = (
  cardId: number,
  direction: Direction,
  isDisabled: boolean,
  h: H,
): Html =>
  h.button(
    [
      testId(h, direction),
      h.Type('button'),
      h.Class('move'),
      h.AriaLabel(`move ${direction}`),
      h.Disabled(isDisabled),
      h.OnClick(Message.ClickedMove({ cardId, direction })),
    ],
    [direction],
  )

const cardView = (
  card: ShownCard,
  column: Column,
  index: number,
  count: number,
  isClosed: (column: Column) => boolean,
  maybeSelectedId: Option.Option<number>,
  h: H,
): Html =>
  Option.match(card.maybeId, {
    onNone: () =>
      h.keyed('li')(card.key, [h.Class('card-row pending')], [
        h.div(
          [testId(h, 'card'), h.Class('card')],
          [`${card.title} (adding…)`],
        ),
      ]),
    onSome: id =>
      h.keyed('li')(
        card.key,
        [
          h.Class(
            Option.contains(maybeSelectedId, id)
              ? 'card-row selected'
              : 'card-row',
          ),
        ],
        [
          h.button(
            [
              testId(h, 'card'),
              h.Type('button'),
              h.Class('card'),
              h.AriaPressed(
                Option.contains(maybeSelectedId, id) ? 'true' : 'false',
              ),
              h.OnClick(Message.ClickedCard({ cardId: id })),
            ],
            [`#${id} ${card.title} · ${card.done}/${card.total}`],
          ),
          h.div(
            [h.Class('moves')],
            [
              column === 'todo'
                ? h.empty
                : moveButton(id, 'left', column === 'done' ? isClosed('doing') : isClosed('todo'), h),
              column === 'done'
                ? h.empty
                : moveButton(id, 'right', column === 'todo' ? isClosed('doing') : isClosed('done'), h),
              index === 0 ? h.empty : moveButton(id, 'up', false, h),
              index === count - 1 ? h.empty : moveButton(id, 'down', false, h),
            ],
          ),
        ],
      ),
  })

const addCardView = (board: Board, h: H): Html =>
  h.div(
    [h.Class('add-card')],
    [
      h.input([
        testId(h, 'new-card'),
        h.Type('text'),
        h.AriaLabel('New card title'),
        h.Placeholder('New card'),
        h.Value(board.newCardInput),
        h.OnInput(value => Message.UpdatedNewCard({ value })),
      ]),
      h.button(
        [
          testId(h, 'add-card'),
          h.Type('button'),
          h.OnClick(Message.ClickedAddCard()),
        ],
        ['Add'],
      ),
      errorLine(board.maybeAddError, 'add-error', 'add error', h),
    ],
  )

const columnView = (
  board: Board,
  shown: ShownColumns,
  column: Column,
  h: H,
): Html => {
  const maybeSelectedId = Selection.match(board.selection, {
    NoSelection: () => Option.none<number>(),
    Selected: ({ cardId }) => Option.some(cardId),
  })
  const isClosed = (target: Column): boolean =>
    Option.isNone(shown[target]) || (target === 'doing' && isDoingFull(shown))
  const heading = Option.match(shown[column], {
    onNone: () => columnName(column),
    onSome: cards => `${columnName(column)} (${cards.length})`,
  })
  const body = ColumnState.match(board.columns[column], {
    ColumnLoading: () => h.p([h.Class('status')], ['loading']),
    ColumnFailed: ({ error }) =>
      h.div(
        [h.Class('status error')],
        [
          h.span([], [`error: ${error}`]),
          h.button(
            [
              testId(h, `retry-${column}`),
              h.Type('button'),
              h.OnClick(Message.ClickedRetry({ column })),
            ],
            ['Retry'],
          ),
        ],
      ),
    ColumnLoaded: () =>
      Option.match(shown[column], {
        onNone: () => h.empty,
        onSome: cards =>
          h.ul(
            [h.Class('cards')],
            Array.map(cards, (card, index) =>
              cardView(
                card,
                column,
                index,
                cards.length,
                isClosed,
                maybeSelectedId,
                h,
              ),
            ),
          ),
      }),
  })
  return h.section(
    [testId(h, `col-${column}`), h.Class('column')],
    [
      h.h2([testId(h, `head-${column}`)], [heading]),
      body,
      column === 'todo' ? addCardView(board, h) : h.empty,
    ],
  )
}

const itemView = (item: ShownItem, h: H): Html =>
  h.keyed('li')(item.key, [h.Class('item-row')], [
    h.span(
      [testId(h, 'item')],
      [
        Option.match(item.maybeId, {
          onNone: () => `[ ] ${item.text} (adding…)`,
          onSome: () => `${item.done ? '[x]' : '[ ]'} ${item.text}`,
        }),
      ],
    ),
    Option.match(item.maybeId, {
      onNone: () => h.empty,
      onSome: itemId =>
        h.button(
          [
            testId(h, 'toggle'),
            h.Type('button'),
            h.AriaLabel(`toggle ${item.text}`),
            h.OnClick(Message.ClickedToggle({ itemId })),
          ],
          ['toggle'],
        ),
    }),
  ])

const checklistView = (board: Board, selected: Selected, h: H): Html =>
  h.section(
    [testId(h, 'checklist'), h.Class('checklist')],
    ChecklistState.match(selected.checklist, {
      ChecklistLoading: () => [h.p([], ['loading checklist'])],
      ChecklistFailed: ({ error }) => [
        h.p([h.Class('error')], [`checklist error: ${error}`]),
      ],
      ChecklistLoaded: ({ items }) => {
        const shownItems = showItems(items, selected.cardId, board.ops)
        const doneCount = Array.filter(shownItems, item => item.done).length
        return [
          h.ul([h.Class('items')], Array.map(shownItems, item => itemView(item, h))),
          h.p(
            [testId(h, 'progress')],
            [`${doneCount}/${shownItems.length} done`],
          ),
          h.div(
            [h.Class('add-item')],
            [
              h.input([
                testId(h, 'item-input'),
                h.Type('text'),
                h.AriaLabel('New checklist item'),
                h.Placeholder('New item'),
                h.Value(selected.itemInput),
                h.OnInput(value => Message.UpdatedItemInput({ value })),
              ]),
              h.button(
                [
                  testId(h, 'add-item'),
                  h.Type('button'),
                  h.OnClick(Message.ClickedAddItem()),
                ],
                ['Add item'],
              ),
            ],
          ),
        ]
      },
    }),
  )

const detailView = (board: Board, shown: ShownColumns, h: H): Html => {
  const empty = h.aside(
    [testId(h, 'detail'), h.Class('detail')],
    [h.p([], ['select a card'])],
  )
  return Selection.match(board.selection, {
    NoSelection: () => empty,
    Selected: selected =>
      Option.match(findCard(shown, selected.cardId), {
        onNone: () => empty,
        onSome: ({ column, card }) =>
          h.aside(
            [testId(h, 'detail'), h.Class('detail')],
            [
              h.h3([], [`#${selected.cardId} ${card.title}`]),
              h.p([], [`in ${columnName(column)}`]),
              h.div(
                [h.Class('rename')],
                [
                  h.input([
                    testId(h, 'title-input'),
                    h.Type('text'),
                    h.AriaLabel('New title'),
                    h.Placeholder('New title'),
                    h.Value(selected.titleInput),
                    h.OnInput(value => Message.UpdatedTitleInput({ value })),
                  ]),
                  h.button(
                    [
                      testId(h, 'rename'),
                      h.Type('button'),
                      h.OnClick(Message.ClickedRename()),
                    ],
                    ['Rename'],
                  ),
                  h.button(
                    [
                      testId(h, 'archive'),
                      h.Type('button'),
                      h.OnClick(Message.ClickedArchive()),
                    ],
                    ['Archive'],
                  ),
                ],
              ),
              errorLine(
                selected.maybeRenameError,
                'rename-error',
                'rename error',
                h,
              ),
              checklistView(board, selected, h),
              errorLine(selected.maybeItemError, 'item-error', 'item error', h),
            ],
          ),
      }),
  })
}

const boardView = (board: Board, h: H): Html => {
  const shown = showColumns(board.columns, board.ops)
  return h.main(
    [h.Class('board-page')],
    [
      errorLine(board.maybeMoveError, 'move-error', 'move error', h),
      errorLine(board.maybeArchiveError, 'archive-error', 'archive error', h),
      h.div(
        [h.Class('board')],
        Array.map(COLUMNS, column => columnView(board, shown, column, h)),
      ),
      detailView(board, shown, h),
    ],
  )
}

const archiveView = (archive: Archive, h: H): Html =>
  h.main(
    [h.Class('archive-page')],
    [
      h.section(
        [testId(h, 'archived'), h.Class('archived')],
        ArchiveList.match(archive.list, {
          ArchiveLoading: () => [h.p([], ['loading archive'])],
          ArchiveFailed: ({ error }) => [
            h.p([h.Class('error')], [`archive error: ${error}`]),
          ],
          ArchiveLoaded: ({ cards }) => [
            h.ul(
              [h.Class('archived-list')],
              Array.map(
                Array.filter(
                  cards,
                  card =>
                    !Array.some(
                      archive.restoring,
                      restoring => restoring.cardId === card.id,
                    ),
                ),
                card =>
                  h.keyed('li')(`archived-${card.id}`, [], [
                    h.span(
                      [testId(h, 'archived-card')],
                      [`#${card.id} ${card.title}`],
                    ),
                    h.button(
                      [
                        testId(h, 'restore'),
                        h.Type('button'),
                        h.OnClick(Message.ClickedRestore({ cardId: card.id })),
                      ],
                      ['restore'],
                    ),
                  ]),
              ),
            ),
          ],
        }),
      ),
      errorLine(archive.maybeRestoreError, 'restore-error', 'restore error', h),
    ],
  )

export const view = (model: Model, h: H): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('app')],
    [
      tabsView(model.page, h),
      Page.match(model.page, {
        BoardPage: ({ board }) => boardView(board, h),
        ArchivePage: ({ archive }) => archiveView(archive, h),
      }),
    ],
  ),
})
