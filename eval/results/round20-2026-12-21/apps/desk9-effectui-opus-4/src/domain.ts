import { Context, Effect, Layer, Schema } from "effect"
import * as api from "./api.js"

export const Filter = Schema.Literals(["open", "closed"])
export type Filter = typeof Filter.Type

export const Issue = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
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

type Call<Args extends ReadonlyArray<unknown>, A> = (...args: Args) => Effect.Effect<A, string>

// Every backend call fails with the server's message, as a string the view can show.
const call = <Args extends ReadonlyArray<unknown>, A>(f: (...args: Args) => Promise<A>): Call<Args, A> =>
  (...args) =>
    Effect.tryPromise({
      try: () => f(...args),
      catch: (error) => error instanceof Error ? error.message : String(error)
    })

// All of the app's I/O goes through this service. Commands capture it.
export class Api extends Context.Service<Api, {
  readonly fetchIssues: Call<[filter: Filter], ReadonlyArray<Issue>>
  readonly fetchIssue: Call<[id: number], IssueDetail | null>
  readonly assign: Call<[id: number, user: string], { readonly id: number; readonly assignee: string }>
  readonly renameIssue: Call<[id: number, title: string], { readonly id: number; readonly title: string }>
  readonly closeIssue: Call<[id: number], { readonly id: number }>
  readonly fetchComments: Call<[id: number], ReadonlyArray<Comment>>
  readonly addComment: Call<[id: number, author: string, text: string], Comment>
  readonly fetchLabels: Call<[id: number], ReadonlyArray<string>>
  readonly addLabel: Call<[id: number, label: string], ReadonlyArray<string>>
  readonly removeLabel: Call<[id: number, label: string], ReadonlyArray<string>>
  readonly search: Call<[q: string], ReadonlyArray<Hit>>
  readonly fetchItem: Call<[id: number], Item | null>
  readonly loadSettings: Call<[], Settings>
  readonly saveSettings: Call<[settings: Settings], Settings>
}>()("desk/Api") {
  static readonly layer = Layer.sync(Api, () =>
    Api.of({
      fetchIssues: call(api.fetchIssues),
      fetchIssue: call(api.fetchIssue),
      assign: call(api.assign),
      renameIssue: call(api.renameIssue),
      closeIssue: call(api.closeIssue),
      fetchComments: call(api.fetchComments),
      addComment: call(api.addComment),
      fetchLabels: call(api.fetchLabels),
      addLabel: call(api.addLabel),
      removeLabel: call(api.removeLabel),
      search: call(api.search),
      fetchItem: call(api.fetchItem),
      loadSettings: call(api.loadSettings),
      saveSettings: call((s: Settings) => api.saveSettings({ ...s }))
    }))
}

export const testId = "data-testid"
