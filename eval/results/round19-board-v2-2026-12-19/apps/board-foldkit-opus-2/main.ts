import { Array, Effect, Option, Schema, String, pipe } from 'effect'
import { Command, Runtime, type Update } from 'foldkit'
import { Document, Html, HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import * as Api from './api.js'
import {
  ArchivedCard,
  COLUMNS,
  CachedChecklist,
  Card,
  ChecklistState,
  Column,
  ColumnState,
  Columns,
  Item,
  PendingOp,
  WIP_LIMIT,
  type ShownColumns,
  type ShownItem,
  addingCards,
  appendCard,
  baseColumns,
  cachedItems,
  columnName,
  findCard,
  mapCard,
  moveCardIn,
  nextColumn,
  removeCard,
  shownColumns,
  shownItems,
  toColumns,
  upsertChecklist,
} from './domain'
import { STYLES } from './styles'

// MODEL

const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
type Direction = typeof Direction.Type

const Tab = Schema.Literals(['board', 'archive'])
type Tab = typeof Tab.Type

const Selection = Schema.Struct({
  cardId: Schema.Number,
  checklist: ChecklistState,
  latestRequestId: Schema.Number,
  titleInput: Schema.String,
  itemInput: Schema.String,
  maybeRenameError: Schema.Option(Schema.String),
  maybeItemError: Schema.Option(Schema.String),
})
type Selection = typeof Selection.Type

const BoardPage = Schema.Struct({
  instance: Schema.Number,
  nextSeq: Schema.Number,
  columns: Columns,
  ops: Schema.Array(PendingOp),
  checklists: Schema.Array(CachedChecklist),
  maybeSelection: Schema.Option(Selection),
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
})
type BoardPage = typeof BoardPage.Type

const ArchiveList = defineTaggedUnion({
  Loading: {},
  Failed: { error: Schema.String },
  Loaded: { cards: Schema.Array(ArchivedCard) },
})
type ArchiveList = typeof ArchiveList.Type

const PendingRestore = Schema.Struct({
  opId: Schema.Number,
  cardId: Schema.Number,
})

const ArchivePage = Schema.Struct({
  instance: Schema.Number,
  nextSeq: Schema.Number,
  list: ArchiveList,
  latestRequestId: Schema.Number,
  restores: Schema.Array(PendingRestore),
  maybeRestoreError: Schema.Option(Schema.String),
})
type ArchivePage = typeof ArchivePage.Type

const Page = defineTaggedUnion({
  Board: { board: BoardPage },
  Archive: { archive: ArchivePage },
})
type Page = typeof Page.Type

export const Model = Schema.Struct({
  page: Page,
  nextInstance: Schema.Number,
})
export type Model = typeof Model.Type

// MESSAGE

export const Message = defineMessageUnion({
  ClickedTab: { tab: Tab },
  ClickedRetry: { column: Column },
  SucceededFetchCards: {
    instance: Schema.Number,
    column: Column,
    requestId: Schema.Number,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    instance: Schema.Number,
    column: Column,
    requestId: Schema.Number,
    error: Schema.String,
  },
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  SucceededMoveCard: { instance: Schema.Number, opId: Schema.Number },
  FailedMoveCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  UpdatedNewCardInput: { value: Schema.String },
  SubmittedNewCard: {},
  SucceededAddCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
  },
  FailedAddCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  ClickedCard: { cardId: Schema.Number },
  SucceededFetchChecklist: {
    instance: Schema.Number,
    cardId: Schema.Number,
    requestId: Schema.Number,
    items: Schema.Array(Item),
  },
  FailedFetchChecklist: {
    instance: Schema.Number,
    cardId: Schema.Number,
    requestId: Schema.Number,
    error: Schema.String,
  },
  UpdatedTitleInput: { value: Schema.String },
  SubmittedRename: {},
  SucceededRenameCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    title: Schema.String,
  },
  FailedRenameCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  ClickedArchive: {},
  SucceededArchiveCard: { instance: Schema.Number, opId: Schema.Number },
  FailedArchiveCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  ClickedToggle: { itemId: Schema.Number },
  SucceededToggleItem: {
    instance: Schema.Number,
    opId: Schema.Number,
    done: Schema.Boolean,
  },
  FailedToggleItem: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  UpdatedItemInput: { value: Schema.String },
  SubmittedNewItem: {},
  SucceededAddItem: {
    instance: Schema.Number,
    opId: Schema.Number,
    item: Item,
  },
  FailedAddItem: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchArchived: {
    instance: Schema.Number,
    requestId: Schema.Number,
    cards: Schema.Array(ArchivedCard),
  },
  FailedFetchArchived: {
    instance: Schema.Number,
    requestId: Schema.Number,
    error: Schema.String,
  },
  ClickedRestore: { cardId: Schema.Number },
  SucceededRestoreCard: { instance: Schema.Number, opId: Schema.Number },
  FailedRestoreCard: {
    instance: Schema.Number,
    opId: Schema.Number,
    error: Schema.String,
  },
})
export type Message = typeof Message.Type

// COMMAND

const errorText = (cause: unknown): string =>
  cause instanceof Error
    ? cause.message
    : typeof cause === 'string'
      ? cause
      : 'request failed'

const callApi = <A>(request: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: request, catch: errorText })

const FetchCards = Command.define('FetchCards', {
  args: { instance: Schema.Number, column: Column, requestId: Schema.Number },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ instance, column, requestId }) =>
    callApi(() => Api.fetchCards(column)).pipe(
      Effect.map(cards =>
        Message.SucceededFetchCards({ instance, column, requestId, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchCards({ instance, column, requestId, error }),
        ),
      ),
    ),
})

const MoveCard = Command.define('MoveCard', {
  args: {
    instance: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ instance, opId, cardId, column, index }) =>
    callApi(() => Api.moveCard(cardId, column, index)).pipe(
      Effect.as(Message.SucceededMoveCard({ instance, opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedMoveCard({ instance, opId, error })),
      ),
    ),
})

const AddCard = Command.define('AddCard', {
  args: { instance: Schema.Number, opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ instance, opId, title }) =>
    callApi(() => Api.addCard('todo', title)).pipe(
      Effect.map(added =>
        Message.SucceededAddCard({
          instance,
          opId,
          id: added.id,
          title: added.title,
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ instance, opId, error })),
      ),
    ),
})

