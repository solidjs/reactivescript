import { Array, Option, Schema, pipe } from 'effect'
import { Runtime, type Update } from 'foldkit'
import { Document, Html, HtmlBuilder } from 'foldkit/html'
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
  ArchiveState,
  type ArchivedCard,
  COLUMNS,
  type Card,
  ChecklistState,
  type Column,
  ColumnSlot,
  ColumnState,
  type Columns,
  type Item,
  MOVE_DIRECTIONS,
  MoveAvailability,
  type MoveDirection,
  PendingRestore,
  PendingWrite,
  ShownCard,
  ShownItem,
  columnName,
  confirmedColumns,
  findShownCard,
  hasCardId,
  locate,
  mapColumns,
  moveAvailability,
  moveWithin,
  shownColumns,
  shownItems,
} from './domain'
import { Message } from './message'

export { Message }

// MODEL

export const Selection = defineTaggedUnion({
  NothingSelected: {},
  CardSelected: {
    cardId: Schema.Number,
    titleInput: Schema.String,
    itemInput: Schema.String,
    checklist: ChecklistState,
    checklistRequestId: Schema.Number,
    maybeRenameError: Schema.Option(Schema.String),
    maybeItemError: Schema.Option(Schema.String),
  },
})
export type Selection = typeof Selection.Type
type CardSelected = typeof Selection.CardSelected.Type

export const BoardColumns = Schema.Struct({
  todo: ColumnSlot,
  doing: ColumnSlot,
  done: ColumnSlot,
})
export type BoardColumns = typeof BoardColumns.Type

export const BoardPage = Schema.Struct({
  columns: BoardColumns,
  writes: Schema.Array(PendingWrite),
  selection: Selection,
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
})
export type BoardPage = typeof BoardPage.Type

export const ArchivePage = Schema.Struct({
  archive: ArchiveState,
  latestRequestId: Schema.Number,
  restores: Schema.Array(PendingRestore),
  maybeRestoreError: Schema.Option(Schema.String),
})
export type ArchivePage = typeof ArchivePage.Type

export const Page = defineTaggedUnion({
  BoardTab: { board: BoardPage },
  ArchiveTab: { archive: ArchivePage },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  page: Page,
  nextId: Schema.Number,
})
export type Model = typeof Model.Type

type UpdateReturn = Update.Return<Model, Message>
type Commands = Update.Commands<Message>

type BoardStep = Readonly<{
  board: BoardPage
  nextId: number
  commands: Commands
}>

type ArchiveStep = Readonly<{
  archive: ArchivePage
  nextId: number
  commands: Commands
}>

// PAGE STARTS

const startBoard = (nextId: number): BoardStep => {
  const slot = (offset: number): ColumnSlot => ({
    state: ColumnState.ColumnLoading(),
    latestRequestId: nextId + offset,
  })
  return {
    board: {
      columns: { todo: slot(0), doing: slot(1), done: slot(2) },
      writes: [],
      selection: Selection.NothingSelected(),
      newCardInput: '',
      maybeMoveError: Option.none(),
      maybeAddError: Option.none(),
      maybeArchiveError: Option.none(),
    },
    nextId: nextId + COLUMNS.length,
    commands: Array.map(COLUMNS, (column, offset) =>
      FetchCards({ column, requestId: nextId + offset }),
    ),
  }
}

const startArchive = (nextId: number): ArchiveStep => ({
  archive: {
    archive: ArchiveState.ArchiveLoading(),
    latestRequestId: nextId,
    restores: [],
    maybeRestoreError: Option.none(),
  },
  nextId: nextId + 1,
  commands: [FetchArchived({ requestId: nextId })],
})

const boardModel = (step: BoardStep): Model => ({
  page: Page.BoardTab({ board: step.board }),
  nextId: step.nextId,
})

const archiveModel = (step: ArchiveStep): Model => ({
  page: Page.ArchiveTab({ archive: step.archive }),
  nextId: step.nextId,
})

// BOARD HELPERS

const unchanged = (board: BoardPage, nextId: number): BoardStep => ({
  board,
  nextId,
  commands: [],
})

const onBoard = (
  model: Model,
  step: (board: BoardPage, nextId: number) => BoardStep,
): UpdateReturn =>
  Page.match(model.page, {
    BoardTab: ({ board }) => {
      const boardStep = step(board, model.nextId)
      return { model: boardModel(boardStep), commands: boardStep.commands }
    },
    ArchiveTab: () => ({ model }),
  })

const onArchive = (
  model: Model,
  step: (archive: ArchivePage, nextId: number) => ArchiveStep,
): UpdateReturn =>
  Page.match(model.page, {
    BoardTab: () => ({ model }),
    ArchiveTab: ({ archive }) => {
      const archiveStep = step(archive, model.nextId)
      return { model: archiveModel(archiveStep), commands: archiveStep.commands }
    },
  })

const withSlot = (
  columns: BoardColumns,
  column: Column,
  f: (slot: ColumnSlot) => ColumnSlot,
): BoardColumns => ({ ...columns, [column]: f(columns[column]) })

const withConfirmed = (
  columns: BoardColumns,
  confirmed: Columns<Card>,
): BoardColumns =>
  Array.reduce(COLUMNS, columns, (current, column) =>
    withSlot(current, column, slot =>
      ColumnState.match(slot.state, {
        ColumnLoading: () => slot,
        ColumnFailed: () => slot,
        ColumnLoaded: () =>
          Option.match(confirmed[column], {
            onNone: () => slot,
            onSome: cards => ({
              ...slot,
              state: ColumnState.ColumnLoaded({ cards }),
            }),
          }),
      }),
    ),
  )

