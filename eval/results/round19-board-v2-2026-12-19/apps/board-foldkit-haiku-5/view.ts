import { Option } from 'effect'
import { type Document, type Html, type HtmlBuilder } from 'foldkit/html'

import { isLoaded, columnCards, locateCard, moveTargetOf } from './board'
import { Message } from './message'
import {
  Archive,
  ArchivedList,
  Board,
  BoardCard,
  Checklist,
  ChecklistItem,
  Column,
  ColumnState,
  Direction,
  Model,
  MoveTarget,
  Page,
  Selection,
  columnTitle,
} from './model'

// VIEW

const directions: ReadonlyArray<Direction> = ['left', 'right', 'up', 'down']

const flexRow = { display: 'flex', alignItems: 'center', gap: '6px' }

const doneCount = (items: ReadonlyArray<ChecklistItem>): number =>
  items.filter(item =>
    ChecklistItem.match<boolean>(item, {
      Saved: saved => saved.done,
      Adding: () => false,
    }),
  ).length

const moveButton = (
  board: Board,
  position: Readonly<{ column: Column; index: number }>,
  cardId: number,
  direction: Direction,
  h: HtmlBuilder<Message>,
): Html =>
  MoveTarget.match<Html>(moveTargetOf(board, position, direction), {
    Hidden: () => h.empty,
    Blocked: () =>
      h.button(
        [h.DataAttribute('testid', direction), h.Disabled(true)],
        [direction],
      ),
    Allowed: () =>
      h.button(
        [
          h.DataAttribute('testid', direction),
          h.OnClick(Message.ClickedMoveCard({ cardId, direction })),
        ],
        [direction],
      ),
  })

const cardView = (
  board: Board,
  column: Column,
  index: number,
  card: BoardCard,
  h: HtmlBuilder<Message>,
): Html =>
  BoardCard.match<Html>(card, {
    Saved: saved =>
      h.keyed('li')(`card-${saved.id}`, [h.Style(flexRow)], [
        h.div(
          [
            h.DataAttribute('testid', 'card'),
            h.OnClick(Message.ClickedCard({ cardId: saved.id })),
          ],
          [`#${saved.id} ${saved.title} · ${saved.done}/${saved.total}`],
        ),
        ...directions.map(direction =>
          moveButton(board, { column, index }, saved.id, direction, h),
        ),
      ]),
    Adding: adding =>
      h.keyed('li')(`adding-${adding.localId}`, [h.Style(flexRow)], [
        h.div(
          [h.DataAttribute('testid', 'card')],
          [`${adding.title} (adding…)`],
        ),
      ]),
  })

const addForm = (board: Board, h: HtmlBuilder<Message>): Html =>
  h.div([], [
    h.input([
      h.DataAttribute('testid', 'new-card'),
      h.Value(board.newCardTitle),
      h.OnInput(value => Message.UpdatedNewCardTitle({ value })),
    ]),
    h.button(
      [
        h.DataAttribute('testid', 'add-card'),
        h.Disabled(!isLoaded(board.columns.todo)),
        h.OnClick(Message.ClickedAddCard()),
      ],
      ['add'],
    ),
    Option.match(board.addError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p([h.DataAttribute('testid', 'add-error')], [`add error: ${error}`]),
    }),
  ])

const columnView = (
  board: Board,
  column: Column,
  h: HtmlBuilder<Message>,
): Html => {
  const state = board.columns[column]
  const heading = ColumnState.match<string>(state, {
    Loading: () => columnTitle[column],
    Failed: () => columnTitle[column],
    Loaded: ({ cards }) => `${columnTitle[column]} (${cards.length})`,
  })
  const body = ColumnState.match<Html>(state, {
    Loading: () => h.p([], ['loading']),
    Failed: ({ error }) =>
      h.div([], [
        h.p([], [`error: ${error}`]),
        h.button(
          [
            h.DataAttribute('testid', `retry-${column}`),
            h.OnClick(Message.ClickedRetryFetchCards({ column })),
          ],
          ['retry'],
        ),
      ]),
    Loaded: () =>
      h.ul(
        [],
        columnCards(state).map((card, index) =>
          cardView(board, column, index, card, h),
        ),
      ),
  })
  return h.section([h.DataAttribute('testid', `col-${column}`)], [
    h.h2([h.DataAttribute('testid', `head-${column}`)], [heading]),
    body,
    column === 'todo' ? addForm(board, h) : h.empty,
  ])
}

const itemView = (item: ChecklistItem, h: HtmlBuilder<Message>): Html =>
  ChecklistItem.match<Html>(item, {
    Saved: saved =>
      h.keyed('li')(`item-${saved.id}`, [h.Style(flexRow)], [
        h.span(
          [h.DataAttribute('testid', 'item')],
          [`[${saved.done ? 'x' : ' '}] ${saved.text}`],
        ),
        h.button(
          [
            h.DataAttribute('testid', 'toggle'),
            h.OnClick(Message.ClickedToggleItem({ itemId: saved.id, done: !saved.done })),
          ],
          ['toggle'],
        ),
      ]),
    Adding: adding =>
      h.keyed('li')(`adding-${adding.localId}`, [h.Style(flexRow)], [
        h.span(
          [h.DataAttribute('testid', 'item')],
          [`[ ] ${adding.text} (adding…)`],
        ),
      ]),
  })

