import { Array, Option } from 'effect'
import { Document, type Html, HtmlBuilder } from 'foldkit/html'

import {
  type Card,
  COLUMN_IDS,
  type ColumnId,
  ColumnState,
  type ShownBoard,
  type ShownItem,
  WIP_LIMIT,
  columnName,
  findCard,
  neighbourColumn,
  shownBoard,
  shownChecklist,
} from './domain'
import { type Direction, Message } from './message'
import {
  type Archive,
  ArchiveList,
  type Board,
  Checklist,
  type Model,
  Page,
  Selection,
} from './model'

type H = HtmlBuilder<Message>
type CardSelected = Extract<Selection, { _tag: 'CardSelected' }>

const testId = (h: H, id: string) => h.DataAttribute('testid', id)

const styles = {
  app: {
    'font-family': 'system-ui, sans-serif',
    padding: '16px',
    'max-width': '1200px',
    margin: '0 auto',
    color: '#1d1d1f',
  },
  tabs: { display: 'flex', gap: '8px', 'margin-bottom': '16px' },
  boardLayout: { display: 'flex', gap: '16px', 'flex-wrap': 'wrap' },
  columns: { display: 'flex', gap: '12px', flex: '3 1 600px' },
  column: {
    flex: '1 1 0',
    background: '#f3f4f6',
    'border-radius': '8px',
    padding: '8px',
    'min-width': '180px',
  },
  list: { 'list-style': 'none', padding: '0', margin: '0' },
  row: {
    display: 'flex',
    'align-items': 'center',
    gap: '4px',
    'flex-wrap': 'wrap',
    background: '#fff',
    'border-radius': '6px',
    padding: '6px',
    'margin-bottom': '6px',
  },
  cardButton: {
    flex: '1 1 auto',
    'text-align': 'left',
    background: 'none',
    border: 'none',
    padding: '2px',
    cursor: 'pointer',
    font: 'inherit',
  },
  selectedCardButton: {
    flex: '1 1 auto',
    'text-align': 'left',
    background: '#dbeafe',
    border: 'none',
    padding: '2px',
    cursor: 'pointer',
    font: 'inherit',
  },
  pending: { flex: '1 1 auto', color: '#6b7280', padding: '2px' },
  detail: {
    flex: '1 1 280px',
    border: '1px solid #d1d5db',
    'border-radius': '8px',
    padding: '12px',
  },
  error: { color: '#b91c1c' },
  form: { display: 'flex', gap: '4px', 'margin-top': '8px' },
}

// VIEW

export const view = (model: Model, h: H): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Style(styles.app)],
    [
      h.nav(
        [h.Style(styles.tabs), h.AriaLabel('Pages')],
        [
          tabButton('tab-board', 'Board', model.page._tag === 'BoardPage', Message.ClickedBoardTab(), h),
          tabButton('tab-archive', 'Archive', model.page._tag === 'ArchivePage', Message.ClickedArchiveTab(), h),
        ],
      ),
      Page.match(model.page, {
        BoardPage: ({ board }) => boardView(board, h),
        ArchivePage: ({ archive }) => archiveView(archive, h),
      }),
    ],
  ),
})

const tabButton = (
  id: string,
  label: string,
  isOpen: boolean,
  message: Message,
  h: H,
): Html =>
  h.button(
    [
      testId(h, id),
      h.Type('button'),
      h.AriaPressed(isOpen ? 'true' : 'false'),
      h.Style({ 'font-weight': isOpen ? '700' : '400' }),
      h.OnClick(message),
    ],
    [label],
  )

const errorLine = (
  id: Option.Option<string>,
  maybeError: Option.Option<string>,
  prefix: string,
  h: H,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p(
        [
          ...Option.match(id, {
            onNone: () => [],
            onSome: value => [testId(h, value)],
          }),
          h.Role('alert'),
          h.Style(styles.error),
        ],
        [`${prefix}: ${error}`],
      ),
  })

// BOARD

const boardView = (board: Board, h: H): Html => {
  const shown = shownBoard(board.columns, board.ops)
  return h.div(
    [h.Style(styles.boardLayout)],
    [
      h.div(
        [h.Style({ flex: '3 1 600px' })],
        [
          errorLine(Option.some('move-error'), board.maybeMoveError, 'move error', h),
          errorLine(
            Option.some('archive-error'),
            board.maybeArchiveError,
            'archive error',
            h,
          ),
          h.div(
            [h.Style(styles.columns)],
            Array.map(COLUMN_IDS, column => columnView(board, shown, column, h)),
          ),
        ],
      ),
      detailView(board, shown, h),
    ],
  )
}

