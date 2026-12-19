import { Array, Option } from 'effect'
import type { Document, Html, HtmlBuilder } from 'foldkit/html'

import {
  type Destination,
  type Direction,
  type Located,
  canMoveInto,
  destinationFor,
  directions,
  isColumnLoaded,
  selectedLocated,
} from './board'
import {
  ArchivedCard,
  Card,
  ChecklistItem,
  columnNames,
} from './domain'
import { Message } from './message'
import {
  Archive,
  ArchiveLoad,
  Board,
  Checklist,
  ColumnModel,
  Load,
  Model,
  Page,
} from './model'

const tabClass = 'px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-100'
const buttonClass = 'px-3 py-1 rounded-md bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-40'
const panelClass = 'rounded-lg bg-white p-4 shadow-sm border border-slate-200'

const testId = (id: string) => (h: HtmlBuilder<Message>) => h.DataAttribute('testid', id)

const moveMessages: Record<Direction, (key: number) => Message> = {
  left: key => Message.ClickedMoveLeft({ key }),
  right: key => Message.ClickedMoveRight({ key }),
  up: key => Message.ClickedMoveUp({ key }),
  down: key => Message.ClickedMoveDown({ key }),
}

const errorLine = (
  h: HtmlBuilder<Message>,
  testid: string,
  label: string,
  maybeError: Option.Option<string>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error => h.p([testId(testid)(h), h.Class('text-sm text-red-700')], [`${label}: ${error}`]),
  })

const cardLabel = (card: Card): string =>
  Option.match(card.maybeId, {
    onNone: () => card.title,
    onSome: id => `#${id} ${card.title}`,
  })

const savedFace = (h: HtmlBuilder<Message>, card: Card, id: number): Html =>
  h.button(
    [
      testId('card')(h),
      h.OnClick(Message.SelectedCard({ key: card.key })),
      h.Class('flex-1 text-left px-3 py-2 rounded-md bg-slate-50 hover:bg-slate-100'),
    ],
    [`#${id} ${card.title} · ${card.done}/${card.total}`],
  )

const pendingFace = (h: HtmlBuilder<Message>, card: Card): Html =>
  h.div(
    [testId('card')(h), h.Class('flex-1 px-3 py-2 rounded-md bg-slate-50 text-slate-500')],
    [`${card.title} (adding…)`],
  )

const cardFace = (h: HtmlBuilder<Message>, card: Card): Html =>
  Option.match(card.maybeId, {
    onNone: () => pendingFace(h, card),
    onSome: id => savedFace(h, card, id),
  })

const moveButton = (
  h: HtmlBuilder<Message>,
  board: Board,
  located: Located,
  direction: Direction,
  destination: Destination,
): Html =>
  h.button(
    [
      testId(direction)(h),
      h.OnClick(moveMessages[direction](located.card.key)),
      h.Disabled(!canMoveInto(board, located.column, destination.column)),
      h.Class(buttonClass),
    ],
    [direction],
  )

const moveButtons = (h: HtmlBuilder<Message>, board: Board, located: Located): ReadonlyArray<Html> =>
  Option.match(located.card.maybeId, {
    onNone: () => [],
    onSome: () =>
      Array.flatMap(directions, direction =>
        Option.match(destinationFor(board, located, direction), {
          onNone: () => [],
          onSome: destination => [
            moveButton(h, board, located, direction, destination),
          ],
        }),
      ),
  })

const cardRow = (
  h: HtmlBuilder<Message>,
  board: Board,
  located: Located,
): Html =>
  h.keyed('li')(
    String(located.card.key),
    [h.Class('flex items-center gap-2')],
    [cardFace(h, located.card), ...moveButtons(h, board, located)],
  )

const columnBody = (
  h: HtmlBuilder<Message>,
  board: Board,
  columnModel: ColumnModel,
): Html =>
  Load.match<Html>(columnModel.load, {
    Loading: () => h.p([h.Class('text-sm text-slate-500')], ['loading']),
    Failed: ({ error }) =>
      h.div(
        [h.Class('flex flex-col gap-2')],
        [
          h.p([h.Class('text-sm text-red-700')], [`error: ${error}`]),
          h.button(
            [
              testId(`retry-${columnModel.column}`)(h),
              h.OnClick(Message.ClickedRetryColumn({ column: columnModel.column })),
              h.Class(buttonClass),
            ],
            ['Retry'],
          ),
        ],
      ),
    Loaded: () =>
      h.ul(
        [h.Class('flex flex-col gap-2')],
        Array.map(columnModel.cards, (card, index) =>
          cardRow(h, board, {
            column: columnModel.column,
            index,
            card,
          }),
        ),
      ),
  })

