import { Option, Schema } from 'effect'

export const Column = Schema.Literals(['todo', 'doing', 'done'])
export type Column = typeof Column.Type

export const columnOrder: ReadonlyArray<Column> = ['todo', 'doing', 'done']

export const columnNames: Record<Column, string> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
}

export const WIP_LIMIT = 3

export const Card = Schema.Struct({
  key: Schema.Number,
  maybeId: Schema.Option(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type Card = typeof Card.Type

export const ChecklistItem = Schema.Struct({
  key: Schema.Number,
  maybeId: Schema.Option(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean,
})
export type ChecklistItem = typeof ChecklistItem.Type

export const ServerCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number,
})
export type ServerCard = typeof ServerCard.Type

export const ServerItem = Schema.Struct({
  id: Schema.Number,
  text: Schema.String,
  done: Schema.Boolean,
})
export type ServerItem = typeof ServerItem.Type

export const ArchivedCard = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
})
export type ArchivedCard = typeof ArchivedCard.Type

export const cardFromServer = (server: ServerCard): Card => ({
  key: server.id,
  maybeId: Option.some(server.id),
  title: server.title,
  done: server.done,
  total: server.total,
})

export const itemFromServer = (server: ServerItem): ChecklistItem => ({
  key: server.id,
  maybeId: Option.some(server.id),
  text: server.text,
  done: server.done,
})
