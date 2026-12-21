// The server's data as queries. Each page provides its own cache (`Query.layer()`), made when the page opens, so
// leaving a page discards what it loaded.
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import * as api from "./api.js"

export const Filter = Schema.Literals(["open", "closed"])
export type Filter = typeof Filter.Type
export const Issue = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
export const Detail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
// `sending` marks a comment this page guessed while its post is out
export const Comment = Schema.Struct({ author: Schema.String, text: Schema.String, sending: Schema.optionalKey(Schema.Number) })
export type Comment = typeof Comment.Type
export const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
export const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })
export const Theme = Schema.Literals(["light", "dark"])
export const Density = Schema.Literals(["comfortable", "compact"])
export const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
export type Settings = typeof Settings.Type

/** an API call, its rejection as the server's message */
export const call = <A>(f: () => Promise<A>): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: f, catch: (e) => (e instanceof Error ? e.message : String(e)) })

// Nothing a page no longer shows is kept: selecting an issue again loads it again.
const once = { staleTime: "Infinity", idleTimeToLive: 0 } as const

export class GetIssues extends Query.Service<GetIssues>()("desk/GetIssues", {
  args: { filter: Filter }, success: Schema.Array(Issue), error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(({ filter }) => call(() => api.fetchIssues(filter)))
}

export class GetIssue extends Query.Service<GetIssue>()("desk/GetIssue", {
  args: { id: Schema.Number }, success: Detail, error: Schema.String, ...once
}) {
  // no such issue is this query's failure
  static readonly layer = this.toLayer(({ id }) =>
    call(() => api.fetchIssue(id)).pipe(
      Effect.flatMap((d) => (d === null ? Effect.fail(`issue #${id} not found`) : Effect.succeed(d)))
    )
  )
}

export class GetComments extends Query.Service<GetComments>()("desk/GetComments", {
  args: { id: Schema.Number }, success: Schema.Array(Comment), error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchComments(id)))
}

export class GetLabels extends Query.Service<GetLabels>()("desk/GetLabels", {
  args: { id: Schema.Number }, success: Schema.Array(Schema.String), error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchLabels(id)))
}

export class Search extends Query.Service<Search>()("desk/Search", {
  args: { q: Schema.String }, success: Schema.Array(Hit), error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(({ q }) => call(() => api.search(q)))
}

export class GetItem extends Query.Service<GetItem>()("desk/GetItem", {
  args: { id: Schema.Number }, success: Schema.NullOr(Item), error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.fetchItem(id)))
}

export class GetSettings extends Query.Service<GetSettings>()("desk/GetSettings", {
  success: Settings, error: Schema.String, ...once
}) {
  static readonly layer = this.toLayer(() => call(() => api.loadSettings()))
}
