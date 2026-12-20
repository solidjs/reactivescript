import { Option } from 'effect'
import { type Document, type Html, type HtmlBuilder } from 'foldkit/html'

import {
  currentSelection,
  geometricTarget,
  isMoveAllowed,
  locateId,
  type CardLocation,
} from './board'
import { Message } from './message'
import {
  ArchiveLoad,
  ArchiveState,
  BoardState,
  Card,
  ChecklistItem,
  ChecklistLoad,
  type Column,
  ColumnLoad,
  Model,
  MoveDirection,
  Selection,
} from './model'

// VIEW

const DIRECTIONS: ReadonlyArray<MoveDirection> = ['left', 'right', 'up', 'down']

const COLUMN_NAMES: Record<Column, string> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}

const testId = (h: HtmlBuilder<Message>, value: string) =>
  h.DataAttribute('testid', value)

const cardLabel = (card: Card): string =>
  Option.match(card.maybeId, {
    onNone: () => `${card.title} (adding…)`,
    onSome: id => `#${id} ${card.title} · ${card.done}/${card.total}`,
  })

const moveButtons = (
  board: BoardState,
  location: CardLocation,
  h: HtmlBuilder<Message>,
): ReadonlyArray<Html> =>
  DIRECTIONS.flatMap(direction =>
    Option.match(geometricTarget(board, location, direction), {
      onNone: (): ReadonlyArray<Html> => [],
      onSome: target => [
        h.button(
          [
            testId(h, direction),
            h.Disabled(!isMoveAllowed(board, location, target)),
            h.OnClick(
              Message.ClickedMoveCard({ key: location.card.key, direction }),
            ),
          ],
          [direction],
        ),
      ],
    }),
  )

const cardRow = (
  board: BoardState,
  location: CardLocation,
  h: HtmlBuilder<Message>,
) => {
  const { card } = location
  return h.keyed('li')(
    card.key,
    [h.Class('flex items-center gap-2')],
    [
      h.button(
        [
          testId(h, 'card'),
          h.Disabled(Option.isNone(card.maybeId)),
          h.OnClick(Message.ClickedCard({ key: card.key })),
        ],
        [cardLabel(card)],
      ),
      ...(Option.isSome(card.maybeId) ? moveButtons(board, location, h) : []),
    ],
  )
}

const columnBody = (
  board: BoardState,
  column: Column,
  h: HtmlBuilder<Message>,
) => {
  const load = board[column]
  switch (load._tag) {
    case 'Loading':
      return [h.p([testId(h, 'loading')], ['loading'])]
    case 'Failed':
      return [
        h.p([], [`error: ${load.error}`]),
        h.button(
          [
            testId(h, `retry-${column}`),
            h.OnClick(Message.ClickedRetryFetchCards({ column })),
          ],
          ['retry'],
        ),
      ]
    case 'Loaded':
      return [
        h.ul(
          [],
          load.cards.map((card, index) =>
            cardRow(board, { column, index, card }, h),
          ),
        ),
      ]
  }
}

const addForm = (board: BoardState, h: HtmlBuilder<Message>) => [
  h.input([
    testId(h, 'new-card'),
    h.Value(board.newCardTitle),
    h.OnInput(value => Message.UpdatedNewCardTitle({ value })),
  ]),
  h.button(
    [
      testId(h, 'add-card'),
      h.OnClick(Message.ClickedAddCard()),
    ],
    ['add'],
  ),
  ...(Option.isSome(board.maybeAddError)
    ? [
        h.p(
          [testId(h, 'add-error')],
          [`add error: ${board.maybeAddError.value}`],
        ),
      ]
    : []),
]

const columnView = (
  board: BoardState,
  column: Column,
  h: HtmlBuilder<Message>,
) => {
  const load = board[column]
  const count = ColumnLoad.match(load, {
    Loading: () => '',
    Failed: () => '',
    Loaded: ({ cards }) => ` (${cards.length})`,
  })
  return h.section(
    [testId(h, `col-${column}`)],
    [
      h.h2(
        [testId(h, `head-${column}`)],
        [`${COLUMN_NAMES[column]}${count}`],
      ),
      ...columnBody(board, column, h),
      ...(column === 'todo' ? addForm(board, h) : []),
    ],
  )
}

const boardErrors = (board: BoardState, h: HtmlBuilder<Message>) => [
  ...Option.match(board.maybeMoveError, {
    onNone: () => [],
    onSome: error => [
      h.p([testId(h, 'move-error')], [`move error: ${error}`]),
    ],
  }),
  ...Option.match(board.maybeArchiveError, {
    onNone: () => [],
    onSome: error => [
      h.p(
        [testId(h, 'archive-error')],
        [`archive error: ${error}`],
      ),
    ],
  }),
]

const checklistItemRow = (item: ChecklistItem, h: HtmlBuilder<Message>) => {
  const mark = item.done ? '[x]' : '[ ]'
  return h.keyed('li')(
    item.key,
    [h.Class('flex items-center gap-2')],
    [
      h.span(
        [testId(h, 'item')],
        [
          Option.match(item.maybeId, {
            onNone: () => `${mark} ${item.text} (adding…)`,
            onSome: () => `${mark} ${item.text}`,
          }),
        ],
      ),
      ...Option.match(item.maybeId, {
        onNone: () => [],
        onSome: () => [
          h.button(
            [
            testId(h, 'toggle'),
            h.OnClick(Message.ClickedToggleItem({ key: item.key })),
          ],
            ['toggle'],
          ),
        ],
      }),
    ],
  )
}

