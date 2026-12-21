import { Array, Option } from 'effect'
import { Document, Html, HtmlBuilder } from 'foldkit/html'

import { canEnter, destinationOf, isLoaded, locate, Located } from './domain'
import { Message } from './message'
import {
  ArchivePage,
  ArchiveStatus,
  BoardCard,
  BoardPage,
  ChecklistItem,
  ChecklistStatus,
  ColumnSlot,
  ColumnStatus,
  Column,
  Detail,
  Direction,
  Model,
  Page,
} from './model'

// VIEW

const DIRECTIONS: ReadonlyArray<Direction> = ['left', 'right', 'up', 'down']

const columnName = (column: Column): string =>
  column === 'todo' ? 'To do' : column === 'doing' ? 'Doing' : 'Done'

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div([h.Class('min-h-screen bg-slate-50 p-6 flex flex-col gap-6')], [
    tabs(model, h),
    Page.match<Html>(model.page, {
      Board: ({ board }) => boardPage(board, h),
      Archive: ({ archive }) => archivePage(archive, h),
    }),
  ]),
})

const tabs = (model: Model, h: HtmlBuilder<Message>): Html =>
  h.div([h.Class('flex gap-2')], [
    h.button(
      [
        h.DataAttribute('testid', 'tab-board'),
        h.OnClick(Message.ClickedBoardTab()),
        h.Class(tabStyle(Page.match<boolean>(model.page, { Board: () => true, Archive: () => false }))),
      ],
      ['Board'],
    ),
    h.button(
      [
        h.DataAttribute('testid', 'tab-archive'),
        h.OnClick(Message.ClickedArchiveTab()),
        h.Class(tabStyle(Page.match<boolean>(model.page, { Board: () => false, Archive: () => true }))),
      ],
      ['Archive'],
    ),
  ])

const tabStyle = (active: boolean): string =>
  active
    ? 'px-4 py-2 rounded bg-slate-900 text-white'
    : 'px-4 py-2 rounded bg-white border border-slate-300 text-slate-800'

// BOARD VIEW

const boardPage = (board: BoardPage, h: HtmlBuilder<Message>): Html =>
  h.div([h.Class('flex flex-col gap-4')], [
    Option.match(board.maybeMoveError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p([h.DataAttribute('testid', 'move-error'), h.Class('text-red-700')], [`move error: ${error}`]),
    }),
    h.div([h.Class('flex flex-col lg:flex-row gap-6 items-start')], [
      h.div(
        [h.Class('grid grid-cols-1 md:grid-cols-3 gap-4 flex-1 w-full')],
        Array.map(board.columns, slot =>
          h.keyed('div')(slot.name, [h.DataAttribute('testid', `col-${slot.name}`), h.Class('bg-white rounded p-3 flex flex-col gap-2')], [
            columnView(board, slot, h),
          ]),
        ),
      ),
      h.div([h.Class('w-full lg:w-80 flex flex-col gap-2')], [
        Option.match(board.maybeArchiveError, {
          onNone: () => h.empty,
          onSome: error =>
            h.p([h.DataAttribute('testid', 'archive-error'), h.Class('text-red-700')], [`archive error: ${error}`]),
        }),
        detailView(board, h),
      ]),
    ]),
  ])

const headingText = (slot: ColumnSlot): string => {
  const name = columnName(slot.name)
  return ColumnStatus.match<string>(slot.status, {
    Loading: () => name,
    Failed: () => name,
    Loaded: () => `${name} (${slot.cards.length})`,
  })
}

const columnView = (board: BoardPage, slot: ColumnSlot, h: HtmlBuilder<Message>): Html =>
  h.div([h.Class('flex flex-col gap-2')], [
    h.h2([h.DataAttribute('testid', `head-${slot.name}`), h.Class('font-semibold')], [headingText(slot)]),
    slot.name === 'todo' ? addCardForm(board, h) : h.empty,
    ColumnStatus.match<Html>(slot.status, {
      Loading: () => h.p([h.DataAttribute('testid', 'col-loading')], ['loading']),
      Failed: ({ error }) =>
        h.div([h.Class('flex flex-col gap-2 items-start')], [
          h.p([], [`error: ${error}`]),
          h.button(
            [h.DataAttribute('testid', `retry-${slot.name}`), h.OnClick(Message.ClickedRetryColumn({ column: slot.name }))],
            ['retry'],
          ),
        ]),
      Loaded: () =>
        h.ul(
          [h.Class('flex flex-col gap-2')],
          Array.map(slot.cards, (card, index) =>
            cardRow(board, { column: slot.name, index, card }, h),
          ),
        ),
    }),
  ])

