import { Runtime } from 'foldkit'

import { boardCommands, update } from './update'
import { initialBoard } from './board'
import { Message } from './message'
import { Model, Page } from './model'

export { Message, Model, update }
export { view } from './view'

// INIT

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
  model: { generation: 1, page: Page.Board(initialBoard) },
  commands: boardCommands(1),
})