const modifyConfirmed = (
  board: BoardPage,
  f: (confirmed: Columns<Card>) => Columns<Card>,
): BoardPage =>
  modifyFields(board, {
    columns: columns => withConfirmed(columns, f(confirmedColumns(columns))),
  })

const modifyConfirmedCard = (
  board: BoardPage,
  cardId: number,
  f: (card: Card) => Card,
): BoardPage =>
  modifyConfirmed(board, confirmed =>
    mapColumns(confirmed, cards =>
      Array.map(cards, card => (card.id === cardId ? f(card) : card)),
    ),
  )

const confirmedColumnOf = (
  board: BoardPage,
  cardId: number,
): Option.Option<Column> =>
  Option.map(
    locate(confirmedColumns(board.columns), hasCardId(cardId)),
    location => location.column,
  )

const refreshColumns = (
  board: BoardPage,
  nextId: number,
  columns: ReadonlyArray<Column>,
): BoardStep =>
  Array.reduce(
    Array.dedupe(columns),
    unchanged(board, nextId),
    (step, column) =>
      ColumnState.match(step.board.columns[column].state, {
        ColumnLoading: () => step,
        ColumnFailed: () => step,
        ColumnLoaded: () => ({
          board: modifyFields(step.board, {
            columns: current =>
              withSlot(current, column, slot => ({
                ...slot,
                latestRequestId: step.nextId,
              })),
          }),
          nextId: step.nextId + 1,
          commands: Array.append(
            step.commands,
            FetchCards({ column, requestId: step.nextId }),
          ),
        }),
      }),
  )

const refreshChecklist = (step: BoardStep, cardId: number): BoardStep =>
  Selection.match(step.board.selection, {
    NothingSelected: () => step,
    CardSelected: selected =>
      selected.cardId === cardId &&
      selected.checklist._tag === 'ChecklistLoaded'
        ? {
            board: modifyFields(step.board, {
              selection: () =>
                Selection.CardSelected({
                  ...selected,
                  checklistRequestId: step.nextId,
                }),
            }),
            nextId: step.nextId + 1,
            commands: Array.append(
              step.commands,
              FetchChecklist({ cardId, requestId: step.nextId }),
            ),
          }
        : step,
  })

const findWrite = <Tag extends PendingWrite['_tag']>(
  board: BoardPage,
  opId: number,
  tag: Tag,
): Option.Option<Extract<PendingWrite, { _tag: Tag }>> =>
  Array.findFirst(
    board.writes,
    (write): write is Extract<PendingWrite, { _tag: Tag }> =>
      write._tag === tag && write.opId === opId,
  )

const withoutWrite = (board: BoardPage, opId: number): BoardPage =>
  modifyFields(board, {
    writes: writes => Array.filter(writes, write => write.opId !== opId),
  })

const settleWrite = <Tag extends PendingWrite['_tag']>(
  board: BoardPage,
  nextId: number,
  opId: number,
  tag: Tag,
  settle: (
    write: Extract<PendingWrite, { _tag: Tag }>,
    boardWithoutWrite: BoardPage,
  ) => BoardStep,
): BoardStep =>
  Option.match(findWrite(board, opId, tag), {
    onNone: () => unchanged(board, nextId),
    onSome: write => settle(write, withoutWrite(board, opId)),
  })

const modifySelected = (
  board: BoardPage,
  f: (selected: CardSelected) => Selection,
): BoardPage =>
  modifyFields(board, {
    selection: selection =>
      Selection.match(selection, {
        NothingSelected: () => selection,
        CardSelected: f,
      }),
  })

const modifySelectedCard = (
  board: BoardPage,
  cardId: number,
  f: (selected: CardSelected) => Selection,
): BoardPage =>
  modifySelected(board, selected =>
    selected.cardId === cardId ? f(selected) : selected,
  )

const modifyLoadedItems = (
  selected: CardSelected,
  f: (items: ReadonlyArray<Item>) => ReadonlyArray<Item>,
): Selection =>
  Selection.CardSelected({
    ...selected,
    checklist: ChecklistState.match(selected.checklist, {
      ChecklistLoading: () => selected.checklist,
      ChecklistFailed: () => selected.checklist,
      ChecklistLoaded: ({ items }) =>
        ChecklistState.ChecklistLoaded({ items: f(items) }),
    }),
  })

const selectedCard = (
  board: BoardPage,
): Option.Option<Readonly<{ selected: CardSelected; card: Card }>> =>
  Selection.match(board.selection, {
    NothingSelected: () => Option.none(),
    CardSelected: selected =>
      Option.map(
        findShownCard(shownColumns(board.columns, board.writes), selected.cardId),
        ({ card }) => ({ selected, card }),
      ),
  })

const loadedItems = (
  selected: CardSelected,
): Option.Option<ReadonlyArray<Item>> =>
  ChecklistState.match(selected.checklist, {
    ChecklistLoading: () => Option.none(),
    ChecklistFailed: () => Option.none(),
    ChecklistLoaded: ({ items }) => Option.some(items),
  })

const addWrite = (board: BoardPage, write: PendingWrite): BoardPage =>
  modifyFields(board, { writes: writes => Array.append(writes, write) })

// BOARD UPDATE

const moveCard = (
  board: BoardPage,
  nextId: number,
  cardId: number,
  direction: MoveDirection,
): BoardStep => {
  const shown = shownColumns(board.columns, board.writes)
  return pipe(
    findShownCard(shown, cardId),
    Option.flatMap(({ location }) =>
      MoveAvailability.match(moveAvailability(shown, location, direction), {
        MoveHidden: () => Option.none(),
        MoveBlocked: () => Option.none(),
        MoveAvailable: target => Option.some(target),
      }),
    ),
    Option.match({
      onNone: () => unchanged(board, nextId),
      onSome: ({ column, index }) => ({
        board: modifyFields(
          addWrite(
            board,
            PendingWrite.PendingMove({ opId: nextId, cardId, column, index }),
          ),
          { maybeMoveError: () => Option.none() },
        ),
        nextId: nextId + 1,
        commands: [MoveCard({ opId: nextId, cardId, column, index })],
      }),
    }),
  )
}

