import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "../api.js"
import { call, Filter, Hit, Issue, IssueComment, IssueDetail } from "../domain/Desk.ts"

// ---------------------------------------------------------------------------
// Messages and events

const Origin = Schema.Literals(["detail", "row"])
type Origin = typeof Origin.Type

export const IssuesPageMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededFetchIssues: { token: Schema.Number, issues: Schema.Array(Issue) },
  FailedFetchIssues: { token: Schema.Number, message: Schema.String },

  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededFetchIssue: { token: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { token: Schema.Number, message: Schema.String },

  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  SucceededAssign: { seq: Schema.Number, id: Schema.Number, assignee: Schema.String },
  FailedAssign: { seq: Schema.Number, id: Schema.Number, origin: Origin, message: Schema.String },

  UpdatedTitleInput: { title: Schema.String },
  ClickedRename: {},
  SucceededRenameIssue: { seq: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedRenameIssue: { seq: Schema.Number, id: Schema.Number, message: Schema.String },

  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededCloseIssue: { seq: Schema.Number, id: Schema.Number },
  FailedCloseIssue: { seq: Schema.Number, id: Schema.Number, origin: Origin, message: Schema.String },

  SucceededFetchComments: { token: Schema.Number, comments: Schema.Array(IssueComment) },
  FailedFetchComments: { token: Schema.Number, message: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  ClickedPost: {},
  SucceededAddComment: { seq: Schema.Number, id: Schema.Number, comment: IssueComment },
  FailedAddComment: { seq: Schema.Number, id: Schema.Number, message: Schema.String },

  SucceededFetchLabels: { token: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { token: Schema.Number, message: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  ClickedAddLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededChangeLabels: { seq: Schema.Number, id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedChangeLabels: { seq: Schema.Number, id: Schema.Number, message: Schema.String },

  SucceededSearchRelated: { token: Schema.Number, hits: Schema.Array(Hit) },
  FailedSearchRelated: { token: Schema.Number, message: Schema.String },
  ClickedRelatedHit: { id: Schema.Number }
})
type IssuesPageMessage = typeof IssuesPageMessage.Type

export const IssuesPageEvents = UiSchema.TaggedEnum({
  /** The number of rows in the list of open issues, whenever it is known. */
  CountedOpenIssues: { count: Schema.Number },
  /** The user opened a related help hit for an issue's title. */
  RequestedHelp: { query: Schema.String, hitId: Schema.Number }
})

// ---------------------------------------------------------------------------
// Commands: each wraps one backend call and answers this page's messages.

const M = IssuesPageMessage

class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { token: Schema.Number, filter: Filter },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ filter, token }) =>
    call(() => api.fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (issues) => M.SucceededFetchIssues({ token, issues }),
      onFailure: (message) => M.FailedFetchIssues({ token, message })
    }))
  )
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { token: Schema.Number, id: Schema.Number },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, token }) =>
    call(() => api.fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => M.SucceededFetchIssue({ token, issue }),
      onFailure: (message) => M.FailedFetchIssue({ token, message })
    }))
  )
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { seq: Schema.Number, id: Schema.Number, user: Schema.String, origin: Origin },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, origin, seq, user }) =>
    call(() => api.assign(id, user)).pipe(Effect.match({
      onSuccess: (answer) => M.SucceededAssign({ seq, id, assignee: answer.assignee }),
      onFailure: (message) => M.FailedAssign({ seq, id, origin, message })
    }))
  )
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { seq: Schema.Number, id: Schema.Number, title: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, seq, title }) =>
    call(() => api.renameIssue(id, title)).pipe(Effect.match({
      onSuccess: (answer) => M.SucceededRenameIssue({ seq, id, title: answer.title }),
      onFailure: (message) => M.FailedRenameIssue({ seq, id, message })
    }))
  )
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { seq: Schema.Number, id: Schema.Number, origin: Origin },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, origin, seq }) =>
    call(() => api.closeIssue(id)).pipe(Effect.match({
      onSuccess: () => M.SucceededCloseIssue({ seq, id }),
      onFailure: (message) => M.FailedCloseIssue({ seq, id, origin, message })
    }))
  )
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { token: Schema.Number, id: Schema.Number },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, token }) =>
    call(() => api.fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => M.SucceededFetchComments({ token, comments }),
      onFailure: (message) => M.FailedFetchComments({ token, message })
    }))
  )
}

class AddComment extends Command.Service<AddComment>()("issues/AddComment", {
  args: { seq: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ author, id, seq, text }) =>
    call(() => api.addComment(id, author, text)).pipe(Effect.match({
      onSuccess: (comment) => M.SucceededAddComment({ seq, id, comment }),
      onFailure: (message) => M.FailedAddComment({ seq, id, message })
    }))
  )
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { token: Schema.Number, id: Schema.Number },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, token }) =>
    call(() => api.fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => M.SucceededFetchLabels({ token, labels }),
      onFailure: (message) => M.FailedFetchLabels({ token, message })
    }))
  )
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { seq: Schema.Number, id: Schema.Number, label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, label, seq }) =>
    call(() => api.addLabel(id, label)).pipe(Effect.match({
      onSuccess: (labels) => M.SucceededChangeLabels({ seq, id, labels }),
      onFailure: (message) => M.FailedChangeLabels({ seq, id, message })
    }))
  )
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { seq: Schema.Number, id: Schema.Number, label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ id, label, seq }) =>
    call(() => api.removeLabel(id, label)).pipe(Effect.match({
      onSuccess: (labels) => M.SucceededChangeLabels({ seq, id, labels }),
      onFailure: (message) => M.FailedChangeLabels({ seq, id, message })
    }))
  )
}

class SearchRelated extends Command.Service<SearchRelated>()("issues/SearchRelated", {
  args: { token: Schema.Number, q: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(({ q, token }) =>
    call(() => api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => M.SucceededSearchRelated({ token, hits }),
      onFailure: (message) => M.FailedSearchRelated({ token, message })
    }))
  )
}

// ---------------------------------------------------------------------------
// Model
//
// Fetched data is kept as the server last answered it. Writes in the air are
// kept apart, as pending operations, and laid over that data when it is
// shown: a declined write just drops its operation, so whatever the server
// answered meanwhile (a reload, another write) is never lost or overwritten.

const Load = Schema.Literals(["loading", "loaded", "failed"])

const IssueOp = Schema.Struct({
  seq: Schema.Number,
  id: Schema.Number,
  kind: Schema.Literals(["assign", "rename", "close"]),
  value: Schema.String
})
type IssueOp = typeof IssueOp.Type

const PendingPost = Schema.Struct({
  seq: Schema.Number,
  id: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  sending: Schema.Boolean
})

const LabelOp = Schema.Struct({
  seq: Schema.Number,
  id: Schema.Number,
  kind: Schema.Literals(["add", "remove"]),
  label: Schema.String
})
type LabelOp = typeof LabelOp.Type

export const IssuesPageModel = Schema.Struct({
  /** A counter for request tokens and operation ids. */
  seq: Schema.Number,
  user: Schema.String,

  filter: Filter,
  list: Load,
  listToken: Schema.Number,
  listError: Schema.String,
  issues: Schema.Array(Issue),
  ops: Schema.Array(IssueOp),
  /** The ids in the last loaded list of open issues, less the closes the server accepted since. */
  openIds: Schema.NullOr(Schema.Array(Schema.Number)),
  rowError: Schema.NullOr(Schema.String),

  selected: Schema.NullOr(Schema.Number),
  detail: Load,
  detailToken: Schema.Number,
  detailError: Schema.String,
  /** `null` once loaded means the server has no such issue. */
  detailIssue: Schema.NullOr(IssueDetail),
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String),
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,

  comments: Load,
  commentsToken: Schema.Number,
  commentsError: Schema.String,
  commentItems: Schema.Array(IssueComment),
  posts: Schema.Array(PendingPost),

  labels: Load,
  labelsToken: Schema.Number,
  labelsError: Schema.String,
  labelItems: Schema.Array(Schema.String),
  labelOps: Schema.Array(LabelOp),

  related: Schema.Literals(["idle", "loading", "loaded", "failed"]),
  relatedToken: Schema.Number,
  relatedQuery: Schema.String,
  relatedHits: Schema.Array(Hit),
  relatedError: Schema.String
})
export type IssuesPageModel = typeof IssuesPageModel.Type

// ---------------------------------------------------------------------------
// Derived values

const opsFor = (ops: ReadonlyArray<IssueOp>, id: number) =>
  ops.filter((op) => op.id === id).sort((a, b) => a.seq - b.seq)

const isClosing = (model: IssuesPageModel, id: number) =>
  model.ops.some((op) => op.id === id && op.kind === "close")

/** The rows of the list as shown: the server's answer with the writes in the air laid over it. */
export const visibleIssues = (model: IssuesPageModel): ReadonlyArray<Issue> =>
  model.issues
    .filter((issue) => !(model.filter === "open" && isClosing(model, issue.id)))
    .map((issue) =>
      opsFor(model.ops, issue.id).reduce<Issue>(
        (row, op) =>
          op.kind === "assign"
            ? { ...row, assignee: op.value }
            : op.kind === "rename"
            ? { ...row, title: op.value }
            : row,
        issue
      )
    )

const visibleTitle = (model: IssuesPageModel, issue: IssueDetail): string =>
  opsFor(model.ops, issue.id).reduce((title, op) => op.kind === "rename" ? op.value : title, issue.title)

export const visibleLabels = (model: IssuesPageModel): ReadonlyArray<string> => {
  const id = model.selected
  if (id === null) return []
  return model.labelOps
    .filter((op) => op.id === id)
    .sort((a, b) => a.seq - b.seq)
    .reduce<ReadonlyArray<string>>(
      (labels, op) =>
        op.kind === "add"
          ? labels.includes(op.label) ? labels : [...labels, op.label]
          : labels.filter((label) => label !== op.label),
      model.labelItems
    )
}

/**
 * The open-issue count, once the open issues have loaded: the rows of the
 * list of open issues as it shows them, closes in the air taken off.
 */
const countEvents = (model: IssuesPageModel) =>
  model.openIds === null
    ? []
    : [IssuesPageEvents.CountedOpenIssues({
      count: model.openIds.filter((id) => !isClosing(model, id)).length
    })]

const without = <A extends { readonly seq: number }>(seq: number) => (items: ReadonlyArray<A>) =>
  items.filter((item) => item.seq !== seq)

const initialModel: IssuesPageModel = {
  seq: 1,
  user: "guest",
  filter: "open",
  list: "loading",
  listToken: 0,
  listError: "",
  issues: [],
  ops: [],
  openIds: null,
  rowError: null,
  selected: null,
  detail: "loading",
  detailToken: -1,
  detailError: "",
  detailIssue: null,
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null,
  titleInput: "",
  commentInput: "",
  labelInput: "",
  comments: "loading",
  commentsToken: -1,
  commentsError: "",
  commentItems: [],
  posts: [],
  labels: "loading",
  labelsToken: -1,
  labelsError: "",
  labelItems: [],
  labelOps: [],
  related: "idle",
  relatedToken: -1,
  relatedQuery: "",
  relatedHits: [],
  relatedError: ""
}

const RELATED_MAX = 3

// ---------------------------------------------------------------------------
// Component

