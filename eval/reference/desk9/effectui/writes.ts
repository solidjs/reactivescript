// The issues page's writes. Each lays its guess over the server's answers (`optimistic`) from the click until the
// server answers; a decline is the body's typed failure, so the guess drops at once. The page maps both outcomes to
// its messages where it issues the write (`Command.match`).
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import * as api from "./api.js"
import { call, GetComments, GetIssue, GetIssues, GetLabels } from "./server.ts"

export class AssignIssue extends Command.Service<AssignIssue>()("desk/AssignIssue", {
  args: { id: Schema.Number, user: Schema.String },
  error: Schema.String,
  optimistic: ({ id, user }) => [GetIssues.patchAll((rows) => rows.map((r) => (r.id === id ? { ...r, assignee: user } : r)))]
}) {
  static readonly layer = this.toLayer(({ id, user }) => call(() => api.assign(id, user)))
}

// A rename asks the issue's list and detail again however it ends: with two renames out, only the server's answer
// shows which landed last.
export class RenameIssue extends Command.Service<RenameIssue>()("desk/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String },
  error: Schema.String,
  invalidates: ({ id }) => [GetIssues, GetIssue.entry({ id })],
  optimistic: ({ id, title }) => [
    GetIssues.patchAll((rows) => rows.map((r) => (r.id === id ? { ...r, title } : r))),
    GetIssue.patch({ id }, (d) => ({ ...d, title }))
  ]
}) {
  static readonly layer = this.toLayer(({ id, title }) => call(() => api.renameIssue(id, title)))
}

export class CloseIssue extends Command.Service<CloseIssue>()("desk/CloseIssue", {
  args: { id: Schema.Number },
  error: Schema.String,
  invalidates: () => [GetIssues.entry({ filter: "closed" })],
  optimistic: ({ id }) => [GetIssues.patch({ filter: "open" }, (rows) => rows.filter((r) => r.id !== id))]
}) {
  static readonly layer = this.toLayer(({ id }) => call(() => api.closeIssue(id)))
}

export class PostComment extends Command.Service<PostComment>()("desk/PostComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String, stand: Schema.Number },
  error: Schema.String,
  optimistic: ({ id, author, text, stand }) => [GetComments.patch({ id }, (cs) => [...cs, { author, text, sending: stand }])]
}) {
  static readonly layer = this.toLayer(({ id, author, text }) => call(() => api.addComment(id, author, text)))
}

// A label change answers the issue's labels after it: that answer is the entry's new value.
export class AddLabel extends Command.Service<AddLabel>()("desk/AddLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: Schema.Array(Schema.String),
  error: Schema.String,
  optimistic: ({ id, label }) => [GetLabels.patch({ id }, (ls) => (ls.includes(label) ? ls : [...ls, label]))],
  writes: (labels, { id }) => [GetLabels.set({ id }, labels)]
}) {
  static readonly layer = this.toLayer(({ id, label }) => call(() => api.addLabel(id, label)))
}

export class RemoveLabel extends Command.Service<RemoveLabel>()("desk/RemoveLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: Schema.Array(Schema.String),
  error: Schema.String,
  optimistic: ({ id, label }) => [GetLabels.patch({ id }, (ls) => ls.filter((l) => l !== label))],
  writes: (labels, { id }) => [GetLabels.set({ id }, labels)]
}) {
  static readonly layer = this.toLayer(({ id, label }) => call(() => api.removeLabel(id, label)))
}

/** asks for the selected issue again */
export class RetryIssue extends Command.Service<RetryIssue>()("desk/RetryIssue", {
  args: { id: Schema.Number },
  invalidates: ({ id }) => [GetIssue.entry({ id })]
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}
