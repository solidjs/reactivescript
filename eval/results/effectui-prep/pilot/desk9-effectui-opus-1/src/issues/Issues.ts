import { Context, Effect, Layer } from "effect"
import * as api from "../api.js"
import { ApiError, toApiError } from "../domain/ApiError.ts"
import type { Comment, IssueDetail, IssueFilter, IssueRow } from "../domain/Issue.ts"

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: run, catch: toApiError })

// All of the issue tracker's I/O goes through this service.
export class Issues extends Context.Service<Issues, {
  list(filter: IssueFilter): Effect.Effect<ReadonlyArray<IssueRow>, ApiError>
  get(id: number): Effect.Effect<IssueDetail | null, ApiError>
  assign(id: number, user: string): Effect.Effect<{ readonly id: number; readonly assignee: string }, ApiError>
  rename(id: number, title: string): Effect.Effect<{ readonly id: number; readonly title: string }, ApiError>
  close(id: number): Effect.Effect<{ readonly id: number }, ApiError>
  comments(id: number): Effect.Effect<ReadonlyArray<Comment>, ApiError>
  addComment(id: number, author: string, text: string): Effect.Effect<Comment, ApiError>
  labels(id: number): Effect.Effect<ReadonlyArray<string>, ApiError>
  addLabel(id: number, label: string): Effect.Effect<ReadonlyArray<string>, ApiError>
  removeLabel(id: number, label: string): Effect.Effect<ReadonlyArray<string>, ApiError>
}>()("app/Issues") {
  static readonly layer = Layer.succeed(Issues, {
    list: (filter) => call(() => api.fetchIssues(filter)),
    get: (id) => call(() => api.fetchIssue(id)),
    assign: (id, user) => call(() => api.assign(id, user)),
    rename: (id, title) => call(() => api.renameIssue(id, title)),
    close: (id) => call(() => api.closeIssue(id)),
    comments: (id) => call(() => api.fetchComments(id)),
    addComment: (id, author, text) => call(() => api.addComment(id, author, text)),
    labels: (id) => call(() => api.fetchLabels(id)),
    addLabel: (id, label) => call(() => api.addLabel(id, label)),
    removeLabel: (id, label) => call(() => api.removeLabel(id, label))
  })
}