const FetchChecklist = Command.define('FetchChecklist', {
  args: {
    instance: Schema.Number,
    cardId: Schema.Number,
    requestId: Schema.Number,
  },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ instance, cardId, requestId }) =>
    callApi(() => Api.fetchChecklist(cardId)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({ instance, cardId, requestId, items }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchChecklist({ instance, cardId, requestId, error }),
        ),
      ),
    ),
})

const RenameCard = Command.define('RenameCard', {
  args: {
    instance: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    title: Schema.String,
  },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ instance, opId, cardId, title }) =>
    callApi(() => Api.renameCard(cardId, title)).pipe(
      Effect.map(renamed =>
        Message.SucceededRenameCard({ instance, opId, title: renamed.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRenameCard({ instance, opId, error })),
      ),
    ),
})

const ArchiveCard = Command.define('ArchiveCard', {
  args: { instance: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ instance, opId, cardId }) =>
    callApi(() => Api.archiveCard(cardId)).pipe(
      Effect.as(Message.SucceededArchiveCard({ instance, opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedArchiveCard({ instance, opId, error })),
      ),
    ),
})

const ToggleItem = Command.define('ToggleItem', {
  args: {
    instance: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ instance, opId, cardId, itemId, done }) =>
    callApi(() => Api.toggleItem(cardId, itemId, done)).pipe(
      Effect.map(toggled =>
        Message.SucceededToggleItem({ instance, opId, done: toggled.done }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedToggleItem({ instance, opId, error })),
      ),
    ),
})

const AddItem = Command.define('AddItem', {
  args: {
    instance: Schema.Number,
    opId: Schema.Number,
    cardId: Schema.Number,
    text: Schema.String,
  },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ instance, opId, cardId, text }) =>
    callApi(() => Api.addItem(cardId, text)).pipe(
      Effect.map(item =>
        Message.SucceededAddItem({
          instance,
          opId,
          item: { id: item.id, text: item.text, done: item.done },
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ instance, opId, error })),
      ),
    ),
})

const FetchArchived = Command.define('FetchArchived', {
  args: { instance: Schema.Number, requestId: Schema.Number },
  messages: [Message.SucceededFetchArchived, Message.FailedFetchArchived],
  execute: ({ instance, requestId }) =>
    callApi(() => Api.fetchArchived()).pipe(
      Effect.map(cards =>
        Message.SucceededFetchArchived({ instance, requestId, cards }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchArchived({ instance, requestId, error }),
        ),
      ),
    ),
})