const columnView = (
  board: Board,
  shown: ShownBoard,
  column: ColumnId,
  h: H,
): Html => {
  const state = shown.columns[column]
  const heading =
    state._tag === 'ColumnLoaded'
      ? `${columnName(column)} (${state.cards.length + (column === 'todo' ? shown.adding.length : 0)})`
      : columnName(column)
  return h.section(
    [testId(h, `col-${column}`), h.Style(styles.column)],
    [
      h.h2([testId(h, `head-${column}`), h.Style({ 'font-size': '16px' })], [heading]),
      ColumnState.match(state, {
        ColumnLoading: () => h.p([], ['loading']),
        ColumnFailed: ({ error }) =>
          h.div(
            [],
            [
              h.p([h.Role('alert'), h.Style(styles.error)], [`error: ${error}`]),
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
        ColumnLoaded: ({ cards }) =>
          h.ul(
            [h.Style(styles.list)],
            [
              ...Array.map(cards, (card, index) =>
                cardRow(board, shown, column, card, index, cards.length, h),
              ),
              ...(column === 'todo'
                ? Array.map(shown.adding, adding =>
                    h.keyed('li')(
                      `adding-${adding.opId}`,
                      [h.Style(styles.row)],
                      [
                        h.span(
                          [testId(h, 'card'), h.Style(styles.pending)],
                          [`${adding.title} (adding…)`],
                        ),
                      ],
                    ),
                  )
                : []),
            ],
          ),
      }),
      column === 'todo' ? addCardForm(board, h) : h.empty,
    ],
  )
}

const cardText = (card: Card): string =>
  `#${card.id} ${card.title} · ${card.done}/${card.total}`

const cardRow = (
  board: Board,
  shown: ShownBoard,
  column: ColumnId,
  card: Card,
  index: number,
  count: number,
  h: H,
): Html => {
  const isSelected =
    board.selection._tag === 'CardSelected' &&
    board.selection.cardId === card.id
  const doingFull =
    shown.columns.doing._tag === 'ColumnLoaded' &&
    shown.columns.doing.cards.length >= WIP_LIMIT

  const acrossButton = (direction: Direction, step: -1 | 1) =>
    Option.match(neighbourColumn(column, step), {
      onNone: () => h.empty,
      onSome: target =>
        moveButton(
          card,
          direction,
          shown.columns[target]._tag !== 'ColumnLoaded' ||
            (target === 'doing' && doingFull),
          h,
        ),
    })

  return h.keyed('li')(
    `card-${card.id}`,
    [h.Style(styles.row)],
    [
      h.button(
        [
          testId(h, 'card'),
          h.Type('button'),
          h.AriaPressed(isSelected ? 'true' : 'false'),
          h.Style(isSelected ? styles.selectedCardButton : styles.cardButton),
          h.OnClick(Message.ClickedCard({ cardId: card.id })),
        ],
        [cardText(card)],
      ),
      acrossButton('left', -1),
      acrossButton('right', 1),
      index > 0 ? moveButton(card, 'up', false, h) : h.empty,
      index < count - 1 ? moveButton(card, 'down', false, h) : h.empty,
    ],
  )
}

const moveButton = (
  card: Card,
  direction: Direction,
  isDisabled: boolean,
  h: H,
): Html =>
  h.button(
    [
      testId(h, direction),
      h.Type('button'),
      h.Disabled(isDisabled),
      h.OnClick(Message.ClickedMoveCard({ cardId: card.id, direction })),
    ],
    [direction],
  )

const addCardForm = (board: Board, h: H): Html =>
  h.div(
    [],
    [
      h.form(
        [h.Style(styles.form), h.OnSubmit(Message.ClickedAddCard())],
        [
          h.input([
            testId(h, 'new-card'),
            h.Type('text'),
            h.AriaLabel('New card title'),
            h.Placeholder('New card'),
            h.Value(board.newCardInput),
            h.OnInput(value => Message.UpdatedNewCardInput({ value })),
          ]),
          h.button([testId(h, 'add-card'), h.Type('submit')], ['add']),
        ],
      ),
      errorLine(Option.some('add-error'), board.maybeAddError, 'add error', h),
    ],
  )

// DETAIL

const detailView = (board: Board, shown: ShownBoard, h: H): Html =>
  h.aside(
    [testId(h, 'detail'), h.Style(styles.detail), h.AriaLabel('Card detail')],
    [
      Selection.match(board.selection, {
        NothingSelected: () => nothingSelectedView(h),
        CardSelected: selected =>
          Option.match(findCard(shown.columns, selected.cardId), {
            onNone: () => nothingSelectedView(h),
            onSome: ({ card, column }) =>
              selectedView(board, selected, card, column, h),
          }),
      }),
    ],
  )

const nothingSelectedView = (h: H): Html => h.p([], ['select a card'])

const selectedView = (
  board: Board,
  selected: CardSelected,
  card: Card,
  column: ColumnId,
  h: H,
): Html =>
  h.div(
    [],
    [
      h.h2([h.Style({ 'font-size': '18px' })], [`#${card.id} ${card.title}`]),
      h.p([], [`in ${columnName(column)}`]),
      h.form(
        [h.Style(styles.form), h.OnSubmit(Message.ClickedRename())],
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
      errorLine(Option.none(), selected.maybeRenameError, 'rename error', h),
      h.button(
        [
          testId(h, 'archive'),
          h.Type('button'),
          h.Style({ 'margin-top': '8px' }),
          h.OnClick(Message.ClickedArchive()),
        ],
        ['archive'],
      ),
      checklistView(board, selected, h),
      h.form(
        [h.Style(styles.form), h.OnSubmit(Message.ClickedAddItem())],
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
      errorLine(Option.none(), selected.maybeItemError, 'item error', h),
    ],
  )

const checklistView = (board: Board, selected: CardSelected, h: H): Html =>
  h.section(
    [testId(h, 'checklist'), h.AriaLabel('Checklist')],
    [
      Checklist.match(selected.checklist, {
        ChecklistLoading: () => h.p([], ['loading checklist']),
        ChecklistFailed: ({ error }) =>
          h.p([h.Role('alert'), h.Style(styles.error)], [
            `checklist error: ${error}`,
          ]),
        ChecklistLoaded: ({ items }) => {
          const rows = shownChecklist(items, selected.cardId, board.ops)
          const doneCount = Array.filter(
            rows,
            row => row._tag === 'SavedItem' && row.item.done,
          ).length
          return h.div(
            [],
            [
              h.ul([h.Style(styles.list)], Array.map(rows, row => itemRow(row, h))),
              h.p([testId(h, 'progress')], [`${doneCount}/${rows.length} done`]),
            ],
          )
        },
      }),
    ],
  )

const itemRow = (row: ShownItem, h: H): Html =>
  row._tag === 'SavedItem'
    ? h.keyed('li')(
        `item-${row.item.id}`,
        [h.Style(styles.row)],
        [
          h.span(
            [testId(h, 'item'), h.Style({ flex: '1 1 auto' })],
            [`${row.item.done ? '[x]' : '[ ]'} ${row.item.text}`],
          ),
          h.button(
            [
              testId(h, 'toggle'),
              h.Type('button'),
              h.OnClick(Message.ClickedToggleItem({ itemId: row.item.id })),
            ],
            ['toggle'],
          ),
        ],
      )
    : h.keyed('li')(
        `adding-item-${row.opId}`,
        [h.Style(styles.row)],
        [
          h.span(
            [testId(h, 'item'), h.Style(styles.pending)],
            [`[ ] ${row.text} (adding…)`],
          ),
        ],
      )

// ARCHIVE

const archiveView = (archive: Archive, h: H): Html =>
  h.div(
    [],
    [
      h.h2([h.Style({ 'font-size': '18px' })], ['Archive']),
      errorLine(Option.none(), archive.maybeRestoreError, 'restore error', h),
      h.section(
        [testId(h, 'archived'), h.AriaLabel('Archived cards')],
        [
          ArchiveList.match(archive.list, {
            ArchiveLoading: () => h.p([], ['loading archive']),
            ArchiveFailed: ({ error }) =>
              h.div(
                [],
                [
                  h.p([h.Role('alert'), h.Style(styles.error)], [
                    `archive error: ${error}`,
                  ]),
                  h.button(
                    [
                      testId(h, 'retry-archive'),
                      h.Type('button'),
                      h.OnClick(Message.ClickedRetryArchive()),
                    ],
                    ['retry'],
                  ),
                ],
              ),
            ArchiveLoaded: ({ cards }) => {
              const visible = Array.filter(
                cards,
                card =>
                  !Array.some(
                    archive.restoring,
                    restore => restore.cardId === card.id,
                  ),
              )
              return Array.match(visible, {
                onEmpty: () => h.p([], ['nothing archived']),
                onNonEmpty: rows =>
                  h.ul(
                    [h.Style(styles.list)],
                    Array.map(rows, card =>
                      h.keyed('li')(
                        `archived-${card.id}`,
                        [h.Style(styles.row)],
                        [
                          h.span(
                            [testId(h, 'archived-card'), h.Style({ flex: '1 1 auto' })],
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
                        ],
                      ),
                    ),
                  ),
              })
            },
          }),
        ],
      ),
    ],
  )
