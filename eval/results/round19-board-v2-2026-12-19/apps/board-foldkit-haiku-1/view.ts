import { Option } from 'effect'
import { Document, Html, HtmlBuilder } from 'foldkit/html'

import { locate, movesFor, columnTitle, columnBodyOf, type Move } from './board'
import { Message } from './message'
import {
  ArchiveList,
  ArchiveModel,
  Archived,
  BoardModel,
  Card,
  Checklist,
  ChecklistItem,
  Column,
  ColumnBody,
  ColumnStatus,
  Direction,
  Model,
  Page,
  SelectedCard,
  Selection,
} from './model'

// VIEW

const directions: ReadonlyArray<Direction> = ['left', 'right', 'up', 'down']

const directionLabel = (direction: Direction): string =>
  direction === 'left'
    ? '←'
    : direction === 'right'
      ? '→'
      : direction === 'up'
        ? '↑'
        : '↓'

const errorLine = (
  testid: string,
  maybeError: Option.Option<string>,
  prefix: string,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: message =>
      h.p([h.DataAttribute('testid', testid)], [`${prefix}${message}`]),
  })

const tabButton = (
  testid: string,
  label: string,
  message: Message,
  active: boolean,
  h: HtmlBuilder<Message>,
): Html =>
  h.button(
    [
      h.DataAttribute('testid', testid),
      h.Type('button'),
      h.OnClick(message),
      h.Class(active ? 'font-bold underline' : ''),
    ],
    [label],
  )

const tabsView = (page: Page, h: HtmlBuilder<Message>): Html => {
  const onBoard = Page.match<boolean>(page, {
    BoardPage: () => true,
    ArchivePage: () => false,
  })
  return h.nav(
    [h.Class('flex gap-4 border-b p-4')],
    [
      tabButton('tab-board', 'Board', Message.ClickedBoardTab(), onBoard, h),
      tabButton(
        'tab-archive',
        'Archive',
        Message.ClickedArchiveTab(),
        !onBoard,
        h,
      ),
    ],
  )
}

const headingOf = (column: Column, body: ColumnBody): string =>
  ColumnStatus.match<string>(body.status, {
    Loading: () => columnTitle(column),
    Failed: () => columnTitle(column),
    Loaded: () => `${columnTitle(column)} (${body.cards.length})`,
  })

const statusView = (
  column: Column,
  body: ColumnBody,
  h: HtmlBuilder<Message>,
): Html =>
  ColumnStatus.match<Html>(body.status, {
    Loading: () =>
      h.p([h.DataAttribute('testid', 'loading')], ['loading']),
    Failed: ({ message }) =>
      h.div(
        [],
        [
          h.p([], [`error: ${message}`]),
          h.button(
            [
              h.DataAttribute('testid', `retry-${column}`),
              h.Type('button'),
              h.OnClick(Message.ClickedRetryFetchCards({ column })),
            ],
            ['retry'],
          ),
        ],
      ),
    Loaded: () => h.empty,
  })

const cardElement = (id: number, card: Card, h: HtmlBuilder<Message>): Html =>
  h.div(
    [
      h.DataAttribute('testid', 'card'),
      h.OnClick(Message.ClickedCard({ id })),
    ],
    [`#${id} ${card.title} · ${card.done}/${card.total}`],
  )

const moveButton = (
  id: number,
  direction: Direction,
  maybeMove: Move | undefined,
  h: HtmlBuilder<Message>,
): Html =>
  maybeMove === undefined
    ? h.empty
    : h.button(
        [
          h.DataAttribute('testid', direction),
          h.Type('button'),
          h.Disabled(maybeMove.disabled),
          h.OnClick(Message.ClickedMoveCard({ id, direction })),
        ],
        [directionLabel(direction)],
      )

