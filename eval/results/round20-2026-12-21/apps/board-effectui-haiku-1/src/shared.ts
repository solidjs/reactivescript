import { Effect, Schema } from "effect"

export const COLUMNS = ["todo", "doing", "done"] as const
export type Column = (typeof COLUMNS)[number]
export const ColumnSchema = Schema.Literals(COLUMNS)

export const COLUMN_LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

/** Doing holds at most this many cards, counting moves the server has not answered yet. */
export const WIP_LIMIT = 3

export const DIRS = ["left", "right", "up", "down"] as const
export type Dir = (typeof DIRS)[number]
export const DirSchema = Schema.Literals(DIRS)

/** The text shown for a failure: the Error's message, or the value itself. */
export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Runs a server call, mapping a rejection to its reason. */
export const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })
