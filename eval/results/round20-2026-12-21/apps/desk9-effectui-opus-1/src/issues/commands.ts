import { Effect, Layer, Schema } from "effect"
import { Command } from "effect/ui"
import { Api, Filter } from "../Api.ts"
import { IssuesPageMessage as M, Source } from "./model.ts"

// Loads cut the load before them, so only the latest answer arrives.
export class LoadIssues extends Command.Service<LoadIssues>()("issues/LoadIssues", {
  args: { filter: Filter },
  success: M,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ filter }) =>
      api.fetchIssues(filter).pipe(Effect.match({
        onSuccess: (issues) => M.SucceededLoadIssues({ filter, issues }),
        onFailure: ({ message }) => M.FailedLoadIssues({ filter, reason: message })
      }))
  }))
}

export class LoadIssue extends Command.Service<LoadIssue>()("issues/LoadIssue", {
  args: { seq: Schema.Number, id: Schema.Number },
  success: M,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, seq }) =>
      api.fetchIssue(id).pipe(Effect.match({
        onSuccess: (issue) => M.SucceededLoadIssue({ seq, issue }),
        onFailure: ({ message }) => M.FailedLoadIssue({ seq, reason: message })
      }))
  }))
}

export class LoadComments extends Command.Service<LoadComments>()("issues/LoadComments", {
  args: { seq: Schema.Number, id: Schema.Number },
  success: M,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, seq }) =>
      api.fetchComments(id).pipe(Effect.match({
        onSuccess: (comments) => M.SucceededLoadComments({ seq, comments }),
        onFailure: ({ message }) => M.FailedLoadComments({ seq, reason: message })
      }))
  }))
}

export class LoadLabels extends Command.Service<LoadLabels>()("issues/LoadLabels", {
  args: { seq: Schema.Number, id: Schema.Number },
  success: M,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, seq }) =>
      api.fetchLabels(id).pipe(Effect.match({
        onSuccess: (labels) => M.SucceededLoadLabels({ seq, labels }),
        onFailure: ({ message }) => M.FailedLoadLabels({ seq, reason: message })
      }))
  }))
}

export class FindRelated extends Command.Service<FindRelated>()("issues/FindRelated", {
  args: { seq: Schema.Number, title: Schema.String },
  success: M,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seq, title }) =>
      api.search(title).pipe(Effect.match({
        onSuccess: (hits) => M.SucceededFindRelated({ seq, hits }),
        onFailure: ({ message }) => M.FailedFindRelated({ seq, reason: message })
      }))
  }))
}

export class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { op: Schema.Number, id: Schema.Number, user: Schema.String, source: Source, seq: Schema.Number },
  success: M
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, op, seq, source, user }) =>
      api.assign(id, user).pipe(Effect.match({
        onSuccess: ({ assignee }) => M.SucceededAssignIssue({ op, id, assignee }),
        onFailure: ({ message }) => M.FailedAssignIssue({ op, source, seq, reason: message })
      }))
  }))
}

export class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { op: Schema.Number, id: Schema.Number, title: Schema.String, seq: Schema.Number },
  success: M
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, op, seq, title }) =>
      api.renameIssue(id, title).pipe(Effect.match({
        onSuccess: (renamed) => M.SucceededRenameIssue({ op, id, title: renamed.title }),
        onFailure: ({ message }) => M.FailedRenameIssue({ op, seq, reason: message })
      }))
  }))
}

export class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { op: Schema.Number, id: Schema.Number, source: Source, seq: Schema.Number },
  success: M
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, op, seq, source }) =>
      api.closeIssue(id).pipe(Effect.match({
        onSuccess: () => M.SucceededCloseIssue({ op, id }),
        onFailure: ({ message }) => M.FailedCloseIssue({ op, source, seq, reason: message })
      }))
  }))
}

export class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { op: Schema.Number, seq: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: M
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ author, id, op, seq, text }) =>
      api.addComment(id, author, text).pipe(Effect.match({
        onSuccess: (comment) => M.SucceededPostComment({ op, seq, comment }),
        onFailure: ({ message }) => M.FailedPostComment({ op, seq, reason: message })
      }))
  }))
}

// Label changes to one issue reach the server one at a time, in order, so
// each answer is the labels after every earlier change.
export class ChangeLabel extends Command.Service<ChangeLabel>()("issues/ChangeLabel", {
  args: {
    op: Schema.Number,
    seq: Schema.Number,
    id: Schema.Number,
    kind: Schema.Literals(["add", "remove"]),
    label: Schema.String
  },
  success: M,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, kind, label, op, seq }) =>
      (kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label)).pipe(Effect.match({
        onSuccess: (labels) => M.SucceededChangeLabels({ op, seq, labels }),
        onFailure: ({ message }) => M.FailedChangeLabels({ op, seq, reason: message })
      }))
  }))
}

export const IssuesCommandsLayer = Layer.mergeAll(
  LoadIssues.layer,
  LoadIssue.layer,
  LoadComments.layer,
  LoadLabels.layer,
  FindRelated.layer,
  AssignIssue.layer,
  RenameIssue.layer,
  CloseIssue.layer,
  PostComment.layer,
  ChangeLabel.layer
).pipe(Layer.provide(Api.layer))