const RestoreCard = Command.define('RestoreCard', {
  args: { instance: Schema.Number, opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededRestoreCard, Message.FailedRestoreCard],
  execute: ({ instance, opId, cardId }) =>
    callApi(() => Api.restoreCard(cardId)).pipe(
      Effect.as(Message.SucceededRestoreCard({ instance, opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRestoreCard({ instance, opId, error })),
      ),
    ),
})

// INIT

type BoardReturn = Update.Return<BoardPage, Message>
type ArchiveReturn = Update.Return<ArchivePage, Message>
type UpdateReturn = Update.Return<Model, Message>

const loadingSlot = (latestRequestId: number) => ({
  state: ColumnState.Loading(),
  latestRequestId,
})

const initBoard = (instance: number): BoardReturn => ({
  model: {
    instance,
    nextSeq: 3,
    columns: { todo: loadingSlot(0), doing: loadingSlot(1), done: loadingSlot(2) },
    ops: [],
    checklists: [],
    maybeSelection: Option.none(),
    newCardInput: '',
    maybeMoveError: Option.none(),
    maybeAddError: Option.none(),
    maybeArchiveError: Option.none(),
  },
  commands: [
    FetchCards({ instance, column: 'todo', requestId: 0 }),
    FetchCards({ instance, column: 'doing', requestId: 1 }),
    FetchCards({ instance, column: 'done', requestId: 2 }),
  ],
})

const initArchive = (instance: number): ArchiveReturn => ({
  model: {
    instance,
    nextSeq: 1,
    list: ArchiveList.Loading(),
    latestRequestId: 0,
    restores: [],
    maybeRestoreError: Option.none(),
  },
  commands: [FetchArchived({ instance, requestId: 0 })],
})

export const init: Runtime.ApplicationInit<Model, Message> = () => {
  const boardInit = initBoard(0)
  return {
    model: { page: Page.Board({ board: boardInit.model }), nextInstance: 1 },
    commands: boardInit.commands ?? [],
  }
}

// UPDATE: PAGE PLUMBING

const withCommands = <M>(
  model: M,
  commands: Update.Return<unknown, Message>['commands'],
): Update.Return<M, Message> =>
  commands === undefined ? { model } : { model, commands }

const onBoard = (
  model: Model,
  maybeInstance: Option.Option<number>,
  f: (board: BoardPage) => BoardReturn,
): UpdateReturn =>
  Page.match(model.page, {
    Archive: () => ({ model }),
    Board: ({ board }) => {
      if (
        Option.isSome(maybeInstance) &&
        maybeInstance.value !== board.instance
      ) {
        return { model }
      }
      const boardUpdate = f(board)
      return withCommands(
        modifyFields(model, {
          page: () => Page.Board({ board: boardUpdate.model }),
        }),
        boardUpdate.commands,
      )
    },
  })

const onArchive = (
  model: Model,
  maybeInstance: Option.Option<number>,
  f: (archive: ArchivePage) => ArchiveReturn,
): UpdateReturn =>
  Page.match(model.page, {
    Board: () => ({ model }),
    Archive: ({ archive }) => {
      if (
        Option.isSome(maybeInstance) &&
        maybeInstance.value !== archive.instance
      ) {
        return { model }
      }
      const archiveUpdate = f(archive)
      return withCommands(
        modifyFields(model, {
          page: () => Page.Archive({ archive: archiveUpdate.model }),
        }),
        archiveUpdate.commands,
      )
    },
  })

// UPDATE: BOARD HELPERS

const findOp = (
  board: BoardPage,
  opId: number,
): Option.Option<PendingOp> =>
  Array.findFirst(board.ops, op => op.opId === opId)

const withoutOp = (board: BoardPage, opId: number): BoardPage =>
  modifyFields(board, {
    ops: ops => Array.filter(ops, op => op.opId !== opId),
  })

const boardShown = (board: BoardPage): ShownColumns =>
  shownColumns(board.columns, board.ops, board.checklists)

const updateBase = (
  board: BoardPage,
  f: (base: ShownColumns) => ShownColumns,
): BoardPage =>
  modifyFields(board, {
    columns: columns => toColumns(columns, f(baseColumns(columns))),
  })

const slotOf = (board: BoardPage, column: Column) => board.columns[column]

const setSlot = (
  columns: Columns,
  column: Column,
  slot: Columns[Column],
): Columns => ({
  todo: column === 'todo' ? slot : columns.todo,
  doing: column === 'doing' ? slot : columns.doing,
  done: column === 'done' ? slot : columns.done,
})

type RefetchStep = Readonly<{
  model: BoardPage
  commands: ReadonlyArray<ReturnType<typeof FetchCards>>
}>

const refetchColumns = (
  board: BoardPage,
  columns: ReadonlyArray<Column>,
): BoardReturn => {
  const start: RefetchStep = { model: board, commands: [] }
  return Array.reduce(
    Array.dedupe(columns),
    start,
    (step, column): RefetchStep => {
      const slot = slotOf(step.model, column)
      if (slot.state._tag !== 'Loaded') {
        return step
      }
      const requestId = step.model.nextSeq
      return {
        model: modifyFields(step.model, {
          nextSeq: seq => seq + 1,
          columns: columns =>
            setSlot(columns, column, { state: slot.state, latestRequestId: requestId }),
        }),
        commands: Array.append(
          step.commands,
          FetchCards({ instance: step.model.instance, column, requestId }),
        ),
      }
    },
  )
}

const columnsHoldingCard = (
  board: BoardPage,
  cardId: number,
): ReadonlyArray<Column> =>
  Option.match(findCard(baseColumns(board.columns), cardId), {
    onNone: () =>
      Option.match(findCard(boardShown(board), cardId), {
        onNone: () => COLUMNS,
        onSome: located => [located.column],
      }),
    onSome: located => [located.column],
  })

const refetchChecklist = (board: BoardPage, cardId: number): BoardReturn =>
  Option.match(board.maybeSelection, {
    onNone: () => ({ model: board }),
    onSome: selection => {
      if (
        selection.cardId !== cardId ||
        selection.checklist._tag !== 'Loaded'
      ) {
        return { model: board }
      }
      const requestId = board.nextSeq
      return {
        model: modifyFields(board, {
          nextSeq: seq => seq + 1,
          maybeSelection: () =>
            Option.some(
              modifyFields(selection, { latestRequestId: () => requestId }),
            ),
        }),
        commands: [
          FetchChecklist({ instance: board.instance, cardId, requestId }),
        ],
      }
    },
  })

const refetchCardAndChecklist = (
  board: BoardPage,
  cardId: number,
): BoardReturn => {
  const columnsRefetch = refetchColumns(board, columnsHoldingCard(board, cardId))
  const checklistRefetch = refetchChecklist(columnsRefetch.model, cardId)
  return {
    model: checklistRefetch.model,
    commands: [
      ...(columnsRefetch.commands ?? []),
      ...(checklistRefetch.commands ?? []),
    ],
  }
}

const modifySelection = (
  board: BoardPage,
  cardId: number,
  f: (selection: Selection) => Selection,
): BoardPage =>
  modifyFields(board, {
    maybeSelection: maybeSelection =>
      Option.map(maybeSelection, selection =>
        selection.cardId === cardId ? f(selection) : selection,
      ),
  })

const withOp = (board: BoardPage, f: (op: PendingOp) => BoardReturn, opId: number): BoardReturn =>
  Option.match(findOp(board, opId), {
    onNone: () => ({ model: board }),
    onSome: f,
  })

const updateCachedItems = (
  board: BoardPage,
  cardId: number,
  f: (items: ReadonlyArray<Item>) => ReadonlyArray<Item>,
): BoardPage =>
  Option.match(cachedItems(board.checklists, cardId), {
    onNone: () => board,
    onSome: items =>
      modifyFields(board, {
        checklists: checklists => upsertChecklist(checklists, cardId, f(items)),
      }),
  })

// UPDATE: BOARD

const startMove = (
  board: BoardPage,
  cardId: number,
  direction: Direction,
): BoardReturn => {
  const shown = boardShown(board)
  return Option.match(findCard(shown, cardId), {
    onNone: () => ({ model: board }),
    onSome: located => {
      const target: Option.Option<{ column: Column; index: number }> =
        direction === 'up'
          ? located.index > 0
            ? Option.some({ column: located.column, index: located.index - 1 })
            : Option.none()
          : direction === 'down'
            ? located.index <
              Option.getOrElse(shown[located.column], () => []).length - 1
              ? Option.some({ column: located.column, index: located.index + 1 })
              : Option.none()
            : pipe(
                nextColumn(located.column, direction),
                Option.flatMap(column =>
                  Option.map(shown[column], cards => ({
                    column,
                    index: cards.length,
                  })),
                ),
                Option.filter(
                  ({ column }) =>
                    column !== 'doing' ||
                    Option.getOrElse(shown.doing, () => []).length < WIP_LIMIT,
                ),
              )
      return Option.match(target, {
        onNone: () => ({ model: board }),
        onSome: ({ column, index }) => {
          const opId = board.nextSeq
          return {
            model: modifyFields(board, {
              nextSeq: seq => seq + 1,
              ops: ops =>
                Array.append(
                  ops,
                  PendingOp.Move({
                    opId,
                    cardId,
                    fromColumn: located.column,
                    column,
                    index,
                  }),
                ),
              maybeMoveError: () => Option.none(),
            }),
            commands: [
              MoveCard({ instance: board.instance, opId, cardId, column, index }),
            ],
          }
        },
      })
    },
  })
}

const settleWrite = (
  board: BoardPage,
  opId: number,
  onOp: (board: BoardPage, op: PendingOp) => BoardReturn,
): BoardReturn => withOp(board, op => onOp(withoutOp(board, opId), op), opId)

const boardUpdate = (board: BoardPage, message: Message): BoardReturn =>
  Message.match<BoardReturn>(message, {
    ClickedTab: () => ({ model: board }),
    ClickedRetry: ({ column }) => {
      const slot = slotOf(board, column)
      if (slot.state._tag === 'Loading') {
        return { model: board }
      }
      const requestId = board.nextSeq
      return {
        model: modifyFields(board, {
          nextSeq: seq => seq + 1,
          columns: columns =>
            setSlot(columns, column, {
              state: ColumnState.Loading(),
              latestRequestId: requestId,
            }),
        }),
        commands: [FetchCards({ instance: board.instance, column, requestId })],
      }
    },
    SucceededFetchCards: ({ column, requestId, cards }) => {
      const slot = slotOf(board, column)
      if (slot.latestRequestId !== requestId) {
        return { model: board }
      }
      return {
        model: modifyFields(board, {
          columns: columns =>
            setSlot(columns, column, {
              state: ColumnState.Loaded({ cards }),
              latestRequestId: requestId,
            }),
        }),
      }
    },
    FailedFetchCards: ({ column, requestId, error }) => {
      const slot = slotOf(board, column)
      if (slot.latestRequestId !== requestId || slot.state._tag === 'Loaded') {
        return { model: board }
      }
      return {
        model: modifyFields(board, {
          columns: columns =>
            setSlot(columns, column, {
              state: ColumnState.Failed({ error }),
              latestRequestId: requestId,
            }),
        }),
      }
    },
    ClickedMove: ({ cardId, direction }) => startMove(board, cardId, direction),
    SucceededMoveCard: ({ opId }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Move'
          ? refetchColumns(
              updateBase(settled, base =>
                moveCardIn(base, op.cardId, op.column, op.index),
              ),
              [op.fromColumn, op.column],
            )
          : { model: settled },
      ),
    FailedMoveCard: ({ opId, error }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Move'
          ? refetchColumns(
              modifyFields(settled, {
                maybeMoveError: () => Option.some(error),
              }),
              [op.fromColumn, op.column],
            )
          : { model: settled },
      ),
    UpdatedNewCardInput: ({ value }) => ({
      model: modifyFields(board, { newCardInput: () => value }),
    }),
    SubmittedNewCard: () => {
      const title = String.trim(board.newCardInput)
      if (String.isEmpty(title) || board.columns.todo.state._tag !== 'Loaded') {
        return { model: board }
      }
      const opId = board.nextSeq
      return {
        model: modifyFields(board, {
          nextSeq: seq => seq + 1,
          ops: ops => Array.append(ops, PendingOp.AddCard({ opId, title })),
          newCardInput: () => '',
          maybeAddError: () => Option.none(),
        }),
        commands: [AddCard({ instance: board.instance, opId, title })],
      }
    },
    SucceededAddCard: ({ opId, id, title }) =>
      settleWrite(board, opId, settled =>
        refetchColumns(
          updateBase(settled, base =>
            appendCard(base, 'todo', { id, title, done: 0, total: 0 }),
          ),
          ['todo'],
        ),
      ),
    FailedAddCard: ({ opId, error }) =>
      settleWrite(board, opId, settled =>
        refetchColumns(
          modifyFields(settled, { maybeAddError: () => Option.some(error) }),
          ['todo'],
        ),
      ),
    ClickedCard: ({ cardId }) => {
      const isAlreadySelected = Option.exists(
        board.maybeSelection,
        selection => selection.cardId === cardId,
      )
      if (isAlreadySelected || Option.isNone(findCard(boardShown(board), cardId))) {
        return { model: board }
      }
      const requestId = board.nextSeq
      return {
        model: modifyFields(board, {
          nextSeq: seq => seq + 1,
          maybeSelection: () =>
            Option.some({
              cardId,
              checklist: ChecklistState.Loading(),
              latestRequestId: requestId,
              titleInput: '',
              itemInput: '',
              maybeRenameError: Option.none(),
              maybeItemError: Option.none(),
            }),
        }),
        commands: [
          FetchChecklist({ instance: board.instance, cardId, requestId }),
        ],
      }
    },
    SucceededFetchChecklist: ({ cardId, requestId, items }) => {
      const isCurrent = Option.exists(
        board.maybeSelection,
        selection =>
          selection.cardId === cardId &&
          selection.latestRequestId === requestId,
      )
      if (!isCurrent) {
        return { model: board }
      }
      return {
        model: modifySelection(
          modifyFields(board, {
            checklists: checklists => upsertChecklist(checklists, cardId, items),
          }),
          cardId,
          selection =>
            modifyFields(selection, { checklist: () => ChecklistState.Loaded() }),
        ),
      }
    },
    FailedFetchChecklist: ({ cardId, requestId, error }) => {
      const isCurrent = Option.exists(
        board.maybeSelection,
        selection =>
          selection.cardId === cardId &&
          selection.latestRequestId === requestId &&
          selection.checklist._tag !== 'Loaded',
      )
      if (!isCurrent) {
        return { model: board }
      }
      return {
        model: modifySelection(board, cardId, selection =>
          modifyFields(selection, {
            checklist: () => ChecklistState.Failed({ error }),
          }),
        ),
      }
    },
    UpdatedTitleInput: ({ value }) => ({
      model: modifyFields(board, {
        maybeSelection: maybeSelection =>
          Option.map(maybeSelection, selection =>
            modifyFields(selection, { titleInput: () => value }),
          ),
      }),
    }),
    SubmittedRename: () =>
      Option.match(board.maybeSelection, {
        onNone: () => ({ model: board }),
        onSome: selection => {
          const title = String.trim(selection.titleInput)
          if (String.isEmpty(title)) {
            return { model: board }
          }
          const opId = board.nextSeq
          return {
            model: modifySelection(
              modifyFields(board, {
                nextSeq: seq => seq + 1,
                ops: ops =>
                  Array.append(
                    ops,
                    PendingOp.Rename({ opId, cardId: selection.cardId, title }),
                  ),
              }),
              selection.cardId,
              current =>
                modifyFields(current, { maybeRenameError: () => Option.none() }),
            ),
            commands: [
              RenameCard({
                instance: board.instance,
                opId,
                cardId: selection.cardId,
                title,
              }),
            ],
          }
        },
      }),
    SucceededRenameCard: ({ opId, title }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Rename'
          ? refetchColumns(
              updateBase(settled, base =>
                mapCard(base, op.cardId, card => ({
                  id: card.id,
                  title,
                  done: card.done,
                  total: card.total,
                })),
              ),
              columnsHoldingCard(settled, op.cardId),
            )
          : { model: settled },
      ),
    FailedRenameCard: ({ opId, error }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Rename'
          ? refetchColumns(
              modifySelection(settled, op.cardId, selection =>
                modifyFields(selection, {
                  maybeRenameError: () => Option.some(error),
                }),
              ),
              columnsHoldingCard(settled, op.cardId),
            )
          : { model: settled },
      ),
    ClickedArchive: () =>
      Option.match(board.maybeSelection, {
        onNone: () => ({ model: board }),
        onSome: selection => {
          const opId = board.nextSeq
          return {
            model: modifyFields(board, {
              nextSeq: seq => seq + 1,
              ops: ops =>
                Array.append(
                  ops,
                  PendingOp.Archive({ opId, cardId: selection.cardId }),
                ),
              maybeSelection: () => Option.none(),
              maybeArchiveError: () => Option.none(),
            }),
            commands: [
              ArchiveCard({
                instance: board.instance,
                opId,
                cardId: selection.cardId,
              }),
            ],
          }
        },
      }),
    SucceededArchiveCard: ({ opId }) =>
      settleWrite(board, opId, (settled, op) => {
        if (op._tag !== 'Archive') {
          return { model: settled }
        }
        const holding = columnsHoldingCard(settled, op.cardId)
        return refetchColumns(
          updateBase(settled, base => removeCard(base, op.cardId)),
          holding,
        )
      }),
    FailedArchiveCard: ({ opId, error }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Archive'
          ? refetchColumns(
              modifyFields(settled, {
                maybeArchiveError: () => Option.some(error),
              }),
              columnsHoldingCard(settled, op.cardId),
            )
          : { model: settled },
      ),
    ClickedToggle: ({ itemId }) =>
      Option.match(board.maybeSelection, {
        onNone: () => ({ model: board }),
        onSome: selection => {
          const maybeItem = pipe(
            shownItems(board.checklists, board.ops, selection.cardId),
            Option.flatMap(
              Array.findFirst(
                (item: ShownItem) => item._tag === 'Saved' && item.id === itemId,
              ),
            ),
          )
          if (
            selection.checklist._tag !== 'Loaded' ||
            Option.isNone(maybeItem) ||
            maybeItem.value._tag !== 'Saved'
          ) {
            return { model: board }
          }
          const done = !maybeItem.value.done
          const opId = board.nextSeq
          const cardId = selection.cardId
          return {
            model: modifySelection(
              modifyFields(board, {
                nextSeq: seq => seq + 1,
                ops: ops =>
                  Array.append(
                    ops,
                    PendingOp.Toggle({ opId, cardId, itemId, done }),
                  ),
              }),
              cardId,
              current =>
                modifyFields(current, { maybeItemError: () => Option.none() }),
            ),
            commands: [
              ToggleItem({ instance: board.instance, opId, cardId, itemId, done }),
            ],
          }
        },
      }),
    SucceededToggleItem: ({ opId, done }) =>
      settleWrite(board, opId, (settled, op) => {
        if (op._tag !== 'Toggle') {
          return { model: settled }
        }
        const wasDone = pipe(
          cachedItems(settled.checklists, op.cardId),
          Option.flatMap(Array.findFirst(item => item.id === op.itemId)),
          Option.map(item => item.done),
        )
        const doneDelta = Option.match(wasDone, {
          onNone: () => 0,
          onSome: previous => (done ? 1 : 0) - (previous ? 1 : 0),
        })
        const withBase = updateBase(
          updateCachedItems(settled, op.cardId, items =>
            Array.map(items, item =>
              item.id === op.itemId
                ? { id: item.id, text: item.text, done }
                : item,
            ),
          ),
          base =>
            mapCard(base, op.cardId, card => ({
              id: card.id,
              title: card.title,
              done: card.done + doneDelta,
              total: card.total,
            })),
        )
        return refetchCardAndChecklist(withBase, op.cardId)
      }),
    FailedToggleItem: ({ opId, error }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'Toggle'
          ? refetchCardAndChecklist(
              modifySelection(settled, op.cardId, selection =>
                modifyFields(selection, {
                  maybeItemError: () => Option.some(error),
                }),
              ),
              op.cardId,
            )
          : { model: settled },
      ),
    UpdatedItemInput: ({ value }) => ({
      model: modifyFields(board, {
        maybeSelection: maybeSelection =>
          Option.map(maybeSelection, selection =>
            modifyFields(selection, { itemInput: () => value }),
          ),
      }),
    }),
    SubmittedNewItem: () =>
      Option.match(board.maybeSelection, {
        onNone: () => ({ model: board }),
        onSome: selection => {
          const text = String.trim(selection.itemInput)
          if (String.isEmpty(text) || selection.checklist._tag !== 'Loaded') {
            return { model: board }
          }
          const opId = board.nextSeq
          const cardId = selection.cardId
          return {
            model: modifySelection(
              modifyFields(board, {
                nextSeq: seq => seq + 1,
                ops: ops =>
                  Array.append(ops, PendingOp.AddItem({ opId, cardId, text })),
              }),
              cardId,
              current =>
                modifyFields(current, {
                  itemInput: () => '',
                  maybeItemError: () => Option.none(),
                }),
            ),
            commands: [
              AddItem({ instance: board.instance, opId, cardId, text }),
            ],
          }
        },
      }),
    SucceededAddItem: ({ opId, item }) =>
      settleWrite(board, opId, (settled, op) => {
        if (op._tag !== 'AddItem') {
          return { model: settled }
        }
        const isKnown = pipe(
          cachedItems(settled.checklists, op.cardId),
          Option.exists(Array.some(cached => cached.id === item.id)),
        )
        const withBase = isKnown
          ? settled
          : updateBase(
              updateCachedItems(settled, op.cardId, items =>
                Array.append(items, item),
              ),
              base =>
                mapCard(base, op.cardId, card => ({
                  id: card.id,
                  title: card.title,
                  done: card.done + (item.done ? 1 : 0),
                  total: card.total + 1,
                })),
            )
        return refetchCardAndChecklist(withBase, op.cardId)
      }),
    FailedAddItem: ({ opId, error }) =>
      settleWrite(board, opId, (settled, op) =>
        op._tag === 'AddItem'
          ? refetchCardAndChecklist(
              modifySelection(settled, op.cardId, selection =>
                modifyFields(selection, {
                  maybeItemError: () => Option.some(error),
                }),
              ),
              op.cardId,
            )
          : { model: settled },
      ),
    SucceededFetchArchived: () => ({ model: board }),
    FailedFetchArchived: () => ({ model: board }),
    ClickedRestore: () => ({ model: board }),
    SucceededRestoreCard: () => ({ model: board }),
    FailedRestoreCard: () => ({ model: board }),
  })

// UPDATE: ARCHIVE

const refetchArchive = (archive: ArchivePage): ArchiveReturn => {
  if (archive.list._tag !== 'Loaded') {
    return { model: archive }
  }
  const requestId = archive.nextSeq
  return {
    model: modifyFields(archive, {
      nextSeq: seq => seq + 1,
      latestRequestId: () => requestId,
    }),
    commands: [FetchArchived({ instance: archive.instance, requestId })],
  }
}

const archiveUpdate = (archive: ArchivePage, message: Message): ArchiveReturn => {
  const unchanged = (): ArchiveReturn => ({ model: archive })
  return Message.match<ArchiveReturn>(message, {
      ClickedTab: unchanged,
      ClickedRetry: unchanged,
      SucceededFetchCards: unchanged,
      FailedFetchCards: unchanged,
      ClickedMove: unchanged,
      SucceededMoveCard: unchanged,
      FailedMoveCard: unchanged,
      UpdatedNewCardInput: unchanged,
      SubmittedNewCard: unchanged,
      SucceededAddCard: unchanged,
      FailedAddCard: unchanged,
      ClickedCard: unchanged,
      SucceededFetchChecklist: unchanged,
      FailedFetchChecklist: unchanged,
      UpdatedTitleInput: unchanged,
      SubmittedRename: unchanged,
      SucceededRenameCard: unchanged,
      FailedRenameCard: unchanged,
      ClickedArchive: unchanged,
      SucceededArchiveCard: unchanged,
      FailedArchiveCard: unchanged,
      ClickedToggle: unchanged,
      SucceededToggleItem: unchanged,
      FailedToggleItem: unchanged,
      UpdatedItemInput: unchanged,
      SubmittedNewItem: unchanged,
      SucceededAddItem: unchanged,
      FailedAddItem: unchanged,
      SucceededFetchArchived: ({ requestId, cards }) =>
        requestId === archive.latestRequestId
          ? {
              model: modifyFields(archive, {
                list: () => ArchiveList.Loaded({ cards }),
              }),
            }
          : { model: archive },
      FailedFetchArchived: ({ requestId, error }) =>
        requestId === archive.latestRequestId &&
        archive.list._tag !== 'Loaded'
          ? {
              model: modifyFields(archive, {
                list: () => ArchiveList.Failed({ error }),
              }),
            }
          : { model: archive },
      ClickedRestore: ({ cardId }) => {
        const isShown =
          archive.list._tag === 'Loaded' &&
          Array.some(archive.list.cards, card => card.id === cardId) &&
          !Array.some(archive.restores, restore => restore.cardId === cardId)
        if (!isShown) {
          return { model: archive }
        }
        const opId = archive.nextSeq
        return {
          model: modifyFields(archive, {
            nextSeq: seq => seq + 1,
            restores: restores => Array.append(restores, { opId, cardId }),
            maybeRestoreError: () => Option.none(),
          }),
          commands: [RestoreCard({ instance: archive.instance, opId, cardId })],
        }
      },
      SucceededRestoreCard: ({ opId }) =>
        Option.match(
          Array.findFirst(archive.restores, restore => restore.opId === opId),
          {
            onNone: () => ({ model: archive }),
            onSome: restore =>
              refetchArchive(
                modifyFields(archive, {
                  restores: restores =>
                    Array.filter(restores, pending => pending.opId !== opId),
                  list: list =>
                    list._tag === 'Loaded'
                      ? ArchiveList.Loaded({
                          cards: Array.filter(
                            list.cards,
                            card => card.id !== restore.cardId,
                          ),
                        })
                      : list,
                }),
              ),
          },
        ),
      FailedRestoreCard: ({ opId, error }) =>
        Array.some(archive.restores, restore => restore.opId === opId)
          ? refetchArchive(
              modifyFields(archive, {
                restores: restores =>
                  Array.filter(restores, pending => pending.opId !== opId),
                maybeRestoreError: () => Option.some(error),
              }),
            )
          : { model: archive },
  })
}

// UPDATE

const instanceOf = (message: Message): Option.Option<number> =>
  'instance' in message ? Option.some(message.instance) : Option.none()

const openTab = (model: Model, tab: Tab): UpdateReturn => {
  const isOpen =
    (tab === 'board' && model.page._tag === 'Board') ||
    (tab === 'archive' && model.page._tag === 'Archive')
  if (isOpen) {
    return { model }
  }
  const instance = model.nextInstance
  if (tab === 'board') {
    const boardInit = initBoard(instance)
    return withCommands(
      {
        page: Page.Board({ board: boardInit.model }),
        nextInstance: instance + 1,
      },
      boardInit.commands,
    )
  }
  const archiveInit = initArchive(instance)
  return withCommands(
    {
      page: Page.Archive({ archive: archiveInit.model }),
      nextInstance: instance + 1,
    },
    archiveInit.commands,
  )
}

export const update = (model: Model, message: Message): UpdateReturn => {
  if (message._tag === 'ClickedTab') {
    return openTab(model, message.tab)
  }
  const maybeInstance = instanceOf(message)
  return Page.match(model.page, {
    Board: () =>
      onBoard(model, maybeInstance, board => boardUpdate(board, message)),
    Archive: () =>
      onArchive(model, maybeInstance, archive =>
        archiveUpdate(archive, message),
      ),
  })
}

// VIEW

const cardText = (card: Card): string =>
  `#${card.id} ${card.title} · ${card.done}/${card.total}`

const moveButton = (
  direction: Direction,
  cardId: number,
  label: string,
  isDisabled: boolean,
  h: HtmlBuilder<Message>,
): Html =>
  h.button(
    [
      h.Type('button'),
      h.Class('move'),
      h.DataAttribute('testid', direction),
      h.AriaLabel(`Move ${direction}`),
      h.Disabled(isDisabled),
      h.OnClick(Message.ClickedMove({ cardId, direction })),
    ],
    [label],
  )

const cardRow = (
  column: Column,
  card: Card,
  index: number,
  count: number,
  shown: ShownColumns,
  maybeSelectedId: Option.Option<number>,
  h: HtmlBuilder<Message>,
): Html => {
  const isDoingFull =
    Option.getOrElse(shown.doing, () => []).length >= WIP_LIMIT
  const isTargetLoaded = (direction: 'left' | 'right') =>
    pipe(
      nextColumn(column, direction),
      Option.exists(target => Option.isSome(shown[target])),
    )
  const isSelected = Option.exists(maybeSelectedId, id => id === card.id)
  return h.keyed('li')(
    `card-${card.id}`,
    [h.Class(isSelected ? 'row selected' : 'row')],
    [
      h.button(
        [
          h.Type('button'),
          h.Class('card'),
          h.DataAttribute('testid', 'card'),
          h.AriaPressed(isSelected ? 'true' : 'false'),
          h.OnClick(Message.ClickedCard({ cardId: card.id })),
        ],
        [cardText(card)],
      ),
      h.div(
        [h.Class('moves')],
        [
          column === 'todo'
            ? h.empty
            : moveButton(
                'left',
                card.id,
                '←',
                (column === 'done' && isDoingFull) || !isTargetLoaded('left'),
                h,
              ),
          index === 0 ? h.empty : moveButton('up', card.id, '↑', false, h),
          index === count - 1
            ? h.empty
            : moveButton('down', card.id, '↓', false, h),
          column === 'done'
            ? h.empty
            : moveButton(
                'right',
                card.id,
                '→',
                (column === 'todo' && isDoingFull) || !isTargetLoaded('right'),
                h,
              ),
        ],
      ),
    ],
  )
}

const newCardForm = (board: BoardPage, h: HtmlBuilder<Message>): Html =>
  h.form(
    [h.Class('inline-form'), h.OnSubmit(Message.SubmittedNewCard())],
    [
      h.input([
        h.Type('text'),
        h.DataAttribute('testid', 'new-card'),
        h.AriaLabel('New card title'),
        h.Placeholder('New card'),
        h.Value(board.newCardInput),
        h.OnInput(value => Message.UpdatedNewCardInput({ value })),
      ]),
      h.button(
        [
          h.Type('submit'),
          h.DataAttribute('testid', 'add-card'),
          h.Disabled(board.columns.todo.state._tag !== 'Loaded'),
        ],
        ['Add'],
      ),
    ],
  )

const columnView = (
  board: BoardPage,
  column: Column,
  shown: ShownColumns,
  h: HtmlBuilder<Message>,
): Html => {
  const adding = column === 'todo' ? addingCards(board.ops) : []
  const maybeSelectedId = Option.map(
    board.maybeSelection,
    selection => selection.cardId,
  )
  const heading = Option.match(shown[column], {
    onNone: () => columnName(column),
    onSome: cards =>
      `${columnName(column)} (${cards.length + adding.length})`,
  })
  const body = ColumnState.match(board.columns[column].state, {
    Loading: () => h.p([h.Class('status')], ['loading']),
    Failed: ({ error }) =>
      h.div(
        [h.Class('status error')],
        [
          h.span([], [`error: ${error}`]),
          h.button(
            [
              h.Type('button'),
              h.DataAttribute('testid', `retry-${column}`),
              h.OnClick(Message.ClickedRetry({ column })),
            ],
            ['Retry'],
          ),
        ],
      ),
    Loaded: () => {
      const cards = Option.getOrElse(shown[column], (): ReadonlyArray<Card> => [])
      return h.ul(
        [h.Class('cards')],
        [
          ...Array.map(cards, (card, index) =>
            cardRow(column, card, index, cards.length, shown, maybeSelectedId, h),
          ),
          ...Array.map(adding, addingCard =>
            h.keyed('li')(
              `adding-${addingCard.opId}`,
              [h.Class('row pending')],
              [
                h.span(
                  [h.Class('card'), h.DataAttribute('testid', 'card')],
                  [`${addingCard.title} (adding…)`],
                ),
              ],
            ),
          ),
        ],
      )
    },
  })
  return h.section(
    [h.Class('column'), h.DataAttribute('testid', `col-${column}`)],
    [
      h.h2([h.DataAttribute('testid', `head-${column}`)], [heading]),
      body,
      column === 'todo' ? newCardForm(board, h) : h.empty,
    ],
  )
}

const errorLine = (
  testId: string,
  prefix: string,
  maybeError: Option.Option<string>,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p(
        [h.Class('error'), h.DataAttribute('testid', testId), h.Role('alert')],
        [`${prefix}: ${error}`],
      ),
  })