const checklistView = (
  selection: Selection,
  h: HtmlBuilder<Message>,
) =>
  ChecklistLoad.match(selection.checklist, {
    Loading: () => [h.p([testId(h, 'loading')], ['loading checklist'])],
    Failed: ({ error }) => [h.p([], [`checklist error: ${error}`])],
    Loaded: ({ items }) => {
      const doneCount = items.filter(item => item.done).length
      return [
        h.ul(
          [],
          items.map(item => checklistItemRow(item, h)),
        ),
        h.p(
          [testId(h, 'progress')],
          [`${doneCount}/${items.length} done`],
        ),
      ]
    },
  })

const detailView = (board: BoardState, h: HtmlBuilder<Message>) => {
  const selected = Option.flatMap(currentSelection(board), selection =>
    Option.map(locateId(board, selection.cardId), location => ({
      selection,
      location,
    })),
  )
  return h.aside(
    [testId(h, 'detail')],
    Option.match(selected, {
      onNone: () => [h.p([], ['select a card'])],
      onSome: ({ selection, location }) => [
        h.h2([], [`#${selection.cardId} ${location.card.title}`]),
        h.p([], [`in ${COLUMN_NAMES[location.column]}`]),
        h.input([
          testId(h, 'title-input'),
          h.Value(selection.renameInput),
          h.OnInput(value => Message.UpdatedTitleInput({ value })),
        ]),
        h.button(
          [
            testId(h, 'rename'),
            h.OnClick(Message.ClickedRename()),
          ],
          ['rename'],
        ),
        ...Option.match(selection.maybeRenameError, {
          onNone: () => [],
          onSome: error => [h.p([], [`rename error: ${error}`])],
        }),
        h.button(
          [
            testId(h, 'archive'),
            h.OnClick(Message.ClickedArchive()),
          ],
          ['archive'],
        ),
        h.section(
          [testId(h, 'checklist')],
          checklistView(selection, h),
        ),
        h.input([
          testId(h, 'item-input'),
          h.Value(selection.itemInput),
          h.OnInput(value => Message.UpdatedItemInput({ value })),
        ]),
        h.button(
          [
            testId(h, 'add-item'),
            h.OnClick(Message.ClickedAddItem()),
          ],
          ['add item'],
        ),
        ...Option.match(selection.maybeItemError, {
          onNone: () => [],
          onSome: error => [h.p([], [`item error: ${error}`])],
        }),
      ],
    }),
  )
}

const boardView = (board: BoardState, h: HtmlBuilder<Message>) => [
  h.div(
    [h.Class('grid grid-cols-3 gap-4')],
    [
      columnView(board, 'todo', h),
      columnView(board, 'doing', h),
      columnView(board, 'done', h),
    ],
  ),
  ...boardErrors(board, h),
  detailView(board, h),
]

const archiveView = (archive: ArchiveState, h: HtmlBuilder<Message>) => [
  h.section(
    [testId(h, 'archived')],
    ArchiveLoad.match(archive.archived, {
      Loading: () => [h.p([testId(h, 'loading')], ['loading archive'])],
      Failed: ({ error }) => [h.p([], [`archive error: ${error}`])],
      Loaded: ({ rows }) => [
        h.ul(
          [],
          rows.map(row =>
            h.keyed('li')(
              `archived-${row.id}`,
              [h.Class('flex items-center gap-2')],
              [
                h.span(
                  [testId(h, 'archived-card')],
                  [`#${row.id} ${row.title}`],
                ),
                h.button(
                  [
                    testId(h, 'restore'),
                    h.OnClick(Message.ClickedRestoreCard({ id: row.id })),
                  ],
                  ['restore'],
                ),
              ],
            ),
          ),
        ),
      ],
    }),
  ),
  ...Option.match(archive.maybeRestoreError, {
    onNone: () => [],
    onSome: error => [
      h.p(
        [testId(h, 'restore-error')],
        [`restore error: ${error}`],
      ),
    ],
  }),
]

const tabButton = (
  h: HtmlBuilder<Message>,
  name: 'board' | 'archive',
  label: string,
  message: Message,
  isOpen: boolean,
) =>
  h.button(
    [
      testId(h, `tab-${name}`),
      h.Disabled(isOpen),
      h.OnClick(message),
    ],
    [label],
  )

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('min-h-screen p-6 flex flex-col gap-6')],
    [
      h.nav(
        [h.Class('flex gap-2')],
        [
          tabButton(
            h,
            'board',
            'Board',
            Message.ClickedBoardTab(),
            model.page._tag === 'Board',
          ),
          tabButton(
            h,
            'archive',
            'Archive',
            Message.ClickedArchiveTab(),
            model.page._tag === 'Archive',
          ),
        ],
      ),
      ...(model.page._tag === 'Board'
        ? boardView(model.page, h)
        : archiveView(model.page, h)),
    ],
  ),
})