const headingText = (columnModel: ColumnModel): string => {
  const name = columnNames[columnModel.column]
  return Load.match<string>(columnModel.load, {
    Loading: () => name,
    Failed: () => name,
    Loaded: () => `${name} (${columnModel.cards.length})`,
  })
}

const addCardForm = (h: HtmlBuilder<Message>, board: Board): Html =>
  h.div(
    [h.Class('flex flex-col gap-2 pt-2 border-t border-slate-200')],
    [
      h.input([
        testId('new-card')(h),
        h.Value(board.newCardTitle),
        h.Placeholder('New card title'),
        h.OnInput(value => Message.UpdatedNewCardTitle({ value })),
        h.Class('px-3 py-1 rounded-md border border-slate-300'),
      ]),
      h.button(
        [
          testId('add-card')(h),
          h.OnClick(Message.ClickedAddCard()),
          h.Disabled(!isColumnLoaded(board, 'todo')),
          h.Class(buttonClass),
        ],
        ['Add card'],
      ),
      errorLine(h, 'add-error', 'add error', board.maybeAddError),
    ],
  )

const columnView = (h: HtmlBuilder<Message>, board: Board, columnModel: ColumnModel): Html =>
  h.section(
    [testId(`col-${columnModel.column}`)(h), h.Class(`${panelClass} flex flex-col gap-3 min-h-40`)],
    [
      h.h2(
        [testId(`head-${columnModel.column}`)(h), h.Class('font-semibold text-slate-800')],
        [headingText(columnModel)],
      ),
      columnBody(h, board, columnModel),
      columnModel.column === 'todo' ? addCardForm(h, board) : h.empty,
    ],
  )

const boardColumns = (h: HtmlBuilder<Message>, board: Board): Html =>
  h.div(
    [h.Class('grid grid-cols-3 gap-4')],
    Array.map(board.columns, columnModel => columnView(h, board, columnModel)),
  )

const checklistRow = (h: HtmlBuilder<Message>, item: ChecklistItem): Html => {
  const mark = item.done ? '[x]' : '[ ]'
  const pending = Option.isNone(item.maybeId)
  return h.keyed('li')(
    String(item.key),
    [h.Class('flex items-center gap-2')],
    [
      h.span(
        [testId('item')(h)],
        [pending ? `${mark} ${item.text} (adding…)` : `${mark} ${item.text}`],
      ),
      ...Option.match(item.maybeId, {
        onNone: () => [],
        onSome: () => [
          h.button(
            [testId('toggle')(h), h.OnClick(Message.ClickedToggleItem({ key: item.key })), h.Class(buttonClass)],
            ['toggle'],
          ),
        ],
      }),
    ],
  )
}

const checklistView = (h: HtmlBuilder<Message>, board: Board): Html =>
  Checklist.match<Html>(board.checklist, {
    NotSelected: () => h.empty,
    Loading: () =>
      h.section([testId('checklist')(h)], [h.p([], ['loading checklist'])]),
    Failed: ({ error }) =>
      h.section([testId('checklist')(h)], [h.p([], [`checklist error: ${error}`])]),
    Loaded: ({ items }) => {
      const doneCount = Array.filter(items, item => item.done).length
      return h.section(
        [testId('checklist')(h), h.Class('flex flex-col gap-2')],
        [
          h.ul(
            [h.Class('flex flex-col gap-1')],
            Array.map(items, item => checklistRow(h, item)),
          ),
          h.p([testId('progress')(h)], [`${doneCount}/${items.length} done`]),
        ],
      )
    },
  })