const addCardForm = (board: BoardPage, h: HtmlBuilder<Message>): Html =>
  h.div([h.Class('flex flex-col gap-2')], [
    h.div([h.Class('flex gap-2')], [
      h.input([
        h.Id('new-card'),
        h.DataAttribute('testid', 'new-card'),
        h.Placeholder('Card title'),
        h.Value(board.newCardInput),
        h.OnInput(value => Message.UpdatedNewCardInput({ value })),
        h.Class('border rounded px-2 py-1 flex-1 min-w-0'),
      ]),
      h.button(
        [
          h.DataAttribute('testid', 'add-card'),
          h.OnClick(Message.ClickedAddCard()),
          h.Disabled(!isLoaded(board, 'todo')),
          h.Class('px-3 py-1 rounded bg-slate-900 text-white disabled:opacity-40'),
        ],
        ['add'],
      ),
    ]),
    Option.match(board.maybeAddError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p([h.DataAttribute('testid', 'add-error'), h.Class('text-red-700')], [`add error: ${error}`]),
    }),
  ])

const cardRow = (board: BoardPage, located: Located, h: HtmlBuilder<Message>): Html => {
  const { card } = located
  return h.keyed('li')(card.key, [h.Class('flex items-center gap-2')], [
    cardElement(card, h),
    ...Option.match(card.maybeId, {
      onNone: () => [],
      onSome: id => DIRECTIONS.map(direction => moveButton(board, located, id, direction, h)),
    }),
  ])
}

const cardElement = (card: BoardCard, h: HtmlBuilder<Message>): Html =>
  Option.match(card.maybeId, {
    onNone: () =>
      h.div([h.DataAttribute('testid', 'card'), h.Class('flex-1 px-2 py-1 border rounded text-left')], [
        `${card.title} (adding…)`,
      ]),
    onSome: id =>
      h.button(
        [
          h.DataAttribute('testid', 'card'),
          h.OnClick(Message.ClickedSelectCard({ id })),
          h.Class('flex-1 px-2 py-1 border rounded text-left bg-white'),
        ],
        [`#${id} ${card.title} · ${card.done}/${card.total}`],
      ),
  })

