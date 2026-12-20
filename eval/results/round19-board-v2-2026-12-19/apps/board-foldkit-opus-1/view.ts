import { Array, Option, pipe } from 'effect'
import type { Document, Html, HtmlBuilder } from 'foldkit/html'

import {
  type AddingCard,
  type ColumnId,
  DOING_LIMIT,
  type ShownBoard,
  type ShownCard,
  type ShownColumn,
  type ShownItem,
  columnIds,
  columnName,
  columnToLeft,
  columnToRight,
  findShownCard,
  progressOf,
  shownBoard,
  shownItems,
} from './domain'
import type { ArchiveModel, BoardModel, Model } from './main'
import { Message } from './message'

type H = HtmlBuilder<Message>

const testId = (h: H, id: string) => h.DataAttribute('testid', id)

// VIEW

export const view = (model: Model, h: H): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('app')],
    [
      tabsView(model, h),
      model.page._tag === 'BoardPage'
        ? boardView(model.page.board, h)
        : archiveView(model.page.archive, h),
    ],
  ),
})

const tabsView = (model: Model, h: H): Html =>
  h.nav(
    [h.Class('tabs'), h.Role('tablist')],
    [
      tabButton(h, 'tab-board', 'Board', model.page._tag === 'BoardPage', Message.ClickedTab({ tab: 'board' })),
      tabButton(h, 'tab-archive', 'Archive', model.page._tag === 'ArchivePage', Message.ClickedTab({ tab: 'archive' })),
    ],
  )

const tabButton = (
  h: H,
  id: string,
  label: string,
  isOpen: boolean,
  message: Message,
): Html =>
  h.button(
    [
      testId(h, id),
      h.Type('button'),
      h.Role('tab'),
      h.AriaSelected(isOpen),
      h.Class(isOpen ? 'tab tab-open' : 'tab'),
      h.OnClick(message),
    ],
    [label],
  )

// BOARD

const boardView = (board: BoardModel, h: H): Html => {
  const shown = shownBoard(
    board.columns,
    board.boardOps,
    board.checklists,
    board.itemOps,
  )
  return h.main(
    [h.Class('board-page')],
    [
      errorLine(h, 'move-error', 'move error', board.maybeMoveError),
      errorLine(h, 'archive-error', 'archive error', board.maybeArchiveError),
      h.div(
        [h.Class('columns')],
        Array.map(columnIds, column => columnView(board, shown, column, h)),
      ),
      detailView(board, shown, h),
    ],
  )
}

const errorLine = (
  h: H,
  id: string,
  label: string,
  maybeError: Option.Option<string>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p([testId(h, id), h.Class('error'), h.Role('alert')], [`${label}: ${error}`]),
  })

const heading = (column: ColumnId, shownColumn: ShownColumn): string =>
  shownColumn._tag === 'Loaded'
    ? `${columnName(column)} (${shownColumn.cards.length + shownColumn.adding.length})`
    : columnName(column)

const doingIsFull = (shown: ShownBoard): boolean =>
  shown.doing._tag !== 'Loaded' || shown.doing.cards.length >= DOING_LIMIT

const canMoveInto = (shown: ShownBoard, target: ColumnId): boolean =>
  shown[target]._tag === 'Loaded' && (target !== 'doing' || !doingIsFull(shown))

const realCount = (shownColumn: ShownColumn): number =>
  shownColumn._tag === 'Loaded' ? shownColumn.cards.length : 0

const columnView = (
  board: BoardModel,
  shown: ShownBoard,
  column: ColumnId,
  h: H,
): Html => {
  const shownColumn = shown[column]
  return h.section(
    [testId(h, `col-${column}`), h.Class('column')],
    [
      h.h2([testId(h, `head-${column}`)], [heading(column, shownColumn)]),
      columnBody(board, shown, column, shownColumn, h),
      column === 'todo' ? newCardView(board, shown, h) : h.empty,
    ],
  )
}

const columnBody = (
  board: BoardModel,
  shown: ShownBoard,
  column: ColumnId,
  shownColumn: ShownColumn,
  h: H,
): Html => {
  if (shownColumn._tag === 'Loading') {
    return h.p([h.Class('status')], ['loading'])
  }
  if (shownColumn._tag === 'Failed') {
    return h.div(
      [h.Class('status error')],
      [
        h.span([], [`error: ${shownColumn.error}`]),
        h.button(
          [
            testId(h, `retry-${column}`),
            h.Type('button'),
            h.OnClick(Message.ClickedRetry({ column })),
          ],
          ['retry'],
        ),
      ],
    )
  }
  return h.ul(
    [h.Class('cards')],
    [
      ...Array.map(shownColumn.cards, (card, index) =>
        cardRow(board, shown, column, card, index, shownColumn.cards.length, h),
      ),
      ...Array.map(shownColumn.adding, adding => addingRow(adding, h)),
    ],
  )
}