export const IssuesPageNoDeps = Html.component({
  name: "IssuesPage",
  model: IssuesPageModel,
  message: IssuesPageMessage,
  events: IssuesPageEvents
}).make({
  init: ($) => $.set(initialModel).run(FetchIssues.make({ token: 0, filter: "open" })),
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),

    // The list ------------------------------------------------------------
    ClickedFilter: ($, { filter }) => {
      if (filter === $.model.filter) return $.model
      const token = $.model.seq
      return $.evolve({ seq: token + 1, filter, list: "loading", listToken: token, listError: "", issues: [] })
        .run(FetchIssues.make({ token, filter }))
    },
    SucceededFetchIssues: ($, { issues, token }) => {
      if (token !== $.model.listToken) return $.model
      const next: IssuesPageModel = {
        ...$.model,
        list: "loaded",
        issues,
        openIds: $.model.filter === "open" ? issues.map((issue) => issue.id) : $.model.openIds
      }
      return $.set(next).emit(...countEvents(next))
    },
    FailedFetchIssues: ($, { message, token }) =>
      token !== $.model.listToken ? $.model : $.evolve({ list: "failed", listError: message }),

    // The detail ----------------------------------------------------------
    ClickedIssue: ($, { id }) => {
      if (id === $.model.selected) return $.model
      const token = $.model.seq
      return $.evolve({
        seq: token + 3,
        selected: id,
        detail: "loading",
        detailToken: token,
        detailError: "",
        detailIssue: null,
        assignError: null,
        renameError: null,
        closeError: null,
        postError: null,
        labelError: null,
        titleInput: "",
        commentInput: "",
        labelInput: "",
        comments: "loading",
        commentsToken: token + 1,
        commentsError: "",
        commentItems: [],
        // Accepted posts are in the server's comments now; ones in the air stay
        // until they land.
        posts: (posts) => posts.filter((post) => post.sending),
        labels: "loading",
        labelsToken: token + 2,
        labelsError: "",
        labelItems: [],
        related: "idle",
        relatedToken: -1,
        relatedQuery: "",
        relatedHits: [],
        relatedError: ""
      }).run(
        FetchIssue.make({ token, id }),
        FetchComments.make({ token: token + 1, id }),
        FetchLabels.make({ token: token + 2, id })
      )
    },
    ClickedRetry: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const token = $.model.seq
      return $.evolve({ seq: token + 1, detail: "loading", detailToken: token, detailError: "" })
        .run(FetchIssue.make({ token, id }))
    },
    SucceededFetchIssue: ($, { issue, token }) => {
      if (token !== $.model.detailToken) return $.model
      const step = $.evolve({ detail: "loaded", detailIssue: issue })
      if (issue === null) return step
      const m = $.model
      if (m.relatedQuery === issue.title && m.related !== "failed" && m.related !== "idle") return step
      const relatedToken = m.seq
      return $.evolve({
        detail: "loaded",
        detailIssue: issue,
        seq: relatedToken + 1,
        related: "loading",
        relatedToken,
        relatedQuery: issue.title,
        relatedHits: [],
        relatedError: ""
      }).run(SearchRelated.make({ token: relatedToken, q: issue.title }))
    },
    FailedFetchIssue: ($, { message, token }) =>
      token !== $.model.detailToken ? $.model : $.evolve({ detail: "failed", detailError: message }),

    // Assigning -------------------------------------------------------------
    ClickedAssign: ($) => {
      const id = $.model.selected
      const user = $.model.user.trim()
      if (id === null || user === "") return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        assignError: null,
        ops: (ops) => [...ops, { seq, id, kind: "assign" as const, value: user }]
      }).run(AssignIssue.make({ seq, id, user, origin: "detail" }))
    },
    ClickedRowAssign: ($, { id }) => {
      const user = $.model.user.trim()
      if (user === "") return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        rowError: null,
        ops: (ops) => [...ops, { seq, id, kind: "assign" as const, value: user }]
      }).run(AssignIssue.make({ seq, id, user, origin: "row" }))
    },
    SucceededAssign: ($, { assignee, id, seq }) =>
      $.evolve({
        ops: without(seq),
        issues: (issues) => issues.map((issue) => issue.id === id ? { ...issue, assignee } : issue)
      }),
    FailedAssign: ($, { id, message, origin, seq }) =>
      origin === "row"
        ? $.evolve({ ops: without(seq), rowError: message })
        : $.evolve({
          ops: without(seq),
          assignError: (error) => id === $.model.selected ? message : error
        }),

    // Renaming --------------------------------------------------------------
    UpdatedTitleInput: ($, { title }) => $.evolve({ titleInput: title }),
    ClickedRename: ($) => {
      const id = $.model.selected
      const title = $.model.titleInput.trim()
      if (id === null || title === "") return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        renameError: null,
        ops: (ops) => [...ops, { seq, id, kind: "rename" as const, value: title }]
      }).run(RenameIssue.make({ seq, id, title }))
    },
    SucceededRenameIssue: ($, { id, seq, title }) =>
      $.evolve({
        ops: without(seq),
        issues: (issues) => issues.map((issue) => issue.id === id ? { ...issue, title } : issue),
        detailIssue: (issue) => issue !== null && issue.id === id ? { ...issue, title } : issue
      }),
    FailedRenameIssue: ($, { id, message, seq }) =>
      $.evolve({
        ops: without(seq),
        renameError: (error) => id === $.model.selected ? message : error
      }),

    // Closing ---------------------------------------------------------------
    ClickedClose: ($) => {
      const id = $.model.selected
      if (id === null || isClosing($.model, id)) return $.model
      const seq = $.model.seq
      const next: IssuesPageModel = {
        ...$.model,
        seq: seq + 1,
        closeError: null,
        ops: [...$.model.ops, { seq, id, kind: "close", value: "" }]
      }
      return $.set(next).emit(...countEvents(next)).run(CloseIssue.make({ seq, id, origin: "detail" }))
    },
    ClickedRowClose: ($, { id }) => {
      if (isClosing($.model, id)) return $.model
      const seq = $.model.seq
      const next: IssuesPageModel = {
        ...$.model,
        seq: seq + 1,
        rowError: null,
        ops: [...$.model.ops, { seq, id, kind: "close", value: "" }]
      }
      return $.set(next).emit(...countEvents(next)).run(CloseIssue.make({ seq, id, origin: "row" }))
    },
    SucceededCloseIssue: ($, { id, seq }) => {
      const m = $.model
      const next: IssuesPageModel = {
        ...m,
        ops: without<IssueOp>(seq)(m.ops),
        issues: m.filter === "open" ? m.issues.filter((issue) => issue.id !== id) : m.issues,
        openIds: m.openIds === null ? null : m.openIds.filter((open) => open !== id)
      }
      return $.set(next).emit(...countEvents(next))
    },
    FailedCloseIssue: ($, { id, message, origin, seq }) => {
      const m = $.model
      const next: IssuesPageModel = {
        ...m,
        ops: without<IssueOp>(seq)(m.ops),
        rowError: origin === "row" ? message : m.rowError,
        closeError: origin === "detail" && id === m.selected ? message : m.closeError
      }
      return $.set(next).emit(...countEvents(next))
    },

    // Comments --------------------------------------------------------------
    SucceededFetchComments: ($, { comments, token }) =>
      token !== $.model.commentsToken ? $.model : $.evolve({
        comments: "loaded",
        commentItems: comments,
        // The server's answer already holds every accepted post.
        posts: (posts) => posts.filter((post) => post.sending || post.id !== $.model.selected)
      }),
    FailedFetchComments: ($, { message, token }) =>
      token !== $.model.commentsToken ? $.model : $.evolve({ comments: "failed", commentsError: message }),
    UpdatedCommentInput: ($, { text }) => $.evolve({ commentInput: text }),
    ClickedPost: ($) => {
      const id = $.model.selected
      const text = $.model.commentInput.trim()
      const author = $.model.user
      if (id === null || text === "") return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        commentInput: "",
        postError: null,
        posts: (posts) => [...posts, { seq, id, author, text, sending: true }]
      }).run(AddComment.make({ seq, id, author, text }))
    },
    SucceededAddComment: ($, { comment, seq }) =>
      $.evolve({
        posts: (posts) =>
          posts.map((post) =>
            post.seq === seq ? { ...post, author: comment.author, text: comment.text, sending: false } : post
          )
      }),
    FailedAddComment: ($, { id, message, seq }) =>
      $.evolve({
        posts: without(seq),
        postError: (error) => id === $.model.selected ? message : error
      }),

    // Labels ----------------------------------------------------------------
    SucceededFetchLabels: ($, { labels, token }) =>
      token !== $.model.labelsToken ? $.model : $.evolve({ labels: "loaded", labelItems: labels }),
    FailedFetchLabels: ($, { message, token }) =>
      token !== $.model.labelsToken ? $.model : $.evolve({ labels: "failed", labelsError: message }),
    UpdatedLabelInput: ($, { label }) => $.evolve({ labelInput: label }),
    ClickedAddLabel: ($) => {
      const id = $.model.selected
      const label = $.model.labelInput.trim()
      if (id === null || label === "" || $.model.labels !== "loaded") return $.model
      if (visibleLabels($.model).includes(label)) return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        labelInput: "",
        labelError: null,
        labelOps: (ops) => [...ops, { seq, id, kind: "add" as const, label }]
      }).run(AddLabel.make({ seq, id, label }))
    },
    ClickedRemoveLabel: ($, { label }) => {
      const id = $.model.selected
      if (id === null || !visibleLabels($.model).includes(label)) return $.model
      const seq = $.model.seq
      return $.evolve({
        seq: seq + 1,
        labelError: null,
        labelOps: (ops) => [...ops, { seq, id, kind: "remove" as const, label }]
      }).run(RemoveLabel.make({ seq, id, label }))
    },
    SucceededChangeLabels: ($, { id, labels, seq }) =>
      $.evolve({
        labelOps: without(seq),
        labelItems: (items) => id === $.model.selected && $.model.labels === "loaded" ? labels : items
      }),
    FailedChangeLabels: ($, { id, message, seq }) =>
      $.evolve({
        labelOps: without(seq),
        labelError: (error) => id === $.model.selected ? message : error
      }),

    // Related help ------------------------------------------------------------
    SucceededSearchRelated: ($, { hits, token }) =>
      token !== $.model.relatedToken ? $.model : $.evolve({ related: "loaded", relatedHits: hits }),
    FailedSearchRelated: ($, { message, token }) =>
      token !== $.model.relatedToken ? $.model : $.evolve({ related: "failed", relatedError: message }),
    ClickedRelatedHit: ($, { id }) =>
      $.emit(IssuesPageEvents.RequestedHelp({ query: $.model.relatedQuery, hitId: id }))
  },
  view: (h, model) => {
    const button = (testId: string, msg: IssuesPageMessage, label: string) =>
      h.button.attr("type", "button").attr("data-testid", testId).on("click", msg).children(label)

    const rows = visibleIssues(model)
    const listView = model.list === "loading"
      ? h.p.attr("role", "status").children(`loading ${model.filter} issues`)
      : model.list === "failed"
      ? h.p.attr("role", "alert").children(`list error: ${model.listError}`)
      : rows.length === 0
      ? h.p(`no ${model.filter} issues`)
      : h.ul.class("issue-list").children(rows.map((issue) =>
        h.li.key(String(issue.id)).class(issue.id === model.selected ? "selected" : "").children(
          h.span.attr("data-testid", "issue").attr("role", "button").attr("tabindex", "0")
            .attr("aria-pressed", issue.id === model.selected ? "true" : "false")
            .on("click", M.ClickedIssue({ id: issue.id }))
            .on("keydown", ({ key }) => key === "Enter" || key === " " ? M.ClickedIssue({ id: issue.id }) : undefined)
            .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
          " ",
          button("row-assign", M.ClickedRowAssign({ id: issue.id }), `assign to ${model.user}`),
          model.filter === "open" && " ",
          model.filter === "open" && button("row-close", M.ClickedRowClose({ id: issue.id }), "close")
        )
      ))

    const id = model.selected
    const detailView = id === null ? h.p("select an issue") : (() => {
      const issue = model.detailIssue
      const heading = model.detail === "loading"
        ? h.p.attr("role", "status").children(`loading #${id}`)
        : model.detail === "failed"
        ? h.p.attr("role", "alert").children(`detail error: ${model.detailError}`)
        : issue === null
        ? h.p.attr("role", "alert").children(`detail error: issue #${id} not found`)
        : h.div(h.h2(`#${issue.id} ${visibleTitle(model, issue)}`), h.p(issue.body))

      const commentRows = [
        ...model.commentItems.map((c, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` })),
        ...model.posts.filter((p) => p.id === id).map((p) => ({
          key: `p${p.seq}`,
          text: p.sending ? `${p.author}: ${p.text} (sending…)` : `${p.author}: ${p.text}`
        }))
      ]
      const commentsView = h.section.attr("data-testid", "comments").attr("aria-label", "Comments").children(
        h.h3("Comments"),
        model.comments === "loading"
          ? h.p.attr("role", "status").children("loading comments")
          : model.comments === "failed"
          ? h.p.attr("role", "alert").children(`comments error: ${model.commentsError}`)
          : null,
        model.comments !== "loading" && commentRows.length > 0 && h.ul(commentRows.map((row) =>
          h.li.key(row.key).attr("data-testid", "comment").children(row.text)
        )),
        h.form.on("submit", M.ClickedPost()).children(
          h.input.attr("type", "text").attr("data-testid", "comment-input").attr("aria-label", "Comment")
            .value(model.commentInput)
            .on("input", ({ value }) => M.UpdatedCommentInput({ text: value })),
          " ",
          h.button.attr("type", "submit").attr("data-testid", "post").children("post")
        ),
        model.postError !== null && h.p.attr("role", "alert").children(`post error: ${model.postError}`)
      )

      const labels = visibleLabels(model)
      const labelsView = h.section.attr("data-testid", "labels").attr("aria-label", "Labels").children(
        h.h3("Labels"),
        model.labels === "loading"
          ? h.p.attr("role", "status").children("loading labels")
          : model.labels === "failed"
          ? h.p.attr("role", "alert").children(`labels error: ${model.labelsError}`)
          : h.ul.class("labels").children(labels.map((label) =>
            h.li.key(label).children(
              h.span.attr("data-testid", "label").children(label),
              " ",
              button("remove-label", M.ClickedRemoveLabel({ label }), `remove ${label}`)
            )
          )),
        h.form.on("submit", M.ClickedAddLabel()).children(
          h.input.attr("type", "text").attr("data-testid", "label-input").attr("aria-label", "New label")
            .value(model.labelInput)
            .on("input", ({ value }) => M.UpdatedLabelInput({ label: value })),
          " ",
          h.button.attr("type", "submit").attr("data-testid", "add-label").children("add label")
        ),
        model.labelError !== null && h.p.attr("role", "alert").children(`label error: ${model.labelError}`)
      )

      const relatedView = model.detail === "loaded" && issue !== null &&
        h.section.attr("data-testid", "related").attr("aria-label", "Related help").children(
          h.h3("Related help"),
          model.related === "loading" || model.related === "idle"
            ? h.p.attr("role", "status").children("finding related help")
            : model.related === "failed"
            ? h.p.attr("role", "alert").children(`related help failed: ${model.relatedError}`)
            : model.relatedHits.length === 0
            ? h.p("no related help")
            : h.ul(model.relatedHits.slice(0, RELATED_MAX).map((hit) =>
              h.li.key(String(hit.id)).children(
                button("related-hit", M.ClickedRelatedHit({ id: hit.id }), hit.name)
              )
            ))
        )

      return h.div(
        heading,
        button("retry", M.ClickedRetry(), "retry"),
        h.div.class("actions").children(
          button("assign", M.ClickedAssign(), `assign to ${model.user}`),
          model.assignError !== null && h.p.attr("role", "alert").children(model.assignError),
          h.form.on("submit", M.ClickedRename()).children(
            h.input.attr("type", "text").attr("data-testid", "title-input").attr("aria-label", "New title")
              .value(model.titleInput)
              .on("input", ({ value }) => M.UpdatedTitleInput({ title: value })),
            " ",
            h.button.attr("type", "submit").attr("data-testid", "rename").children("rename")
          ),
          model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
          button("close", M.ClickedClose(), "close"),
          model.closeError !== null && h.p.attr("role", "alert").children(`close error: ${model.closeError}`)
        ),
        relatedView,
        commentsView,
        labelsView
      )
    })()

    return h.section.class("issues").attr("aria-label", "Issues").children(
      h.div.class("toolbar").children(
        h.label.attr("for", "issues-user").children("Current user"),
        " ",
        h.input.id("issues-user").attr("type", "text").attr("data-testid", "user")
          .value(model.user)
          .on("input", ({ value }) => M.UpdatedUser({ user: value })),
        " ",
        h.button.attr("type", "button").attr("data-testid", "filter-open")
          .attr("aria-pressed", model.filter === "open" ? "true" : "false")
          .on("click", M.ClickedFilter({ filter: "open" })).children("open"),
        " ",
        h.button.attr("type", "button").attr("data-testid", "filter-closed")
          .attr("aria-pressed", model.filter === "closed" ? "true" : "false")
          .on("click", M.ClickedFilter({ filter: "closed" })).children("closed")
      ),
      model.rowError !== null &&
        h.p.attr("data-testid", "row-error").attr("role", "alert").children(`row error: ${model.rowError}`),
      h.div.class("panes").children(
        h.div.attr("data-testid", "list").attr("aria-label", "Issue list").children(listView),
        h.div.attr("data-testid", "detail").attr("aria-label", "Issue detail").children(detailView)
      )
    )
  }
})

export const IssuesPage = IssuesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(
    FetchIssues.layer,
    FetchIssue.layer,
    AssignIssue.layer,
    RenameIssue.layer,
    CloseIssue.layer,
    FetchComments.layer,
    AddComment.layer,
    FetchLabels.layer,
    AddLabel.layer,
    RemoveLabel.layer,
    SearchRelated.layer
  ))
)