const itemRow = (item: ShownItem, h: HtmlBuilder<Message>): Html =>
  item._tag === 'Saved'
    ? h.keyed('li')(
        `item-${item.id}`,
        [h.Class('row')],
        [
          h.span(
            [h.DataAttribute('testid', 'item')],
            [`${item.done ? '[x]' : '[ ]'} ${item.text}`],
          ),
          h.button(
            [
              h.Type('button'),
              h.DataAttribute('testid', 'toggle'),
              h.AriaLabel(`Toggle ${item.text}`),
              h.OnClick(Message.ClickedToggle({ itemId: item.id })),
            ],
            [item.done ? 'Undo' : 'Done'],
          ),
        ],
      )
    : h.keyed('li')(
        `adding-item-${item.opId}`,
        [h.Class('row pending')],
        [
          h.span(
            [h.DataAttribute('testid', 'item')],
            [`[ ] ${item.text} (adding…)`],
          ),
        ],
      )

const checklistView = (
  board: BoardPage,
  selection: Selection,
  h: HtmlBuilder<Message>,
): Html =>
  h.section(
    [h.Class('checklist'), h.DataAttribute('testid', 'checklist')],
    [
      ChecklistState.match(selection.checklist, {
        Loading: () => h.p([h.Class('status')], ['loading checklist']),
        Failed: ({ error }) =>
          h.p([h.Class('status error')], [`checklist error: ${error}`]),
        Loaded: () => {
          const items = Option.getOrElse(
            shownItems(board.checklists, board.ops, selection.cardId),
            (): ReadonlyArray<ShownItem> => [],
          )
          const doneCount = Array.reduce(items, 0, (count, item) =>
            item._tag === 'Saved' && item.done ? count + 1 : count,
          )
          return h.div(
            [],
            [
              h.ul([h.Class('items')], Array.map(items, item => itemRow(item, h))),
              h.p(
                [h.DataAttribute('testid', 'progress')],
                [`${doneCount}/${items.length} done`],
              ),
              h.form(
                [h.Class('inline-form'), h.OnSubmit(Message.SubmittedNewItem())],
                [
                  h.input([
                    h.Type('text'),
                    h.DataAttribute('testid', 'item-input'),
                    h.AriaLabel('New checklist item'),
                    h.Placeholder('New item'),
                    h.Value(selection.itemInput),
                    h.OnInput(value => Message.UpdatedItemInput({ value })),
                  ]),
                  h.button(
                    [h.Type('submit'), h.DataAttribute('testid', 'add-item')],
                    ['Add item'],
                  ),
                ],
              ),
            ],
          )
        },
      }),
    ],
  )

