import { Context, Data, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

export class ApiError extends Data.TaggedError("ApiError")<{ readonly message: string }> {}

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

const call = <A>(thunk: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: thunk, catch: (cause) => new ApiError({ message: messageOf(cause) }) })

// Domain Schemas shared by the pages.
export const Filter = Schema.Literals(["open", "closed"])
export type Filter = typeof Filter.Type

export const Issue = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
export type Issue = typeof Issue.Type

export const IssueDetail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
export type IssueDetail = typeof IssueDetail.Type

export const Comment = Schema.Struct({ author: Schema.String, text: Schema.String })
export type Comment = typeof Comment.Type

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

// Every request the app makes goes through this service.
export class Api extends Context.Service<Api, {
  fetchIssues(filter: Filter): Effect.Effect<ReadonlyArray<Issue>, ApiError>
  fetchIssue(id: number): Effect.Effect<IssueDetail | null, ApiError>
  assign(id: number, user: string): Effect.Effect<{ readonly id: number; readonly assignee: string }, ApiError>
  renameIssue(id: number, title: string): Effect.Effect<{ readonly id: number; readonly title: string }, ApiError>
  closeIssue(id: number): Effect.Effect<{ readonly id: number }, ApiError>
  fetchComments(id: number): Effect.Effect<ReadonlyArray<Comment>, ApiError>
  addComment(id: number, author: string, text: string): Effect.Effect<Comment, ApiError>
  fetchLabels(id: number): Effect.Effect<ReadonlyArray<string>, ApiError>
  addLabel(id: number, label: string): Effect.Effect<ReadonlyArray<string>, ApiError>
  removeLabel(id: number, label: string): Effect.Effect<ReadonlyArray<string>, ApiError>
  search(q: string): Effect.Effect<ReadonlyArray<Hit>, ApiError>
  fetchItem(id: number): Effect.Effect<Item | null, ApiError>
  loadSettings(): Effect.Effect<Settings, ApiError>
  saveSettings(settings: Settings): Effect.Effect<Settings, ApiError>
}>()("desk/Api") {
  static readonly layer = Layer.succeed(Api, Api.of({
    fetchIssues: (filter) => call(() => api.fetchIssues(filter)),
    fetchIssue: (id) => call(() => api.fetchIssue(id)),
    assign: (id, user) => call(() => api.assign(id, user)),
    renameIssue: (id, title) => call(() => api.renameIssue(id, title)),
    closeIssue: (id) => call(() => api.closeIssue(id)),
    fetchComments: (id) => call(() => api.fetchComments(id)),
    addComment: (id, author, text) => call(() => api.addComment(id, author, text)),
    fetchLabels: (id) => call(() => api.fetchLabels(id)),
    addLabel: (id, label) => call(() => api.addLabel(id, label)),
    removeLabel: (id, label) => call(() => api.removeLabel(id, label)),
    search: (q) => call(() => api.search(q)),
    fetchItem: (id) => call(() => api.fetchItem(id)),
    loadSettings: () => call(() => api.loadSettings()),
    saveSettings: (settings) => call(() => api.saveSettings({ ...settings }))
  }))
}