const selectCard = (
  board: BoardPage,
  nextId: number,
  cardId: number,
): BoardStep => {
  const isAlreadySelected = Selection.match(board.selection, {
    NothingSelected: () => false,
    CardSelected: selected => selected.cardId === cardId,
  })
  const isShown = Option.isSome(
    findShownCard(shownColumns(board.columns, board.writes), cardId),
  )
  if (isAlreadySelected || !isShown) {
    return unchanged(board, nextId)
  }
  return {
    board: modifyFields(board, {
      selection: () =>
        Selection.CardSelected({
          cardId,
          titleInput: '',
          itemInput: '',
          checklist: ChecklistState.ChecklistLoading(),
          checklistRequestId: nextId,
          maybeRenameError: Option.none(),
          maybeItemError: Option.none(),
        }),
    }),
    nextId: nextId + 1,
    commands: [FetchChecklist({ cardId, requestId: nextId })],
  }
}

const submitNewCard = (board: BoardPage, nextId: number): BoardStep => {
  const title = board.newCardInput.trim()
  if (title === '') {
    return unchanged(board, nextId)
  }
  return {
    board: modifyFields(
      addWrite(board, PendingWrite.PendingAdd({ opId: nextId, title })),
      {
        newCardInput: () => '',
        maybeAddError: () => Option.none(),
      },
    ),
    nextId: nextId + 1,
    commands: [AddCard({ opId: nextId, title })],
  }
}

const submitRename = (board: BoardPage, nextId: number): BoardStep =>
  Option.match(selectedCard(board), {
    onNone: () => unchanged(board, nextId),
    onSome: ({ selected }) => {
      const title = selected.titleInput.trim()
      if (title === '') {
        return unchanged(board, nextId)
      }
      const cardId = selected.cardId
      return {
        board: modifySelected(
          addWrite(
            board,
            PendingWrite.PendingRename({ opId: nextId, cardId, title }),
          ),
          current =>
            Selection.CardSelected({
              ...current,
              maybeRenameError: Option.none(),
            }),
        ),
        nextId: nextId + 1,
        commands: [RenameCard({ opId: nextId, cardId, title })],
      }
    },
  })

const archiveSelected = (board: BoardPage, nextId: number): BoardStep =>
  Option.match(selectedCard(board), {
    onNone: () => unchanged(board, nextId),
    onSome: ({ selected }) => ({
      board: modifyFields(
        addWrite(
          board,
          PendingWrite.PendingArchive({
            opId: nextId,
            cardId: selected.cardId,
          }),
        ),
        {
          selection: () => Selection.NothingSelected(),
          maybeArchiveError: () => Option.none(),
        },
      ),
      nextId: nextId + 1,
      commands: [ArchiveCard({ opId: nextId, cardId: selected.cardId })],
    }),
  })

const toggleItem = (
  board: BoardPage,
  nextId: number,
  itemId: number,
): BoardStep =>
  pipe(
    selectedCard(board),
    Option.flatMap(({ selected }) =>
      Option.flatMap(loadedItems(selected), items =>
        Option.all({
          selected: Option.some(selected),
          confirmedItem: Array.findFirst(items, item => item.id === itemId),
          shownItem: Array.findFirst(
            shownItems(items, board.writes, selected.cardId),
            shown =>
              shown._tag === 'SavedItem' && shown.item.id === itemId,
          ),
        }),
      ),
    ),
    Option.match({
      onNone: () => unchanged(board, nextId),
      onSome: ({ selected, confirmedItem, shownItem }) => {
        const isShownDone = ShownItem.match(shownItem, {
          SavedItem: ({ item }) => item.done,
          AddingItem: () => false,
        })
        const done = !isShownDone
        const cardId = selected.cardId
        return {
          board: modifySelected(
            addWrite(
              board,
              PendingWrite.PendingToggle({
                opId: nextId,
                cardId,
                itemId,
                done,
                confirmedDone: confirmedItem.done,
              }),
            ),
            current =>
              Selection.CardSelected({
                ...current,
                maybeItemError: Option.none(),
              }),
          ),
          nextId: nextId + 1,
          commands: [ToggleItem({ opId: nextId, cardId, itemId, done })],
        }
      },
    }),
  )

const submitNewItem = (board: BoardPage, nextId: number): BoardStep =>
  pipe(
    selectedCard(board),
    Option.filter(({ selected }) => Option.isSome(loadedItems(selected))),
    Option.match({
      onNone: () => unchanged(board, nextId),
      onSome: ({ selected }) => {
        const text = selected.itemInput.trim()
        if (text === '') {
          return unchanged(board, nextId)
        }
        const cardId = selected.cardId
        return {
          board: modifySelected(
            addWrite(
              board,
              PendingWrite.PendingAddItem({ opId: nextId, cardId, text }),
            ),
            current =>
              Selection.CardSelected({
                ...current,
                itemInput: '',
                maybeItemError: Option.none(),
              }),
          ),
          nextId: nextId + 1,
          commands: [AddItem({ opId: nextId, cardId, text })],
        }
      },
    }),
  )

const receiveCards = (
  board: BoardPage,
  nextId: number,
  column: Column,
  requestId: number,
  state: ColumnState,
): BoardStep => {
  const slot = board.columns[column]
  if (slot.latestRequestId !== requestId) {
    return unchanged(board, nextId)
  }
  const isRefreshFailure =
    state._tag === 'ColumnFailed' && slot.state._tag === 'ColumnLoaded'
  return unchanged(
    isRefreshFailure
      ? board
      : modifyFields(board, {
          columns: columns =>
            withSlot(columns, column, current => ({ ...current, state })),
        }),
    nextId,
  )
}