const detailView = (
  board: BoardPage,
  shown: ShownColumns,
  h: HtmlBuilder<Message>,
): Html => {
  const empty = h.p([h.Class('status')], ['select a card'])
  return h.aside(
    [h.Class('detail'), h.DataAttribute('testid', 'detail')],
    [
      Option.match(board.maybeSelection, {
        onNone: () => empty,
        onSome: selection =>
          Option.match(findCard(shown, selection.cardId), {
            onNone: () => empty,
            onSome: located =>
              h.div(
                [],
                [
                  h.h2([], [`#${located.card.id} ${located.card.title}`]),
                  h.p([h.Class('where')], [`in ${columnName(located.column)}`]),
                  h.form(
                    [h.Class('inline-form'), h.OnSubmit(Message.SubmittedRename())],
                    [
                      h.input([
                        h.Type('text'),
                        h.DataAttribute('testid', 'title-input'),
                        h.AriaLabel('New title'),
                        h.Placeholder('New title'),
                        h.Value(selection.titleInput),
                        h.OnInput(value => Message.UpdatedTitleInput({ value })),
                      ]),
                      h.button(
                        [h.Type('submit'), h.DataAttribute('testid', 'rename')],
                        ['Rename'],
                      ),
                    ],
                  ),
                  errorLine('rename-error', 'rename error', selection.maybeRenameError, h),
                  h.button(
                    [
                      h.Type('button'),
                      h.DataAttribute('testid', 'archive'),
                      h.OnClick(Message.ClickedArchive()),
                    ],
                    ['Archive'],
                  ),
                  checklistView(board, selection, h),
                  errorLine('item-error', 'item error', selection.maybeItemError, h),
                ],
              ),
          }),
      }),
    ],
  )
}