const cardRow = (
  board: BoardModel,
  column: Column,
  index: number,
  card: Card,
  h: HtmlBuilder<Message>,
): Html => {
  const moves = movesFor(board, column, index)
  return h.keyed('li')(
    String(card.key),
    [h.Class('flex items-center gap-2')],
    Option.match(card.id, {
      onNone: () => [
        h.div(
          [h.DataAttribute('testid', 'card')],
          [`${card.title} (adding…)`],
        ),
      ],
      onSome: id => [
        cardElement(id, card, h),
        ...directions.map(direction =>
          moveButton(
            id,
            direction,
            moves.find(move => move.direction === direction),
            h,
          ),
        ),
      ],
    }),
  )
}

const addCardForm = (board: BoardModel, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('mt-3 flex flex-col gap-2')],
    [
      h.input([
        h.DataAttribute('testid', 'new-card'),
        h.Value(board.draftNewCard),
        h.OnInput(text => Message.UpdatedNewCardDraft({ text })),
        h.Placeholder('New card title'),
      ]),
      h.button(
        [
          h.DataAttribute('testid', 'add-card'),
          h.Type('button'),
          h.OnClick(Message.ClickedAddCard()),
        ],
        ['Add card'],
      ),
      errorLine('add-error', board.maybeAddError, 'add error: ', h),
    ],
  )

const columnView = (
  column: Column,
  board: BoardModel,
  h: HtmlBuilder<Message>,
): Html => {
  const body = columnBodyOf(board, column)
  return h.section(
    [h.DataAttribute('testid', `col-${column}`), h.Class('flex-1 min-w-0')],
    [
      h.h2(
        [h.DataAttribute('testid', `head-${column}`)],
        [headingOf(column, body)],
      ),
      statusView(column, body, h),
      h.ul(
        [h.Class('flex flex-col gap-2')],
        body.cards.map((card, index) => cardRow(board, column, index, card, h)),
      ),
      column === 'todo' ? addCardForm(board, h) : h.empty,
    ],
  )
}

const checkbox = (done: boolean): string => (done ? '[x]' : '[ ]')

const itemRow = (
  cardId: number,
  item: ChecklistItem,
  h: HtmlBuilder<Message>,
): Html =>
  h.keyed('li')(
    String(item.key),
    [h.Class('flex items-center gap-2')],
    Option.match(item.id, {
      onNone: () => [
        h.span(
          [h.DataAttribute('testid', 'item')],
          [`${checkbox(item.done)} ${item.text} (adding…)`],
        ),
      ],
      onSome: itemId => [
        h.span(
          [h.DataAttribute('testid', 'item')],
          [`${checkbox(item.done)} ${item.text}`],
        ),
        h.button(
          [
            h.DataAttribute('testid', 'toggle'),
            h.Type('button'),
            h.OnClick(Message.ClickedToggleItem({ itemId })),
          ],
          ['toggle'],
        ),
      ],
    }),
  )

const checklistView = (selected: SelectedCard, h: HtmlBuilder<Message>): Html =>
  Checklist.match<Html>(selected.checklist, {
    Loading: () =>
      h.p([h.DataAttribute('testid', 'checklist')], ['loading checklist']),
    Failed: ({ message }) =>
      h.p(
        [h.DataAttribute('testid', 'checklist')],
        [`checklist error: ${message}`],
      ),
    Loaded: ({ items }) =>
      h.div(
        [h.DataAttribute('testid', 'checklist')],
        [
          h.ul(
            [h.Class('flex flex-col gap-1')],
            items.map(item => itemRow(selected.cardId, item, h)),
          ),
          h.p(
            [h.DataAttribute('testid', 'progress')],
            [
              `${items.filter(item => item.done).length}/${items.length} done`,
            ],
          ),
          h.div(
            [h.Class('flex gap-2')],
            [
              h.input([
                h.DataAttribute('testid', 'item-input'),
                h.Value(selected.itemDraft),
                h.OnInput(text => Message.UpdatedItemDraft({ text })),
                h.Placeholder('New item'),
              ]),
              h.button(
                [
                  h.DataAttribute('testid', 'add-item'),
                  h.Type('button'),
                  h.OnClick(Message.ClickedAddItem()),
                ],
                ['Add item'],
              ),
            ],
          ),
        ],
      ),
  })