const receiveChecklist = (
  board: BoardPage,
  nextId: number,
  requestId: number,
  checklist: ChecklistState,
): BoardStep =>
  unchanged(
    modifySelected(board, selected => {
      const isLatest = selected.checklistRequestId === requestId
      const isRefreshFailure =
        checklist._tag === 'ChecklistFailed' &&
        selected.checklist._tag === 'ChecklistLoaded'
      return isLatest && !isRefreshFailure
        ? Selection.CardSelected({ ...selected, checklist })
        : selected
    }),
    nextId,
  )

const showItemError = (
  board: BoardPage,
  cardId: number,
  error: string,
): BoardPage =>
  modifySelectedCard(board, cardId, selected =>
    Selection.CardSelected({ ...selected, maybeItemError: Option.some(error) }),
  )

const succeedMove = (
  board: BoardPage,
  nextId: number,
  opId: number,
  column: Column,
  index: number,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingMove', (write, settled) => {
    const maybeFrom = confirmedColumnOf(settled, write.cardId)
    const moved = modifyConfirmed(settled, confirmed =>
      moveWithin(confirmed, hasCardId(write.cardId), column, index),
    )
    return refreshColumns(
      moved,
      nextId,
      Array.appendAll(Option.toArray(maybeFrom), [column, write.column]),
    )
  })

const succeedAddCard = (
  board: BoardPage,
  nextId: number,
  opId: number,
  card: Card,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingAdd', (_write, settled) =>
    refreshColumns(
      modifyConfirmed(settled, confirmed => ({
        ...confirmed,
        todo: Option.map(confirmed.todo, cards =>
          Array.some(cards, hasCardId(card.id))
            ? cards
            : Array.append(cards, card),
        ),
      })),
      nextId,
      ['todo'],
    ),
  )

const succeedRename = (
  board: BoardPage,
  nextId: number,
  opId: number,
  title: string,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingRename', (write, settled) =>
    refreshColumns(
      modifyConfirmedCard(settled, write.cardId, card => ({ ...card, title })),
      nextId,
      Option.toArray(confirmedColumnOf(settled, write.cardId)),
    ),
  )

const succeedArchive = (
  board: BoardPage,
  nextId: number,
  opId: number,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingArchive', (write, settled) =>
    refreshColumns(
      modifyConfirmed(settled, confirmed =>
        mapColumns(confirmed, cards =>
          Array.filter(cards, card => card.id !== write.cardId),
        ),
      ),
      nextId,
      Option.toArray(confirmedColumnOf(settled, write.cardId)),
    ),
  )

const succeedToggle = (
  board: BoardPage,
  nextId: number,
  opId: number,
  done: boolean,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingToggle', (write, settled) => {
    const doneChange = (done ? 1 : 0) - (write.confirmedDone ? 1 : 0)
    const rebased = modifyFields(settled, {
      writes: writes =>
        Array.map(writes, other =>
          other._tag === 'PendingToggle' &&
          other.cardId === write.cardId &&
          other.itemId === write.itemId
            ? PendingWrite.PendingToggle({ ...other, confirmedDone: done })
            : other,
        ),
    })
    const counted = modifyConfirmedCard(rebased, write.cardId, card => ({
      ...card,
      done: card.done + doneChange,
    }))
    const withItem = modifySelectedCard(counted, write.cardId, selected =>
      modifyLoadedItems(selected, items =>
        Array.map(items, item =>
          item.id === write.itemId ? { ...item, done } : item,
        ),
      ),
    )
    return refreshChecklist(
      refreshColumns(
        withItem,
        nextId,
        Option.toArray(confirmedColumnOf(withItem, write.cardId)),
      ),
      write.cardId,
    )
  })

const succeedAddItem = (
  board: BoardPage,
  nextId: number,
  opId: number,
  item: Item,
): BoardStep =>
  settleWrite(board, nextId, opId, 'PendingAddItem', (write, settled) => {
    const counted = modifyConfirmedCard(settled, write.cardId, card => ({
      ...card,
      done: card.done + (item.done ? 1 : 0),
      total: card.total + 1,
    }))
    const withItem = modifySelectedCard(counted, write.cardId, selected =>
      modifyLoadedItems(selected, items =>
        Array.some(items, existing => existing.id === item.id)
          ? items
          : Array.append(items, item),
      ),
    )
    return refreshChecklist(
      refreshColumns(
        withItem,
        nextId,
        Option.toArray(confirmedColumnOf(withItem, write.cardId)),
      ),
      write.cardId,
    )
  })

// ARCHIVE UPDATE

const unchangedArchive = (
  archive: ArchivePage,
  nextId: number,
): ArchiveStep => ({ archive, nextId, commands: [] })

const restoreCard = (
  archive: ArchivePage,
  nextId: number,
  cardId: number,
): ArchiveStep => {
  const isListed = Array.some(shownArchived(archive), card => card.id === cardId)
  if (!isListed) {
    return unchangedArchive(archive, nextId)
  }
  return {
    archive: modifyFields(archive, {
      restores: restores =>
        Array.append(restores, { opId: nextId, cardId }),
      maybeRestoreError: () => Option.none(),
    }),
    nextId: nextId + 1,
    commands: [RestoreCard({ opId: nextId, cardId })],
  }
}