const moveButton = (
  h: H,
  id: string,
  label: string,
  isEnabled: boolean,
  message: Message,
): Html =>
  h.button(
    [
      testId(h, id),
      h.Type('button'),
      h.AriaLabel(`move ${id}`),
      h.Disabled(!isEnabled),
      h.OnClick(message),
    ],
    [label],
  )

const cardRow = (
  board: BoardModel,
  shown: ShownBoard,
  column: ColumnId,
  card: ShownCard,
  index: number,
  count: number,
  h: H,
): Html => {
  const isSelected =
    board.selection._tag === 'Selected' && board.selection.cardId === card.id
  const sideButton = (
    id: string,
    label: string,
    maybeTarget: Option.Option<ColumnId>,
  ): Html =>
    Option.match(maybeTarget, {
      onNone: () => h.empty,
      onSome: target =>
        moveButton(
          h,
          id,
          label,
          canMoveInto(shown, target),
          Message.ClickedMove({
            cardId: card.id,
            column: target,
            index: realCount(shown[target]),
          }),
        ),
    })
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
      h.span(
        [h.Class('moves')],
        [
          sideButton('left', '←', columnToLeft(column)),
          index > 0
            ? moveButton(h, 'up', '↑', true, Message.ClickedMove({ cardId: card.id, column, index: index - 1 }))
            : h.empty,
          index < count - 1
            ? moveButton(h, 'down', '↓', true, Message.ClickedMove({ cardId: card.id, column, index: index + 1 }))
            : h.empty,
          sideButton('right', '→', columnToRight(column)),
        ],
      ),
    ],
  )
}

const addingRow = (adding: AddingCard, h: H): Html =>
  h.keyed('li')(
    `adding-${adding.opId}`,
    [h.Class('card-row adding')],
    [h.span([testId(h, 'card'), h.Class('card')], [`${adding.title} (adding…)`])],
  )

const newCardView = (board: BoardModel, shown: ShownBoard, h: H): Html =>
  h.div(
    [h.Class('new-card')],
    [
      h.form(
        [h.OnSubmit(Message.ClickedAddCard())],
        [
          h.input([
            testId(h, 'new-card'),
            h.Type('text'),
            h.AriaLabel('new card title'),
            h.Placeholder('New card'),
            h.Value(board.newCardInput),
            h.OnInput(value => Message.UpdatedNewCardInput({ value })),
          ]),
          h.button(
            [
              testId(h, 'add-card'),
              h.Type('submit'),
              h.Disabled(shown.todo._tag !== 'Loaded'),
            ],
            ['add'],
          ),
        ],
      ),
      errorLine(h, 'add-error', 'add error', board.maybeAddError),
    ],
  )

// DETAIL

const detailView = (board: BoardModel, shown: ShownBoard, h: H): Html => {
  const selection = board.selection
  const maybePlace =
    selection._tag === 'Selected'
      ? findShownCard(shown, selection.cardId)
      : Option.none()
  return h.aside(
    [testId(h, 'detail'), h.Class('detail')],
    [
      selection._tag === 'Selected'
        ? Option.match(maybePlace, {
            onNone: () => h.p([], ['select a card']),
            onSome: place =>
              selectedView(board, place.card, place.column, selection.checklist, h),
          })
        : h.p([], ['select a card']),
    ],
  )
}

const selectedView = (
  board: BoardModel,
  card: ShownCard,
  column: ColumnId,
  checklist: Extract<BoardModel['selection'], { _tag: 'Selected' }>['checklist'],
  h: H,
): Html =>
  h.div(
    [],
    [
      h.h3([], [`#${card.id} ${card.title}`]),
      h.p([], [`in ${columnName(column)}`]),
      h.form(
        [h.OnSubmit(Message.ClickedRename())],
        [
          h.input([
            testId(h, 'title-input'),
            h.Type('text'),
            h.AriaLabel('new title'),
            h.Value(board.titleInput),
            h.OnInput(value => Message.UpdatedTitleInput({ value })),
          ]),
          h.button([testId(h, 'rename'), h.Type('submit')], ['rename']),
        ],
      ),
      Option.match(board.maybeRenameError, {
        onNone: () => h.empty,
        onSome: error => h.p([h.Class('error'), h.Role('alert')], [`rename error: ${error}`]),
      }),
      h.button(
        [testId(h, 'archive'), h.Type('button'), h.OnClick(Message.ClickedArchive())],
        ['archive'],
      ),
      checklistView(board, card, checklist, h),
    ],
  )