const selectedDetail = (
  board: BoardModel,
  selected: SelectedCard,
  h: HtmlBuilder<Message>,
): Array<Html> =>
  Option.match(locate(board, selected.cardId), {
    onNone: () => [h.p([], ['select a card'])],
    onSome: ({ card, column }) => [
      h.h2([], [`#${selected.cardId} ${card.title}`]),
      h.p([], [`in ${columnTitle(column)}`]),
      h.div(
        [h.Class('flex gap-2')],
        [
          h.input([
            h.DataAttribute('testid', 'title-input'),
            h.Value(selected.renameDraft),
            h.OnInput(text => Message.UpdatedRenameDraft({ text })),
          ]),
          h.button(
            [
              h.DataAttribute('testid', 'rename'),
              h.Type('button'),
              h.OnClick(Message.ClickedRename()),
            ],
            ['Rename'],
          ),
        ],
      ),
      errorLine('rename-error', selected.maybeRenameError, 'rename error: ', h),
      h.button(
        [
          h.DataAttribute('testid', 'archive'),
          h.Type('button'),
          h.OnClick(Message.ClickedArchiveCard()),
        ],
        ['Archive'],
      ),
      checklistView(selected, h),
      errorLine('item-error', selected.maybeItemError, 'item error: ', h),
    ],
  })

const detailView = (board: BoardModel, h: HtmlBuilder<Message>): Html =>
  h.section(
    [h.DataAttribute('testid', 'detail'), h.Class('w-96 p-4')],
    Selection.match<Array<Html>>(board.selection, {
      NothingSelected: () => [h.p([], ['select a card'])],
      Selected: selected => selectedDetail(board, selected, h),
    }),
  )

const boardView = (board: BoardModel, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('flex flex-col gap-4 p-4')],
    [
      errorLine('move-error', board.maybeMoveError, 'move error: ', h),
      errorLine('archive-error', board.maybeArchiveError, 'archive error: ', h),
      h.div(
        [h.Class('flex gap-4')],
        [
          h.div(
            [h.Class('flex flex-1 gap-4')],
            [
              columnView('todo', board, h),
              columnView('doing', board, h),
              columnView('done', board, h),
            ],
          ),
          detailView(board, h),
        ],
      ),
    ],
  )

const archivedRow = (card: Archived, h: HtmlBuilder<Message>): Html =>
  h.keyed('li')(
    String(card.id),
    [h.Class('flex items-center gap-2')],
    [
      h.span(
        [h.DataAttribute('testid', 'archived-card')],
        [`#${card.id} ${card.title}`],
      ),
      h.button(
        [
          h.DataAttribute('testid', 'restore'),
          h.Type('button'),
          h.OnClick(Message.ClickedRestoreCard({ id: card.id })),
        ],
        ['restore'],
      ),
    ],
  )

const archiveView = (archive: ArchiveModel, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('flex flex-col gap-4 p-4')],
    [
      ArchiveList.match<Html>(archive.list, {
        Loading: () =>
          h.p([h.DataAttribute('testid', 'archived')], ['loading archive']),
        Failed: ({ message }) =>
          h.p(
            [h.DataAttribute('testid', 'archived')],
            [`archive error: ${message}`],
          ),
        Loaded: ({ cards }) =>
          h.ul(
            [h.DataAttribute('testid', 'archived'), h.Class('flex flex-col gap-2')],
            cards.map(card => archivedRow(card, h)),
          ),
      }),
      errorLine('restore-error', archive.maybeRestoreError, 'restore error: ', h),
    ],
  )

const pageView = (page: Page, h: HtmlBuilder<Message>): Html =>
  Page.match<Html>(page, {
    BoardPage: ({ board }) => boardView(board, h),
    ArchivePage: ({ archive }) => archiveView(archive, h),
  })

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Sprint board',
  body: h.div(
    [h.Class('min-h-screen')],
    [tabsView(model.page, h), pageView(model.page, h)],
  ),
})