const settleRestore = (
  archive: ArchivePage,
  nextId: number,
  opId: number,
  settle: (restore: PendingRestore, settled: ArchivePage) => ArchiveStep,
): ArchiveStep =>
  Option.match(
    Array.findFirst(archive.restores, restore => restore.opId === opId),
    {
      onNone: () => unchangedArchive(archive, nextId),
      onSome: restore =>
        settle(
          restore,
          modifyFields(archive, {
            restores: restores =>
              Array.filter(restores, other => other.opId !== opId),
          }),
        ),
    },
  )

const succeedRestore = (
  archive: ArchivePage,
  nextId: number,
  opId: number,
): ArchiveStep =>
  settleRestore(archive, nextId, opId, (restore, settled) =>
    ArchiveState.match(settled.archive, {
      ArchiveLoading: () => unchangedArchive(settled, nextId),
      ArchiveFailed: () => unchangedArchive(settled, nextId),
      ArchiveLoaded: ({ cards }) => ({
        archive: modifyFields(settled, {
          archive: () =>
            ArchiveState.ArchiveLoaded({
              cards: Array.filter(cards, card => card.id !== restore.cardId),
            }),
          latestRequestId: () => nextId,
        }),
        nextId: nextId + 1,
        commands: [FetchArchived({ requestId: nextId })],
      }),
    }),
  )

const receiveArchived = (
  archive: ArchivePage,
  nextId: number,
  requestId: number,
  state: ArchiveState,
): ArchiveStep => {
  const isLatest = archive.latestRequestId === requestId
  const isRefreshFailure =
    state._tag === 'ArchiveFailed' && archive.archive._tag === 'ArchiveLoaded'
  return unchangedArchive(
    isLatest && !isRefreshFailure
      ? modifyFields(archive, { archive: () => state })
      : archive,
    nextId,
  )
}

// UPDATE

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    ClickedBoardTab: () =>
      Page.match(model.page, {
        BoardTab: () => ({ model }),
        ArchiveTab: () => {
          const board = startBoard(model.nextId)
          return { model: boardModel(board), commands: board.commands }
        },
      }),
    ClickedArchiveTab: () =>
      Page.match(model.page, {
        BoardTab: () => {
          const archive = startArchive(model.nextId)
          return { model: archiveModel(archive), commands: archive.commands }
        },
        ArchiveTab: () => ({ model }),
      }),
    ClickedRetryColumn: ({ column }) =>
      onBoard(model, (board, nextId) =>
        board.columns[column].state._tag === 'ColumnFailed'
          ? {
              board: modifyFields(board, {
                columns: columns =>
                  withSlot(columns, column, () => ({
                    state: ColumnState.ColumnLoading(),
                    latestRequestId: nextId,
                  })),
              }),
              nextId: nextId + 1,
              commands: [FetchCards({ column, requestId: nextId })],
            }
          : unchanged(board, nextId),
      ),
    ClickedMove: ({ cardId, direction }) =>
      onBoard(model, (board, nextId) =>
        moveCard(board, nextId, cardId, direction),
      ),
    UpdatedNewCardInput: ({ value }) =>
      onBoard(model, (board, nextId) =>
        unchanged(modifyFields(board, { newCardInput: () => value }), nextId),
      ),
    SubmittedNewCard: () => onBoard(model, submitNewCard),
    ClickedCard: ({ cardId }) =>
      onBoard(model, (board, nextId) => selectCard(board, nextId, cardId)),
    UpdatedTitleInput: ({ value }) =>
      onBoard(model, (board, nextId) =>
        unchanged(
          modifySelected(board, selected =>
            Selection.CardSelected({ ...selected, titleInput: value }),
          ),
          nextId,
        ),
      ),
    SubmittedRename: () => onBoard(model, submitRename),
    ClickedArchive: () => onBoard(model, archiveSelected),
    ClickedToggle: ({ itemId }) =>
      onBoard(model, (board, nextId) => toggleItem(board, nextId, itemId)),
    UpdatedItemInput: ({ value }) =>
      onBoard(model, (board, nextId) =>
        unchanged(
          modifySelected(board, selected =>
            Selection.CardSelected({ ...selected, itemInput: value }),
          ),
          nextId,
        ),
      ),
    SubmittedNewItem: () => onBoard(model, submitNewItem),
    ClickedRestore: ({ cardId }) =>
      onArchive(model, (archive, nextId) =>
        restoreCard(archive, nextId, cardId),
      ),

    SucceededFetchCards: ({ column, requestId, cards }) =>
      onBoard(model, (board, nextId) =>
        receiveCards(
          board,
          nextId,
          column,
          requestId,
          ColumnState.ColumnLoaded({ cards }),
        ),
      ),
    FailedFetchCards: ({ column, requestId, error }) =>
      onBoard(model, (board, nextId) =>
        receiveCards(
          board,
          nextId,
          column,
          requestId,
          ColumnState.ColumnFailed({ message: error }),
        ),
      ),
    SucceededMoveCard: ({ opId, column, index }) =>
      onBoard(model, (board, nextId) =>
        succeedMove(board, nextId, opId, column, index),
      ),
    FailedMoveCard: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingMove', (_write, settled) =>
          unchanged(
            modifyFields(settled, { maybeMoveError: () => Option.some(error) }),
            nextId,
          ),
        ),
      ),
    SucceededAddCard: ({ opId, id, title }) =>
      onBoard(model, (board, nextId) =>
        succeedAddCard(board, nextId, opId, { id, title, done: 0, total: 0 }),
      ),
    FailedAddCard: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingAdd', (_write, settled) =>
          unchanged(
            modifyFields(settled, { maybeAddError: () => Option.some(error) }),
            nextId,
          ),
        ),
      ),
    SucceededRenameCard: ({ opId, title }) =>
      onBoard(model, (board, nextId) =>
        succeedRename(board, nextId, opId, title),
      ),
    FailedRenameCard: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingRename', (write, settled) =>
          unchanged(
            modifySelectedCard(settled, write.cardId, selected =>
              Selection.CardSelected({
                ...selected,
                maybeRenameError: Option.some(error),
              }),
            ),
            nextId,
          ),
        ),
      ),
    SucceededArchiveCard: ({ opId }) =>
      onBoard(model, (board, nextId) => succeedArchive(board, nextId, opId)),
    FailedArchiveCard: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingArchive', (_write, settled) =>
          unchanged(
            modifyFields(settled, {
              maybeArchiveError: () => Option.some(error),
            }),
            nextId,
          ),
        ),
      ),
    SucceededFetchChecklist: ({ requestId, items }) =>
      onBoard(model, (board, nextId) =>
        receiveChecklist(
          board,
          nextId,
          requestId,
          ChecklistState.ChecklistLoaded({ items }),
        ),
      ),
    FailedFetchChecklist: ({ requestId, error }) =>
      onBoard(model, (board, nextId) =>
        receiveChecklist(
          board,
          nextId,
          requestId,
          ChecklistState.ChecklistFailed({ message: error }),
        ),
      ),
    SucceededToggleItem: ({ opId, done }) =>
      onBoard(model, (board, nextId) =>
        succeedToggle(board, nextId, opId, done),
      ),
    FailedToggleItem: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingToggle', (write, settled) =>
          unchanged(showItemError(settled, write.cardId, error), nextId),
        ),
      ),
    SucceededAddItem: ({ opId, item }) =>
      onBoard(model, (board, nextId) =>
        succeedAddItem(board, nextId, opId, item),
      ),
    FailedAddItem: ({ opId, error }) =>
      onBoard(model, (board, nextId) =>
        settleWrite(board, nextId, opId, 'PendingAddItem', (write, settled) =>
          unchanged(showItemError(settled, write.cardId, error), nextId),
        ),
      ),
    SucceededFetchArchived: ({ requestId, cards }) =>
      onArchive(model, (archive, nextId) =>
        receiveArchived(
          archive,
          nextId,
          requestId,
          ArchiveState.ArchiveLoaded({ cards }),
        ),
      ),
    FailedFetchArchived: ({ requestId, error }) =>
      onArchive(model, (archive, nextId) =>
        receiveArchived(
          archive,
          nextId,
          requestId,
          ArchiveState.ArchiveFailed({ message: error }),
        ),
      ),
    SucceededRestoreCard: ({ opId }) =>
      onArchive(model, (archive, nextId) =>
        succeedRestore(archive, nextId, opId),
      ),
    FailedRestoreCard: ({ opId, error }) =>
      onArchive(model, (archive, nextId) =>
        settleRestore(archive, nextId, opId, (_restore, settled) =>
          unchangedArchive(
            modifyFields(settled, {
              maybeRestoreError: () => Option.some(error),
            }),
            nextId,
          ),
        ),
      ),
  })