const detailBody = (h: HtmlBuilder<Message>, board: Board, located: Located): ReadonlyArray<Html> => [
  h.h2([h.Class('text-lg font-semibold')], [cardLabel(located.card)]),
  h.p([h.Class('text-sm text-slate-600')], [`in ${columnNames[located.column]}`]),
  h.div(
    [h.Class('flex gap-2 items-center')],
    [
      h.input([
        testId('title-input')(h),
        h.Value(board.renameDraft),
        h.OnInput(value => Message.UpdatedRenameDraft({ value })),
        h.Class('px-3 py-1 rounded-md border border-slate-300 flex-1'),
      ]),
      h.button([testId('rename')(h), h.OnClick(Message.ClickedRename()), h.Class(buttonClass)], ['rename']),
      h.button([testId('archive')(h), h.OnClick(Message.ClickedArchive()), h.Class(buttonClass)], ['archive']),
    ],
  ),
  errorLine(h, 'rename-error', 'rename error', board.maybeRenameError),
  checklistView(h, board),
  h.div(
    [h.Class('flex gap-2 items-center')],
    [
      h.input([
        testId('item-input')(h),
        h.Value(board.itemDraft),
        h.OnInput(value => Message.UpdatedItemDraft({ value })),
        h.Class('px-3 py-1 rounded-md border border-slate-300 flex-1'),
      ]),
      h.button(
        [
          testId('add-item')(h),
          h.OnClick(Message.ClickedAddItem()),
          h.Disabled(board.checklist._tag !== 'Loaded'),
          h.Class(buttonClass),
        ],
        ['add item'],
      ),
    ],
  ),
  errorLine(h, 'item-error', 'item error', board.maybeItemError),
]

const detailView = (h: HtmlBuilder<Message>, board: Board): Html =>
  h.section(
    [testId('detail')(h), h.Class(`${panelClass} flex flex-col gap-3`)],
    Option.match(selectedLocated(board), {
      onNone: () => [h.p([h.Class('text-slate-500')], ['select a card'])],
      onSome: located => detailBody(h, board, located),
    }),
  )

const boardView = (h: HtmlBuilder<Message>, board: Board): Html =>
  h.div(
    [h.Class('flex flex-col gap-6')],
    [
      boardColumns(h, board),
      errorLine(h, 'move-error', 'move error', board.maybeMoveError),
      errorLine(h, 'archive-error', 'archive error', board.maybeArchiveError),
      detailView(h, board),
    ],
  )

const archiveRow = (h: HtmlBuilder<Message>, card: ArchivedCard): Html =>
  h.keyed('li')(
    String(card.id),
    [h.Class('flex items-center gap-2')],
    [
      h.span([testId('archived-card')(h), h.Class('flex-1')], [`#${card.id} ${card.title}`]),
      h.button(
        [
          testId('restore')(h),
          h.OnClick(Message.ClickedRestore({ id: card.id })),
          h.Class(buttonClass),
        ],
        ['restore'],
      ),
    ],
  )

const archiveView = (h: HtmlBuilder<Message>, archive: Archive): Html =>
  h.div(
    [h.Class('flex flex-col gap-3')],
    [
      ArchiveLoad.match<Html>(archive.load, {
        Loading: () =>
          h.section([testId('archived')(h), h.Class(panelClass)], [h.p([], ['loading archive'])]),
        Failed: ({ error }) =>
          h.section([testId('archived')(h), h.Class(panelClass)], [h.p([], [`archive error: ${error}`])]),
        Loaded: ({ cards }) =>
          h.section(
            [testId('archived')(h), h.Class(panelClass)],
            [h.ul([h.Class('flex flex-col gap-2')], Array.map(cards, card => archiveRow(h, card)))],
          ),
      }),
      errorLine(h, 'restore-error', 'restore error', archive.maybeRestoreError),
    ],
  )

const tabs = (h: HtmlBuilder<Message>, page: Page): Html => {
  const onBoardPage = page._tag === 'BoardPage'
  return h.nav(
    [h.Class('flex gap-2')],
    [
      h.button(
        [
          testId('tab-board')(h),
          h.OnClick(Message.ClickedBoardTab()),
          h.Class(`${tabClass} ${onBoardPage ? 'font-semibold' : ''}`),
        ],
        ['Board'],
      ),
      h.button(
        [
          testId('tab-archive')(h),
          h.OnClick(Message.ClickedArchiveTab()),
          h.Class(`${tabClass} ${onBoardPage ? '' : 'font-semibold'}`),
        ],
        ['Archive'],
      ),
    ],
  )
}

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('min-h-screen bg-slate-100 p-6 flex flex-col gap-6 text-slate-900')],
    [
      h.h1([h.Class('text-2xl font-bold')], ['Sprint board']),
      tabs(h, model.page),
      Page.match<Html>(model.page, {
        BoardPage: ({ board }) => boardView(h, board),
        ArchivePage: ({ archive }) => archiveView(h, archive),
      }),
    ],
  ),
})