const boardView = (board: BoardPage, h: HtmlBuilder<Message>): Html => {
  const shown = boardShown(board)
  return h.div(
    [h.Class('board-page')],
    [
      errorLine('move-error', 'move error', board.maybeMoveError, h),
      errorLine('add-error', 'add error', board.maybeAddError, h),
      errorLine('archive-error', 'archive error', board.maybeArchiveError, h),
      h.div(
        [h.Class('board')],
        [
          h.div(
            [h.Class('columns')],
            Array.map(COLUMNS, column => columnView(board, column, shown, h)),
          ),
          detailView(board, shown, h),
        ],
      ),
    ],
  )
}

const archiveView = (archive: ArchivePage, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('archive-page')],
    [
      h.h2([], ['Archive']),
      errorLine('restore-error', 'restore error', archive.maybeRestoreError, h),
      h.div(
        [h.DataAttribute('testid', 'archived')],
        [
          ArchiveList.match(archive.list, {
            Loading: () => h.p([h.Class('status')], ['loading archive']),
            Failed: ({ error }) =>
              h.p([h.Class('status error')], [`archive error: ${error}`]),
            Loaded: ({ cards }) =>
              h.ul(
                [h.Class('cards')],
                pipe(
                  cards,
                  Array.filter(
                    card =>
                      !Array.some(
                        archive.restores,
                        restore => restore.cardId === card.id,
                      ),
                  ),
                  Array.map(card =>
                    h.keyed('li')(
                      `archived-${card.id}`,
                      [h.Class('row')],
                      [
                        h.span(
                          [h.Class('card'), h.DataAttribute('testid', 'archived-card')],
                          [`#${card.id} ${card.title}`],
                        ),
                        h.button(
                          [
                            h.Type('button'),
                            h.DataAttribute('testid', 'restore'),
                            h.OnClick(Message.ClickedRestore({ cardId: card.id })),
                          ],
                          ['Restore'],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          }),
        ],
      ),
    ],
  )

const tabButton = (
  tab: Tab,
  label: string,
  isOpen: boolean,
  h: HtmlBuilder<Message>,
): Html =>
  h.button(
    [
      h.Type('button'),
      h.Class(isOpen ? 'tab open' : 'tab'),
      h.Role('tab'),
      h.AriaSelected(isOpen),
      h.DataAttribute('testid', `tab-${tab}`),
      h.OnClick(Message.ClickedTab({ tab })),
    ],
    [label],
  )

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('app')],
    [
      h.style([], [STYLES]),
      h.nav(
        [h.Class('tabs'), h.Role('tablist')],
        [
          tabButton('board', 'Board', model.page._tag === 'Board', h),
          tabButton('archive', 'Archive', model.page._tag === 'Archive', h),
        ],
      ),
      Page.match(model.page, {
        Board: ({ board }) => boardView(board, h),
        Archive: ({ archive }) => archiveView(archive, h),
      }),
    ],
  ),
})