// INIT

export const init: Runtime.ApplicationInit<Model, Message> = () => {
  const board = startBoard(0)
  return { model: boardModel(board), commands: board.commands }
}

// VIEW

const shownArchived = (archive: ArchivePage): ReadonlyArray<ArchivedCard> =>
  ArchiveState.match(archive.archive, {
    ArchiveLoading: () => [],
    ArchiveFailed: () => [],
    ArchiveLoaded: ({ cards }) =>
      Array.filter(
        cards,
        card =>
          !Array.some(archive.restores, restore => restore.cardId === card.id),
      ),
  })

const testId = (h: HtmlBuilder<Message>, id: string) =>
  h.DataAttribute('testid', id)

const errorLine = (
  h: HtmlBuilder<Message>,
  id: string,
  prefix: string,
  maybeError: Option.Option<string>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p(
        [testId(h, id), h.Class('error'), h.Role('alert')],
        [`${prefix}: ${error}`],
      ),
  })

const tabsView = (model: Model, h: HtmlBuilder<Message>): Html => {
  const isBoard = model.page._tag === 'BoardTab'
  const tab = (id: string, label: string, isCurrent: boolean, onClick: Message) =>
    h.button(
      [
        testId(h, id),
        h.Type('button'),
        h.Class(isCurrent ? 'tab tab-current' : 'tab'),
        h.AriaPressed(isCurrent ? 'true' : 'false'),
        h.OnClick(onClick),
      ],
      [label],
    )
  return h.nav(
    [h.Class('tabs'), h.AriaLabel('Pages')],
    [
      tab('tab-board', 'Board', isBoard, Message.ClickedBoardTab()),
      tab('tab-archive', 'Archive', !isBoard, Message.ClickedArchiveTab()),
    ],
  )
}

const moveButton = (
  h: HtmlBuilder<Message>,
  shown: Columns<ShownCard>,
  card: Card,
  index: number,
  column: Column,
  direction: MoveDirection,
): Option.Option<Html> => {
  const button = (isDisabled: boolean) =>
    h.button(
      [
        testId(h, direction),
        h.Type('button'),
        h.Class('move'),
        h.AriaLabel(`move #${card.id} ${direction}`),
        h.Disabled(isDisabled),
        ...(isDisabled
          ? []
          : [h.OnClick(Message.ClickedMove({ cardId: card.id, direction }))]),
      ],
      [direction],
    )
  return MoveAvailability.match(
    moveAvailability(shown, { column, index }, direction),
    {
      MoveHidden: () => Option.none(),
      MoveBlocked: () => Option.some(button(true)),
      MoveAvailable: () => Option.some(button(false)),
    },
  )
}