const checklistView = (
  board: BoardModel,
  card: ShownCard,
  checklist: Extract<BoardModel['selection'], { _tag: 'Selected' }>['checklist'],
  h: H,
): Html => {
  const items = pipe(
    shownItems(board.checklists, board.itemOps, card.id),
    Option.getOrElse((): ReadonlyArray<ShownItem> => []),
  )
  const progress = progressOf(items)
  return h.div(
    [h.Class('checklist-panel')],
    [
      h.div(
        [testId(h, 'checklist'), h.Class('checklist')],
        [
          checklist._tag === 'ChecklistLoading'
            ? h.p([], ['loading checklist'])
            : checklist._tag === 'ChecklistFailed'
              ? h.p([h.Class('error')], [`checklist error: ${checklist.error}`])
              : h.ul([], Array.map(items, item => itemRow(item, h))),
        ],
      ),
      checklist._tag === 'ChecklistLoaded'
        ? h.p([testId(h, 'progress')], [`${progress.done}/${progress.total} done`])
        : h.empty,
      checklist._tag === 'ChecklistLoaded'
        ? h.form(
            [h.OnSubmit(Message.ClickedAddItem())],
            [
              h.input([
                testId(h, 'item-input'),
                h.Type('text'),
                h.AriaLabel('new item'),
                h.Value(board.itemInput),
                h.OnInput(value => Message.UpdatedItemInput({ value })),
              ]),
              h.button([testId(h, 'add-item'), h.Type('submit')], ['add item']),
            ],
          )
        : h.empty,
      Option.match(board.maybeItemError, {
        onNone: () => h.empty,
        onSome: error => h.p([h.Class('error'), h.Role('alert')], [`item error: ${error}`]),
      }),
    ],
  )
}

const itemRow = (item: ShownItem, h: H): Html =>
  item._tag === 'SavedItem'
    ? h.keyed('li')(
        `item-${item.id}`,
        [h.Class('item-row')],
        [
          h.span([testId(h, 'item')], [`${item.done ? '[x]' : '[ ]'} ${item.text}`]),
          h.button(
            [
              testId(h, 'toggle'),
              h.Type('button'),
              h.OnClick(Message.ClickedToggle({ itemId: item.id, done: !item.done })),
            ],
            ['toggle'],
          ),
        ],
      )
    : h.keyed('li')(
        `adding-item-${item.opId}`,
        [h.Class('item-row adding')],
        [h.span([testId(h, 'item')], [`[ ] ${item.text} (adding…)`])],
      )

// ARCHIVE

const archiveView = (archive: ArchiveModel, h: H): Html =>
  h.main(
    [h.Class('archive-page')],
    [
      h.div(
        [testId(h, 'archived'), h.Class('archived')],
        [archiveBody(archive, h)],
      ),
      Option.match(archive.maybeRestoreError, {
        onNone: () => h.empty,
        onSome: error =>
          h.p([testId(h, 'restore-error'), h.Class('error'), h.Role('alert')], [`restore error: ${error}`]),
      }),
    ],
  )

const archiveBody = (archive: ArchiveModel, h: H): Html => {
  const list = archive.list
  if (list._tag === 'ArchiveLoading') {
    return h.p([], ['loading archive'])
  }
  if (list._tag === 'ArchiveFailed') {
    return h.p([h.Class('error')], [`archive error: ${list.error}`])
  }
  const restoring = Array.map(archive.restoreOps, op => op.cardId)
  return h.ul(
    [],
    pipe(
      list.rows,
      Array.filter(row => !Array.contains(restoring, row.id)),
      Array.map(row =>
        h.keyed('li')(
          `archived-${row.id}`,
          [h.Class('archived-row')],
          [
            h.span([testId(h, 'archived-card')], [`#${row.id} ${row.title}`]),
            h.button(
              [
                testId(h, 'restore'),
                h.Type('button'),
                h.OnClick(Message.ClickedRestore({ cardId: row.id })),
              ],
              ['restore'],
            ),
          ],
        ),
      ),
    ),
  )
}
