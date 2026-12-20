import { Array, Option, String } from 'effect'
import { Runtime, type Update } from 'foldkit'
import { modifyFields } from 'foldkit/struct'

import {
  AddCard,
  AddItem,
  ArchiveCard,
  FetchArchived,
  FetchChecklist,
  FetchColumn,
  MoveCard,
  RenameCard,
  RestoreCard,
  ToggleItem,
} from './command'
import {
  COLUMN_ORDER,
  canEnter,
  destinationOf,
  insertCard,
  insertItem,
  isLoaded,
  keepCards,
  locate,
  mapCards,
  moveCardTo,
  updateSlot,
} from './domain'
import { Message } from './message'
import {
  ArchivePage,
  ArchiveStatus,
  BoardCard,
  BoardPage,
  ChecklistItem,
  ChecklistStatus,
  ColumnStatus,
  Detail,
  Model,
  Page,
  ServerCard,
  ServerItem,
} from './model'

export { Message, Model }
export { view } from './view'

// INIT

const idleDetail: Detail = {
  maybeSelectedId: Option.none(),
  checklist: ChecklistStatus.Loading(),
  titleInput: '',
  itemInput: '',
  maybeRenameError: Option.none(),
  maybeItemError: Option.none(),
}

const initialBoard = (session: number): BoardPage => ({
  session,
  nextKey: 1,
  columns: Array.map(COLUMN_ORDER, name => ({
    name,
    status: ColumnStatus.Loading(),
    cards: [],
  })),
  newCardInput: '',
  maybeMoveError: Option.none(),
  maybeAddError: Option.none(),
  maybeArchiveError: Option.none(),
  detail: idleDetail,
})

const openBoard = (sequence: number): Update.Return<Model, Message> => {
  const session = sequence + 1
  return {
    model: { sequence: session, page: Page.Board({ board: initialBoard(session) }) },
    commands: Array.map(COLUMN_ORDER, column => FetchColumn({ session, column })),
  }
}

const openArchive = (sequence: number): Update.Return<Model, Message> => {
  const session = sequence + 1
  return {
    model: {
      sequence: session,
      page: Page.Archive({
        archive: {
          session,
          status: ArchiveStatus.Loading(),
          maybeRestoreError: Option.none(),
        },
      }),
    },
    commands: [FetchArchived({ session })],
  }
}

export const init: Runtime.ApplicationInit<Model, Message> = () => openBoard(0)

// UPDATE

const boardCardFromServer = ({ id, title, done, total }: ServerCard): BoardCard => ({
  key: `card-${id}`,
  maybeId: Option.some(id),
  title,
  done,
  total,
})

const checklistItemFromServer = ({ id, text, done }: ServerItem): ChecklistItem => ({
  key: `item-${id}`,
  maybeId: Option.some(id),
  text,
  done,
})

const isCard = (id: number) => (card: BoardCard): boolean =>
  Option.contains(card.maybeId, id)

const updateItems = (
  detail: Detail,
  change: (items: ReadonlyArray<ChecklistItem>) => ReadonlyArray<ChecklistItem>,
): Detail =>
  modifyFields(detail, {
    checklist: checklist =>
      ChecklistStatus.match<ChecklistStatus>(checklist, {
        Loading: () => checklist,
        Failed: () => checklist,
        Loaded: ({ items }) => ChecklistStatus.Loaded({ items: change(items) }),
      }),
  })

const currentBoard = (model: Model): Option.Option<BoardPage> =>
  Page.match<Option.Option<BoardPage>>(model.page, {
    Board: ({ board }) => Option.some(board),
    Archive: () => Option.none(),
  })

const currentArchive = (model: Model): Option.Option<ArchivePage> =>
  Page.match<Option.Option<ArchivePage>>(model.page, {
    Board: () => Option.none(),
    Archive: ({ archive }) => Option.some(archive),
  })