const cardView = (
  h: HtmlBuilder<Message>,
  shown: Columns<ShownCard>,
  column: Column,
  maybeSelectedId: Option.Option<number>,
  shownCard: ShownCard,
  index: number,
): Html =>
  ShownCard.match(shownCard, {
    SavedCard: ({ card }) => {
      const isSelected = Option.contains(maybeSelectedId, card.id)
      return h.keyed('li')(
        `card-${card.id}`,
        [h.Class(isSelected ? 'card-row selected' : 'card-row')],
        [
          h.button(
            [
              testId(h, 'card'),
              h.Type('button'),
              h.Class('card'),
              h.AriaPressed(isSelected ? 'true' : 'false'),
              h.OnClick(Message.ClickedCard({ cardId: card.id })),
            ],
            [`#${card.id} ${card.title} · ${card.done}/${card.total}`],
          ),
          h.div(
            [h.Class('moves')],
            Array.flatMap(MOVE_DIRECTIONS, direction =>
              Option.toArray(
                moveButton(h, shown, card, index, column, direction),
              ),
            ),
          ),
        ],
      )
    },
    AddingCard: ({ opId, title }) =>
      h.keyed('li')(
        `adding-${opId}`,
        [h.Class('card-row adding')],
        [h.div([testId(h, 'card'), h.Class('card')], [`${title} (adding…)`])],
      ),
  })

const addCardForm = (board: BoardPage, h: HtmlBuilder<Message>): Html =>
  h.form(
    [h.Class('inline-form'), h.OnSubmit(Message.SubmittedNewCard())],
    [
      h.input([
        testId(h, 'new-card'),
        h.Type('text'),
        h.AriaLabel('New card title'),
        h.Placeholder('New card'),
        h.Value(board.newCardInput),
        h.OnInput(value => Message.UpdatedNewCardInput({ value })),
      ]),
      h.button([testId(h, 'add-card'), h.Type('submit')], ['Add']),
    ],
  )

const columnView = (
  board: BoardPage,
  shown: Columns<ShownCard>,
  column: Column,
  h: HtmlBuilder<Message>,
): Html => {
  const name = columnName(column)
  const maybeSelectedId = Selection.match(board.selection, {
    NothingSelected: () => Option.none<number>(),
    CardSelected: ({ cardId }) => Option.some(cardId),
  })
  const heading = Option.match(shown[column], {
    onNone: () => name,
    onSome: cards => `${name} (${cards.length})`,
  })
  const body = ColumnState.match(board.columns[column].state, {
    ColumnLoading: () => h.p([h.Class('status')], ['loading']),
    ColumnFailed: ({ message }) =>
      h.div(
        [h.Class('status')],
        [
          h.p([h.Class('error')], [`error: ${message}`]),
          h.button(
            [
              testId(h, `retry-${column}`),
              h.Type('button'),
              h.OnClick(Message.ClickedRetryColumn({ column })),
            ],
            ['retry'],
          ),
        ],
      ),
    ColumnLoaded: () =>
      h.ul(
        [h.Class('cards')],
        Option.match(shown[column], {
          onNone: () => [],
          onSome: cards =>
            Array.map(cards, (shownCard, index) =>
              cardView(h, shown, column, maybeSelectedId, shownCard, index),
            ),
        }),
      ),
  })
  return h.section(
    [testId(h, `col-${column}`), h.Class('column'), h.AriaLabel(name)],
    [
      h.h2([testId(h, `head-${column}`)], [heading]),
      body,
      column === 'todo' ? addCardForm(board, h) : h.empty,
    ],
  )
}

const checklistView = (
  board: BoardPage,
  selected: CardSelected,
  h: HtmlBuilder<Message>,
): Html =>
  h.section(
    [testId(h, 'checklist'), h.Class('checklist'), h.AriaLabel('Checklist')],
    ChecklistState.match(selected.checklist, {
      ChecklistLoading: () => [h.p([h.Class('status')], ['loading checklist'])],
      ChecklistFailed: ({ message }) => [
        h.p([h.Class('error')], [`checklist error: ${message}`]),
      ],
      ChecklistLoaded: ({ items }) => {
        const rows = shownItems(items, board.writes, selected.cardId)
        const doneCount = Array.filter(
          rows,
          row => row._tag === 'SavedItem' && row.item.done,
        ).length
        return [
          h.ul(
            [h.Class('items')],
            Array.map(rows, row =>
              ShownItem.match(row, {
                SavedItem: ({ item }) =>
                  h.keyed('li')(
                    `item-${item.id}`,
                    [h.Class('item-row')],
                    [
                      h.span(
                        [testId(h, 'item')],
                        [`${item.done ? '[x]' : '[ ]'} ${item.text}`],
                      ),
                      h.button(
                        [
                          testId(h, 'toggle'),
                          h.Type('button'),
                          h.AriaLabel(`toggle ${item.text}`),
                          h.OnClick(Message.ClickedToggle({ itemId: item.id })),
                        ],
                        ['toggle'],
                      ),
                    ],
                  ),
                AddingItem: ({ opId, text }) =>
                  h.keyed('li')(
                    `adding-item-${opId}`,
                    [h.Class('item-row adding')],
                    [h.span([testId(h, 'item')], [`[ ] ${text} (adding…)`])],
                  ),
              }),
            ),
          ),
          h.p(
            [testId(h, 'progress')],
            [`${doneCount}/${rows.length} done`],
          ),
        ]
      },
    }),
  )

