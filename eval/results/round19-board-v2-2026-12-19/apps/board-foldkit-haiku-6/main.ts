import { Runtime } from 'foldkit'

import { initialBoard, loadBoard } from './board'
import { Message } from './message'
import { Model, Page } from './model'

export { Message, Model }
export { update } from './update'
export { view } from './view'

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
  model: { visit: 0, page: Page.BoardPage({ board: initialBoard }) },
  commands: loadBoard(0),
})
