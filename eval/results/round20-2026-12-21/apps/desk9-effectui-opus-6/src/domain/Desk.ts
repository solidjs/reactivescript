import { Effect, Schema } from "effect"

// Schemas for what the backend answers, and a helper that wraps its Promises.

export const Issue = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
export type Issue = typeof Issue.Type

export const IssueDetail = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String
})
export type IssueDetail = typeof IssueDetail.Type

export const IssueComment = Schema.Struct({ author: Schema.String, text: Schema.String })
export type IssueComment = typeof IssueComment.Type

export const Filter = Schema.Literals(["open", "closed"])
export type Filter = typeof Filter.Type

export const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
export type Hit = typeof Hit.Type

export const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })
export type Item = typeof Item.Type

export const Theme = Schema.Literals(["light", "dark"])
export type Theme = typeof Theme.Type

export const Density = Schema.Literals(["comfortable", "compact"])
export type Density = typeof Density.Type

export const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
export type Settings = typeof Settings.Type

/** The message of whatever a backend call rejected with. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : String(error)

/** Calls the backend; a rejection becomes its message. */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: messageOf })