const selectedDetail = (
  board: BoardPage,
  selected: CardSelected,
  card: Card,
  column: Column,
  h: HtmlBuilder<Message>,
): ReadonlyArray<Html> => [
  h.h2([h.Class('detail-title')], [`#${card.id} ${card.title}`]),
  h.p([h.Class('detail-column')], [`in ${columnName(column)}`]),
  errorLine(h, 'rename-error', 'rename error', selected.maybeRenameError),
  errorLine(h, 'item-error', 'item error', selected.maybeItemError),
  h.form(
    [h.Class('inline-form'), h.OnSubmit(Message.SubmittedRename())],
    [
      h.input([
        testId(h, 'title-input'),
        h.Type('text'),
        h.AriaLabel('New title'),
        h.Placeholder('New title'),
        h.Value(selected.titleInput),
        h.OnInput(value => Message.UpdatedTitleInput({ value })),
      ]),
      h.button([testId(h, 'rename'), h.Type('submit')], ['rename']),
    ],
  ),
  h.button(
    [
      testId(h, 'archive'),
      h.Type('button'),
      h.Class('archive'),
      h.OnClick(Message.ClickedArchive()),
    ],
    ['archive'],
  ),
  checklistView(board, selected, h),
  h.form(
    [h.Class('inline-form'), h.OnSubmit(Message.SubmittedNewItem())],
    [
      h.input([
        testId(h, 'item-input'),
        h.Type('text'),
        h.AriaLabel('New checklist item'),
        h.Placeholder('New item'),
        h.Value(selected.itemInput),
        h.OnInput(value => Message.UpdatedItemInput({ value })),
      ]),
      h.button([testId(h, 'add-item'), h.Type('submit')], ['add item']),
    ],
  ),
]

const detailView = (
  board: BoardPage,
  shown: Columns<ShownCard>,
  h: HtmlBuilder<Message>,
): Html => {
  const nothingSelected = [h.p([h.Class('status')], ['select a card'])]
  return h.aside(
    [testId(h, 'detail'), h.Class('detail'), h.AriaLabel('Card detail')],
    Selection.match(board.selection, {
      NothingSelected: () => nothingSelected,
      CardSelected: selected =>
        Option.match(findShownCard(shown, selected.cardId), {
          onNone: () => nothingSelected,
          onSome: ({ card, location }) =>
            selectedDetail(board, selected, card, location.column, h),
        }),
    }),
  )
}

const boardView = (board: BoardPage, h: HtmlBuilder<Message>): Html => {
  const shown = shownColumns(board.columns, board.writes)
  return h.main(
    [h.Class('board-page')],
    [
      h.div(
        [h.Class('errors'), h.AriaLive('polite')],
        [
          errorLine(h, 'move-error', 'move error', board.maybeMoveError),
          errorLine(h, 'add-error', 'add error', board.maybeAddError),
          errorLine(
            h,
            'archive-error',
            'archive error',
            board.maybeArchiveError,
          ),
        ],
      ),
      h.div(
        [h.Class('board')],
        [
          h.div(
            [h.Class('columns')],
            Array.map(COLUMNS, column => columnView(board, shown, column, h)),
          ),
          detailView(board, shown, h),
        ],
      ),
    ],
  )
}

const archiveView = (archive: ArchivePage, h: HtmlBuilder<Message>): Html =>
  h.main(
    [h.Class('archive-page')],
    [
      h.h2([], ['Archive']),
      errorLine(h, 'restore-error', 'restore error', archive.maybeRestoreError),
      h.div(
        [testId(h, 'archived'), h.Class('archived')],
        [
          ArchiveState.match(archive.archive, {
            ArchiveLoading: () =>
              h.p([h.Class('status')], ['loading archive']),
            ArchiveFailed: ({ message }) =>
              h.p([h.Class('error')], [`archive error: ${message}`]),
            ArchiveLoaded: () =>
              h.ul(
                [h.Class('cards')],
                Array.map(shownArchived(archive), card =>
                  h.keyed('li')(
                    `archived-${card.id}`,
                    [h.Class('card-row')],
                    [
                      h.span(
                        [testId(h, 'archived-card'), h.Class('card')],
                        [`#${card.id} ${card.title}`],
                      ),
                      h.button(
                        [
                          testId(h, 'restore'),
                          h.Type('button'),
                          h.AriaLabel(`restore #${card.id}`),
                          h.OnClick(Message.ClickedRestore({ cardId: card.id })),
                        ],
                        ['restore'],
                      ),
                    ],
                  ),
                ),
              ),
          }),
        ],
      ),
    ],
  )

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('app')],
    [
      h.style([], [STYLES]),
      tabsView(model, h),
      Page.match(model.page, {
        BoardTab: ({ board }) => boardView(board, h),
        ArchiveTab: ({ archive }) => archiveView(archive, h),
      }),
    ],
  ),
})

// STYLE

const STYLES = `
.app { font-family: system-ui, sans-serif; color: #1f2933; padding: 16px; max-width: 1200px; margin: 0 auto; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tab { padding: 6px 14px; border: 1px solid #cbd2d9; background: #fff; border-radius: 6px; cursor: pointer; }
.tab-current { background: #1f2933; color: #fff; border-color: #1f2933; }
.board { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column, .detail { background: #f5f7fa; border-radius: 8px; padding: 12px; }
.column h2, .detail h2, .archive-page h2 { font-size: 16px; margin: 0 0 8px; }
.cards, .items { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { background: #fff; border: 1px solid #e4e7eb; border-radius: 6px; padding: 6px; display: flex; flex-direction: column; gap: 4px; }
.card-row.selected { border-color: #2563eb; box-shadow: 0 0 0 1px #2563eb; }
.card-row.adding { opacity: 0.6; }
.card { text-align: left; background: none; border: none; padding: 2px; font: inherit; cursor: pointer; }
.moves { display: flex; gap: 4px; }
.moves button { font-size: 12px; padding: 2px 6px; }
.item-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.inline-form { display: flex; gap: 6px; margin: 8px 0; }
.inline-form input { flex: 1; min-width: 0; padding: 4px 6px; }
.error { color: #b91c1c; margin: 4px 0; }
.status { color: #52606d; margin: 4px 0; }
@media (max-width: 800px) { .board, .columns { grid-template-columns: 1fr; } }
`