const checklistView = (
  selected: Extract<Selection, { readonly _tag: 'Selected' }>,
  h: HtmlBuilder<Message>,
): Html =>
  h.div([h.DataAttribute('testid', 'checklist')], [
    Checklist.match<Html>(selected.checklist, {
      Loading: () => h.p([], ['loading checklist']),
      Failed: ({ error }) => h.p([], [`checklist error: ${error}`]),
      Loaded: ({ items }) =>
        h.div([], [
          h.ul([], items.map(item => itemView(item, h))),
          h.p(
            [h.DataAttribute('testid', 'progress')],
            [`${doneCount(items)}/${items.length} done`],
          ),
        ]),
    }),
  ])

const selectedView = (
  board: Board,
  selected: Extract<Selection, { readonly _tag: 'Selected' }>,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(locateCard(board, selected.cardId), {
    onNone: () => h.p([], ['select a card']),
    onSome: ({ column, card }) =>
      BoardCard.match<Html>(card, {
        Saved: saved =>
          h.div([], [
            h.h2([], [`#${saved.id} ${saved.title}`]),
            h.p([], [`in ${columnTitle[column]}`]),
            h.div([], [
              h.input([
                h.DataAttribute('testid', 'title-input'),
                h.Value(selected.renameInput),
                h.OnInput(value => Message.UpdatedRenameInput({ value })),
              ]),
              h.button(
                [
                  h.DataAttribute('testid', 'rename'),
                  h.OnClick(Message.ClickedRenameCard()),
                ],
                ['rename'],
              ),
            ]),
            Option.match(selected.renameError, {
              onNone: () => h.empty,
              onSome: error => h.p([], [`rename error: ${error}`]),
            }),
            h.button(
              [
                h.DataAttribute('testid', 'archive'),
                h.OnClick(Message.ClickedArchiveCard()),
              ],
              ['archive'],
            ),
            checklistView(selected, h),
            h.div([], [
              h.input([
                h.DataAttribute('testid', 'item-input'),
                h.Value(selected.itemInput),
                h.OnInput(value => Message.UpdatedItemInput({ value })),
              ]),
              h.button(
                [
                  h.DataAttribute('testid', 'add-item'),
                  h.Disabled(!isLoadedChecklist(selected)),
                  h.OnClick(Message.ClickedAddItem()),
                ],
                ['add item'],
              ),
              Option.match(selected.itemError, {
                onNone: () => h.empty,
                onSome: error => h.p([], [`item error: ${error}`]),
              }),
            ]),
          ]),
        Adding: () => h.p([], ['select a card']),
      }),
  })

const isLoadedChecklist = (
  selected: Extract<Selection, { readonly _tag: 'Selected' }>,
): boolean =>
  Checklist.match<boolean>(selected.checklist, {
    Loading: () => false,
    Failed: () => false,
    Loaded: () => true,
  })

const boardView = (board: Board, h: HtmlBuilder<Message>): Html =>
  h.div([], [
    h.div(
      [h.DataAttribute('testid', 'columns')],
      [
        columnView(board, 'todo', h),
        columnView(board, 'doing', h),
        columnView(board, 'done', h),
      ],
    ),
    Option.match(board.moveError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p([h.DataAttribute('testid', 'move-error')], [`move error: ${error}`]),
    }),
    Option.match(board.archiveError, {
      onNone: () => h.empty,
      onSome: error =>
        h.p([h.DataAttribute('testid', 'archive-error')], [`archive error: ${error}`]),
    }),
    h.section([h.DataAttribute('testid', 'detail')], [
      Selection.match<Html>(board.selection, {
        Unselected: () => h.p([], ['select a card']),
        Selected: selected => selectedView(board, selected, h),
      }),
    ]),
  ])

const archiveView = (archive: Archive, h: HtmlBuilder<Message>): Html =>
  h.div([], [
    h.section([h.DataAttribute('testid', 'archived')], [
      ArchivedList.match<Html>(archive.archived, {
        Loading: () => h.p([], ['loading archive']),
        Failed: ({ error }) => h.p([], [`archive error: ${error}`]),
        Loaded: ({ cards }) =>
          h.ul(
            [],
            cards.map(card =>
              h.keyed('li')(`archived-${card.id}`, [h.Style(flexRow)], [
                h.span(
                  [h.DataAttribute('testid', 'archived-card')],
                  [`#${card.id} ${card.title}`],
                ),
                h.button(
                  [
                    h.DataAttribute('testid', 'restore'),
                    h.OnClick(Message.ClickedRestoreCard({ cardId: card.id })),
                  ],
                  ['restore'],
                ),
              ]),
            ),
          ),
      }),
    ]),
    Option.match(archive.restoreError, {
      onNone: () => h.empty,
      onSome: error => h.p([h.DataAttribute('testid', 'restore-error')], [`restore error: ${error}`]),
    }),
  ])

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div([], [
    h.nav([], [
      h.button(
        [
          h.DataAttribute('testid', 'tab-board'),
          h.OnClick(Message.ClickedBoardTab()),
        ],
        ['Board'],
      ),
      h.button(
        [
          h.DataAttribute('testid', 'tab-archive'),
          h.OnClick(Message.ClickedArchiveTab()),
        ],
        ['Archive'],
      ),
    ]),
    Page.match<Html>(model.page, {
      Board: board => boardView(board, h),
      Archive: archive => archiveView(archive, h),
    }),
  ]),
})
