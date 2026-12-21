import { Schema } from 'effect'
import { Command, Runtime, type Update } from 'foldkit'
import type { Document, Html, HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'

import * as Archive from './archive'
import * as Board from './board'
import { STYLES } from './styles'

// MODEL

export const Page = defineTaggedUnion({
  BoardPage: { session: Schema.Number, board: Board.Model },
  ArchivePage: { session: Schema.Number, archive: Archive.Model },
})
export type Page = typeof Page.Type

export const Model = Schema.Struct({
  page: Page,
  nextSession: Schema.Number,
})
export type Model = typeof Model.Type

// MESSAGE

export const Message = defineMessageUnion({
  ClickedBoardTab: {},
  ClickedArchiveTab: {},
  GotBoardMessage: { session: Schema.Number, message: Board.Message },
  GotArchiveMessage: { session: Schema.Number, message: Archive.Message },
})
export type Message = typeof Message.Type

// UPDATE

type UpdateReturn = Update.Return<Model, Message>

const openBoard = (session: number): UpdateReturn => {
  const boardInit = Board.init()
  return {
    model: {
      page: Page.BoardPage({ session, board: boardInit.model }),
      nextSession: session + 1,
    },
    commands: Command.mapMessages(boardInit.commands, message =>
      Message.GotBoardMessage({ session, message }),
    ),
  }
}

const openArchive = (session: number): UpdateReturn => {
  const archiveInit = Archive.init()
  return {
    model: {
      page: Page.ArchivePage({ session, archive: archiveInit.model }),
      nextSession: session + 1,
    },
    commands: Command.mapMessages(archiveInit.commands, message =>
      Message.GotArchiveMessage({ session, message }),
    ),
  }
}

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    ClickedBoardTab: () =>
      Page.match(model.page, {
        BoardPage: () => ({ model }),
        ArchivePage: () => openBoard(model.nextSession),
      }),

    ClickedArchiveTab: () =>
      Page.match(model.page, {
        BoardPage: () => openArchive(model.nextSession),
        ArchivePage: () => ({ model }),
      }),

    GotBoardMessage: ({ session, message: boardMessage }) =>
      Page.match(model.page, {
        ArchivePage: () => ({ model }),
        BoardPage: page => {
          if (page.session !== session) {
            return { model }
          }
          const boardUpdate = Board.update(page.board, boardMessage)
          return {
            model: {
              page: Page.BoardPage({ session, board: boardUpdate.model }),
              nextSession: model.nextSession,
            },
            commands: Command.mapMessages(boardUpdate.commands, message =>
              Message.GotBoardMessage({ session, message }),
            ),
          }
        },
      }),

    GotArchiveMessage: ({ session, message: archiveMessage }) =>
      Page.match(model.page, {
        BoardPage: () => ({ model }),
        ArchivePage: page => {
          if (page.session !== session) {
            return { model }
          }
          const archiveUpdate = Archive.update(page.archive, archiveMessage)
          return {
            model: {
              page: Page.ArchivePage({ session, archive: archiveUpdate.model }),
              nextSession: model.nextSession,
            },
            commands: Command.mapMessages(archiveUpdate.commands, message =>
              Message.GotArchiveMessage({ session, message }),
            ),
          }
        },
      }),
  })

// INIT

export const init: Runtime.ApplicationInit<Model, Message> = () => openBoard(0)

// VIEW

const tabView = (
  h: HtmlBuilder<Message>,
  id: string,
  label: string,
  isCurrent: boolean,
  message: Message,
): Html =>
  h.button(
    [
      h.Type('button'),
      h.DataAttribute('testid', id),
      h.Role('tab'),
      h.AriaSelected(isCurrent),
      h.Class(isCurrent ? 'tab current' : 'tab'),
      h.OnClick(message),
    ],
    [label],
  )

export const view = (model: Model, h: HtmlBuilder<Message>): Document => {
  const isBoard = Page.match(model.page, {
    BoardPage: () => true,
    ArchivePage: () => false,
  })
  return {
    title: isBoard ? 'Sprint board' : 'Archive · Sprint board',
    body: h.div(
      [h.Class('app')],
      [
        h.style([], [STYLES]),
        h.nav(
          [h.Class('tabs'), h.Role('tablist'), h.AriaLabel('Pages')],
          [
            tabView(h, 'tab-board', 'Board', isBoard, Message.ClickedBoardTab()),
            tabView(
              h,
              'tab-archive',
              'Archive',
              !isBoard,
              Message.ClickedArchiveTab(),
            ),
          ],
        ),
        h.main(
          [h.Role('tabpanel')],
          [
            Page.match(model.page, {
              BoardPage: ({ session, board }) =>
                h.submodel({
                  slotId: `board-${session}`,
                  model: board,
                  view: Board.view,
                  toParentMessage: message =>
                    Message.GotBoardMessage({ session, message }),
                }),
              ArchivePage: ({ session, archive }) =>
                h.submodel({
                  slotId: `archive-${session}`,
                  model: archive,
                  view: Archive.view,
                  toParentMessage: message =>
                    Message.GotArchiveMessage({ session, message }),
                }),
            }),
          ],
        ),
      ],
    ),
  }
}