const moveButton = (
  board: BoardPage,
  located: Located,
  id: number,
  direction: Direction,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(destinationOf(board, located, direction), {
    onNone: () => h.empty,
    onSome: destination =>
      h.button(
        [
          h.DataAttribute('testid', direction),
          h.OnClick(Message.ClickedMoveCard({ id, direction })),
          h.Disabled(!canEnter(board, located.column, destination.column)),
          h.Class('px-2 py-1 border rounded text-xs disabled:opacity-40'),
        ],
        [direction],
      ),
  })

// DETAIL VIEW

const detailView = (board: BoardPage, h: HtmlBuilder<Message>): Html => {
  const { detail } = board
  return h.div(
    [h.DataAttribute('testid', 'detail'), h.Class('bg-white rounded p-4 flex flex-col gap-3 w-full')],
    [
      Option.match(detail.maybeSelectedId, {
        onNone: () => h.p([], ['select a card']),
        onSome: id =>
          Option.match(locate(board, id), {
            onNone: () => h.p([], ['select a card']),
            onSome: located => selectedDetail(board, id, located, h),
          }),
      }),
    ],
  )
}

const selectedDetail = (
  board: BoardPage,
  id: number,
  located: Located,
  h: HtmlBuilder<Message>,
): Html => {
  const { detail } = board
  return h.div([h.Class('flex flex-col gap-3')], [
    h.h3([h.Class('font-semibold')], [`#${id} ${located.card.title}`]),
    h.p([], [`in ${columnName(located.column)}`]),
    h.div([h.Class('flex gap-2')], [
      h.input([
        h.DataAttribute('testid', 'title-input'),
        h.Value(detail.titleInput),
        h.OnInput(value => Message.UpdatedTitleInput({ value })),
        h.Class('border rounded px-2 py-1 flex-1 min-w-0'),
      ]),
      h.button(
        [h.DataAttribute('testid', 'rename'), h.OnClick(Message.ClickedRename()), h.Class('px-3 py-1 rounded border')],
        ['rename'],
      ),
    ]),
    Option.match(detail.maybeRenameError, {
      onNone: () => h.empty,
      onSome: error => h.p([h.Class('text-red-700')], [`rename error: ${error}`]),
    }),
    h.button(
      [h.DataAttribute('testid', 'archive'), h.OnClick(Message.ClickedArchiveCard()), h.Class('px-3 py-1 rounded border self-start')],
      ['archive'],
    ),
    checklistView(detail, h),
    Option.match(detail.maybeItemError, {
      onNone: () => h.empty,
      onSome: error => h.p([h.Class('text-red-700')], [`item error: ${error}`]),
    }),
  ])
}

const checklistView = (detail: Detail, h: HtmlBuilder<Message>): Html =>
  h.div([h.Class('flex flex-col gap-2')], [
    ChecklistStatus.match<Html>(detail.checklist, {
      Loading: () => h.p([h.DataAttribute('testid', 'checklist')], ['loading checklist']),
      Failed: ({ error }) => h.p([h.DataAttribute('testid', 'checklist')], [`checklist error: ${error}`]),
      Loaded: ({ items }) =>
        h.div([h.DataAttribute('testid', 'checklist'), h.Class('flex flex-col gap-2')], [
          h.ul(
            [h.Class('flex flex-col gap-1')],
            Array.map(items, item => itemRow(item, h)),
          ),
          h.p([h.DataAttribute('testid', 'progress')], [progressText(items)]),
          h.div([h.Class('flex gap-2')], [
            h.input([
              h.DataAttribute('testid', 'item-input'),
              h.Value(detail.itemInput),
              h.OnInput(value => Message.UpdatedItemInput({ value })),
              h.Class('border rounded px-2 py-1 flex-1 min-w-0'),
            ]),
            h.button(
              [h.DataAttribute('testid', 'add-item'), h.OnClick(Message.ClickedAddItem()), h.Class('px-3 py-1 rounded border')],
              ['add item'],
            ),
          ]),
        ]),
    }),
  ])

const progressText = (items: ReadonlyArray<ChecklistItem>): string =>
  `${Array.filter(items, item => item.done).length}/${items.length} done`

const itemRow = (item: ChecklistItem, h: HtmlBuilder<Message>): Html =>
  h.keyed('li')(item.key, [h.Class('flex items-center gap-2')], [
    h.span([h.DataAttribute('testid', 'item')], [itemText(item)]),
    Option.match(item.maybeId, {
      onNone: () => h.empty,
      onSome: itemId =>
        h.button(
          [
            h.DataAttribute('testid', 'toggle'),
            h.OnClick(Message.ClickedToggleItem({ itemId, done: !item.done })),
            h.Class('px-2 py-1 border rounded text-xs'),
          ],
          ['toggle'],
        ),
    }),
  ])

const itemText = (item: ChecklistItem): string =>
  Option.match(item.maybeId, {
    onNone: () => `[ ] ${item.text} (adding…)`,
    onSome: () => `${item.done ? '[x]' : '[ ]'} ${item.text}`,
  })

// ARCHIVE VIEW

const archivePage = (archive: ArchivePage, h: HtmlBuilder<Message>): Html =>
  h.div([h.DataAttribute('testid', 'archive-page'), h.Class('flex flex-col gap-3 bg-white rounded p-4')], [
    h.h2([h.Class('font-semibold')], ['Archive']),
    h.div([h.DataAttribute('testid', 'archived')], [
      ArchiveStatus.match<Html>(archive.status, {
        Loading: () => h.p([], ['loading archive']),
        Failed: ({ error }) => h.p([], [`archive error: ${error}`]),
        Loaded: ({ cards }) =>
          h.ul(
            [h.Class('flex flex-col gap-2')],
            Array.map(cards, card =>
              h.keyed('li')(`archived-${card.id}`, [h.Class('flex items-center gap-2')], [
                h.span([h.DataAttribute('testid', 'archived-card')], [`#${card.id} ${card.title}`]),
                h.button(
                  [
                    h.DataAttribute('testid', 'restore'),
                    h.OnClick(Message.ClickedRestoreCard({ id: card.id })),
                    h.Class('px-2 py-1 border rounded text-xs'),
                  ],
                  ['restore'],
                ),
              ]),
            ),
          ),
      }),
    ]),
    Option.match(archive.maybeRestoreError, {
      onNone: () => h.empty,
      onSome: error => h.p([h.Class('text-red-700')], [`restore error: ${error}`]),
    }),
  ])