const onBoard = (
  model: Model,
  accepts: (board: BoardPage) => boolean,
  step: (board: BoardPage) => Update.Return<BoardPage, Message>,
): Update.Return<Model, Message> =>
  Option.match(currentBoard(model), {
    onNone: () => ({ model }),
    onSome: board => {
      if (!accepts(board)) {
        return { model }
      }
      const next = step(board)
      const page = Page.Board({ board: next.model })
      const nextModel = modifyFields(model, { page: () => page })
      if (next.commands === undefined) {
        return { model: nextModel }
      }
      return { model: nextModel, commands: next.commands }
    },
  })

const onArchive = (
  model: Model,
  accepts: (archive: ArchivePage) => boolean,
  step: (archive: ArchivePage) => Update.Return<ArchivePage, Message>,
): Update.Return<Model, Message> =>
  Option.match(currentArchive(model), {
    onNone: () => ({ model }),
    onSome: archive => {
      if (!accepts(archive)) {
        return { model }
      }
      const next = step(archive)
      const page = Page.Archive({ archive: next.model })
      const nextModel = modifyFields(model, { page: () => page })
      if (next.commands === undefined) {
        return { model: nextModel }
      }
      return { model: nextModel, commands: next.commands }
    },
  })

const always = (): boolean => true

export const update = (model: Model, message: Message) =>
  Message.match<Update.Return<Model, Message>>(message, {
    ClickedBoardTab: () =>
      Page.match<Update.Return<Model, Message>>(model.page, {
        Board: () => ({ model }),
        Archive: () => openBoard(model.sequence),
      }),

    ClickedArchiveTab: () =>
      Page.match<Update.Return<Model, Message>>(model.page, {
        Board: () => openArchive(model.sequence),
        Archive: () => ({ model }),
      }),

    SucceededFetchColumn: ({ session, column, cards }) =>
      onBoard(
        model,
        board => board.session === session,
        board => ({
          model: updateSlot(board, column, slot =>
            modifyFields(slot, {
              status: () => ColumnStatus.Loaded(),
              cards: () => Array.map(cards, boardCardFromServer),
            }),
          ),
        }),
      ),

    FailedFetchColumn: ({ session, column, error }) =>
      onBoard(
        model,
        board => board.session === session,
        board => ({
          model: updateSlot(board, column, slot =>
            modifyFields(slot, {
              status: () => ColumnStatus.Failed({ error }),
              cards: () => [],
            }),
          ),
        }),
      ),

    ClickedRetryColumn: ({ column }) =>
      onBoard(model, always, board => ({
        model: updateSlot(board, column, slot =>
          modifyFields(slot, { status: () => ColumnStatus.Loading() }),
        ),
        commands: [FetchColumn({ session: board.session, column })],
      })),

    ClickedSelectCard: ({ id }) =>
      onBoard(model, always, board =>
        Option.contains(board.detail.maybeSelectedId, id)
          ? { model: board }
          : {
              model: modifyFields(board, {
                detail: () =>
                  modifyFields(idleDetail, {
                    maybeSelectedId: () => Option.some(id),
                  }),
              }),
              commands: [FetchChecklist({ session: board.session, id })],
            },
      ),

    ClickedMoveCard: ({ id, direction }) =>
      onBoard(model, always, board =>
        Option.match(locate(board, id), {
          onNone: () => ({ model: board }),
          onSome: located =>
            Option.match(destinationOf(board, located, direction), {
              onNone: () => ({ model: board }),
              onSome: destination =>
                canEnter(board, located.column, destination.column)
                  ? {
                      model: modifyFields(
                        moveCardTo(board, id, destination.column, destination.index),
                        { maybeMoveError: () => Option.none() },
                      ),
                      commands: [
                        MoveCard({
                          session: board.session,
                          id,
                          column: destination.column,
                          index: destination.index,
                          fromColumn: located.column,
                          fromIndex: located.index,
                        }),
                      ],
                    }
                  : { model: board },
            }),
        }),
      ),

    SucceededMoveCard: ({ session }) =>
      onBoard(model, board => board.session === session, board => ({ model: board })),

    FailedMoveCard: ({ session, id, fromColumn, fromIndex, error }) =>
      onBoard(model, board => board.session === session, board => ({
        model: modifyFields(moveCardTo(board, id, fromColumn, fromIndex), {
          maybeMoveError: () => Option.some(error),
        }),
      })),

    UpdatedNewCardInput: ({ value }) =>
      onBoard(model, always, board => ({
        model: modifyFields(board, { newCardInput: () => value }),
      })),

    ClickedAddCard: () =>
      onBoard(model, always, board => {
        const title = String.trim(board.newCardInput)
        if (String.isEmpty(title) || !isLoaded(board, 'todo')) {
          return { model: board }
        }
        const key = `new-${board.nextKey}`
        const card: BoardCard = {
          key,
          maybeId: Option.none(),
          title,
          done: 0,
          total: 0,
        }
        return {
          model: modifyFields(
            updateSlot(board, 'todo', slot =>
              modifyFields(slot, { cards: cards => Array.append(cards, card) }),
            ),
            {
              newCardInput: () => '',
              nextKey: nextKey => nextKey + 1,
              maybeAddError: () => Option.none(),
            },
          ),
          commands: [AddCard({ session: board.session, key, title })],
        }
      }),

    SucceededAddCard: ({ session, key, id }) =>
      onBoard(model, board => board.session === session, board => ({
        model: mapCards(board, card =>
          card.key === key
            ? modifyFields(card, { maybeId: () => Option.some(id) })
            : card,
        ),
      })),

    FailedAddCard: ({ session, key, error }) =>
      onBoard(model, board => board.session === session, board => ({
        model: modifyFields(
          keepCards(board, card => card.key !== key),
          { maybeAddError: () => Option.some(error) },
        ),
      })),

    ClickedArchiveCard: () =>
      onBoard(model, always, board =>
        Option.match(board.detail.maybeSelectedId, {
          onNone: () => ({ model: board }),
          onSome: id =>
            Option.match(locate(board, id), {
              onNone: () => ({ model: board }),
              onSome: located => ({
                model: modifyFields(
                  keepCards(board, card => !isCard(id)(card)),
                  {
                    detail: () => idleDetail,
                    maybeArchiveError: () => Option.none(),
                  },
                ),
                commands: [
                  ArchiveCard({
                    session: board.session,
                    id,
                    card: located.card,
                    column: located.column,
                    index: located.index,
                  }),
                ],
              }),
            }),
        }),
      ),

    SucceededArchiveCard: ({ session }) =>
      onBoard(model, board => board.session === session, board => ({ model: board })),

    FailedArchiveCard: ({ session, card, column, index, error }) =>
      onBoard(model, board => board.session === session, board => ({
        model: modifyFields(insertCard(board, column, index, card), {
          maybeArchiveError: () => Option.some(error),
        }),
      })),

    UpdatedTitleInput: ({ value }) =>
      onBoard(model, always, board => ({
        model: modifyFields(board, {
          detail: detail => modifyFields(detail, { titleInput: () => value }),
        }),
      })),

    ClickedRename: () =>
      onBoard(model, always, board => {
        const title = String.trim(board.detail.titleInput)
        return Option.match(board.detail.maybeSelectedId, {
          onNone: () => ({ model: board }),
          onSome: id => {
            if (String.isEmpty(title)) {
              return { model: board }
            }
            return Option.match(locate(board, id), {
              onNone: () => ({ model: board }),
              onSome: ({ card }) => ({
                model: modifyFields(
                  mapCards(board, candidate =>
                    isCard(id)(candidate)
                      ? modifyFields(candidate, { title: () => title })
                      : candidate,
                  ),
                  {
                    detail: detail =>
                      modifyFields(detail, {
                        titleInput: () => '',
                        maybeRenameError: () => Option.none(),
                      }),
                  },
                ),
                commands: [
                  RenameCard({
                    session: board.session,
                    id,
                    title,
                    previousTitle: card.title,
                  }),
                ],
              }),
            })
          },
        })
      }),

    SucceededRenameCard: ({ session }) =>
      onBoard(model, board => board.session === session, board => ({ model: board })),

    FailedRenameCard: ({ session, id, previousTitle, error }) =>
      onBoard(model, board => board.session === session, board => ({
        model: modifyFields(
          mapCards(board, candidate =>
            isCard(id)(candidate)
              ? modifyFields(candidate, { title: () => previousTitle })
              : candidate,
          ),
          {
            detail: detail =>
              Option.contains(detail.maybeSelectedId, id)
                ? modifyFields(detail, {
                    maybeRenameError: () => Option.some(error),
                  })
                : detail,
          },
        ),
      })),

    SucceededFetchChecklist: ({ session, id, items }) =>
      onBoard(model, board => board.session === session, board => ({
        model: Option.contains(board.detail.maybeSelectedId, id)
          ? modifyFields(board, {
              detail: detail =>
                modifyFields(detail, {
                  checklist: () =>
                    ChecklistStatus.Loaded({
                      items: Array.map(items, checklistItemFromServer),
                    }),
                }),
            })
          : board,
      })),

    FailedFetchChecklist: ({ session, id, error }) =>
      onBoard(model, board => board.session === session, board => ({
        model: Option.contains(board.detail.maybeSelectedId, id)
          ? modifyFields(board, {
              detail: detail =>
                modifyFields(detail, {
                  checklist: () => ChecklistStatus.Failed({ error }),
                }),
            })
          : board,
      })),

    ClickedToggleItem: ({ itemId, done }) =>
      onBoard(model, always, board =>
        Option.match(board.detail.maybeSelectedId, {
          onNone: () => ({ model: board }),
          onSome: cardId => {
            const delta = done ? 1 : -1
            const counted = mapCards(board, card =>
              isCard(cardId)(card)
                ? modifyFields(card, { done: count => count + delta })
                : card,
            )
            return {
              model: modifyFields(counted, {
                detail: detail =>
                  modifyFields(
                    updateItems(detail, items =>
                      Array.map(items, item =>
                        Option.contains(item.maybeId, itemId)
                          ? modifyFields(item, { done: () => done })
                          : item,
                      ),
                    ),
                    { maybeItemError: () => Option.none() },
                  ),
              }),
              commands: [
                ToggleItem({ session: board.session, cardId, itemId, done }),
              ],
            }
          },
        }),
      ),

    SucceededToggleItem: ({ session }) =>
      onBoard(model, board => board.session === session, board => ({ model: board })),

    FailedToggleItem: ({ session, cardId, itemId, done, error }) =>
      onBoard(model, board => board.session === session, board => {
        const delta = done ? -1 : 1
        const counted = mapCards(board, card =>
          isCard(cardId)(card)
            ? modifyFields(card, { done: count => count + delta })
            : card,
        )
        const selected = Option.contains(board.detail.maybeSelectedId, cardId)
        return {
          model: modifyFields(counted, {
            detail: detail =>
              selected
                ? modifyFields(
                    updateItems(detail, items =>
                      Array.map(items, item =>
                        Option.contains(item.maybeId, itemId)
                          ? modifyFields(item, { done: () => !done })
                          : item,
                      ),
                    ),
                    { maybeItemError: () => Option.some(error) },
                  )
                : detail,
          }),
        }
      }),

    UpdatedItemInput: ({ value }) =>
      onBoard(model, always, board => ({
        model: modifyFields(board, {
          detail: detail => modifyFields(detail, { itemInput: () => value }),
        }),
      })),

    ClickedAddItem: () =>
      onBoard(model, always, board => {
        const text = String.trim(board.detail.itemInput)
        return Option.match(board.detail.maybeSelectedId, {
          onNone: () => ({ model: board }),
          onSome: cardId => {
            if (String.isEmpty(text) || board.detail.checklist._tag !== 'Loaded') {
              return { model: board }
            }
            const key = `new-${board.nextKey}`
            const item: ChecklistItem = {
              key,
              maybeId: Option.none(),
              text,
              done: false,
            }
            const counted = mapCards(board, card =>
              isCard(cardId)(card)
                ? modifyFields(card, { total: count => count + 1 })
                : card,
            )
            return {
              model: modifyFields(counted, {
                nextKey: nextKey => nextKey + 1,
                detail: detail =>
                  modifyFields(
                    updateItems(detail, items => Array.append(items, item)),
                    {
                      itemInput: () => '',
                      maybeItemError: () => Option.none(),
                    },
                  ),
              }),
              commands: [
                AddItem({ session: board.session, cardId, key, text }),
              ],
            }
          },
        })
      }),

    SucceededAddItem: ({ session, cardId, key, id }) =>
      onBoard(model, board => board.session === session, board => ({
        model: Option.contains(board.detail.maybeSelectedId, cardId)
          ? modifyFields(board, {
              detail: detail =>
                updateItems(detail, items =>
                  Array.map(items, item =>
                    item.key === key
                      ? modifyFields(item, { maybeId: () => Option.some(id) })
                      : item,
                  ),
                ),
            })
          : board,
      })),

    FailedAddItem: ({ session, cardId, key, error }) =>
      onBoard(model, board => board.session === session, board => {
        const counted = mapCards(board, card =>
          isCard(cardId)(card)
            ? modifyFields(card, { total: count => count - 1 })
            : card,
        )
        const selected = Option.contains(board.detail.maybeSelectedId, cardId)
        return {
          model: modifyFields(counted, {
            detail: detail =>
              selected
                ? modifyFields(
                    updateItems(detail, items =>
                      Array.filter(items, item => item.key !== key),
                    ),
                    { maybeItemError: () => Option.some(error) },
                  )
                : detail,
          }),
        }
      }),

    SucceededFetchArchived: ({ session, cards }) =>
      onArchive(model, archive => archive.session === session, archive => ({
        model: modifyFields(archive, {
          status: () => ArchiveStatus.Loaded({ cards }),
        }),
      })),

    FailedFetchArchived: ({ session, error }) =>
      onArchive(model, archive => archive.session === session, archive => ({
        model: modifyFields(archive, {
          status: () => ArchiveStatus.Failed({ error }),
        }),
      })),

    ClickedRestoreCard: ({ id }) =>
      onArchive(model, always, archive =>
        ArchiveStatus.match<Update.Return<ArchivePage, Message>>(archive.status, {
          Loading: () => ({ model: archive }),
          Failed: () => ({ model: archive }),
          Loaded: ({ cards }) =>
            Option.match(Array.findFirstIndex(cards, card => card.id === id), {
              onNone: () => ({ model: archive }),
              onSome: index =>
                Option.match(Array.get(cards, index), {
                  onNone: () => ({ model: archive }),
                  onSome: card => ({
                    model: modifyFields(archive, {
                      status: () =>
                        ArchiveStatus.Loaded({
                          cards: Array.filter(cards, candidate => candidate.id !== id),
                        }),
                      maybeRestoreError: () => Option.none(),
                    }),
                    commands: [
                      RestoreCard({ session: archive.session, card, index }),
                    ],
                  }),
                }),
            }),
        }),
      ),

    SucceededRestoreCard: ({ session }) =>
      onArchive(model, archive => archive.session === session, archive => ({
        model: archive,
      })),

    FailedRestoreCard: ({ session, card, index, error }) =>
      onArchive(model, archive => archive.session === session, archive => ({
        model: modifyFields(archive, {
          status: status =>
            ArchiveStatus.match<ArchiveStatus>(status, {
              Loading: () => status,
              Failed: () => status,
              Loaded: ({ cards }) =>
                ArchiveStatus.Loaded({ cards: insertItem(cards, index, card) }),
            }),
          maybeRestoreError: () => Option.some(error),
        }),
      })),
  })
