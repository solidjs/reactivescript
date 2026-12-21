import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt } from "./attempt"

const Filter = Schema.Literals(["open", "closed"])
/** Where a row action or a detail action came from: its errors show in different places. */
const Origin = Schema.Literals(["row", "detail"])
const LoadStatus = Schema.Literals(["loading", "loaded", "failed"])

const IssueRow = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
const IssueDetail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const ServerComment = Schema.Struct({ author: Schema.String, text: Schema.String })
const CommentRow = Schema.Struct({
  localId: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  /** a comment posted and not yet accepted by the server */
  sending: Schema.Boolean
})

/** The selected issue. `Idle` is nothing selected. */
const Detail = UiSchema.TaggedEnum({
  Idle: {},
  Loading: { id: Schema.Number },
  Loaded: { issue: IssueDetail },
  Missing: { id: Schema.Number },
  Failed: { id: Schema.Number, reason: Schema.String }
})

const Related = UiSchema.TaggedEnum({
  Idle: {},
  Searching: { q: Schema.String },
  Found: { q: Schema.String, hits: Schema.Array(Hit) },
  Failed: { q: Schema.String, reason: Schema.String }
})

const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededFetchIssues: { filter: Filter, issues: Schema.Array(IssueRow) },
  FailedFetchIssues: { filter: Filter, reason: Schema.String },
  ClickedIssue: { id: Schema.Number },
  UpdatedTitle: { title: Schema.String },
  ClickedRetry: {},
  ClickedRename: {},
  SucceededRename: { id: Schema.Number },
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedAssign: { id: Schema.Number, origin: Origin },
  SucceededAssign: { id: Schema.Number },
  FailedAssign: { id: Schema.Number, origin: Origin, previous: Schema.NullOr(Schema.String), reason: Schema.String },
  ClickedClose: { id: Schema.Number, origin: Origin },
  SucceededClose: { id: Schema.Number },
  FailedClose: {
    id: Schema.Number,
    origin: Origin,
    issue: Schema.NullOr(IssueRow),
    index: Schema.Number,
    reason: Schema.String
  },
  FetchedIssue: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { id: Schema.Number, reason: Schema.String },
  FetchedRelated: { id: Schema.Number, q: Schema.String, hits: Schema.Array(Hit) },
  FailedRelated: { id: Schema.Number, q: Schema.String, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number },
  FetchedComments: { id: Schema.Number, comments: Schema.Array(ServerComment) },
  FailedFetchComments: { id: Schema.Number, reason: Schema.String },
  UpdatedCommentDraft: { text: Schema.String },
  ClickedPost: {},
  SucceededPost: { id: Schema.Number, localId: Schema.Number, comment: ServerComment },
  FailedPost: { id: Schema.Number, localId: Schema.Number, reason: Schema.String },
  FetchedLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabelDraft: { label: Schema.String },
  ClickedAddLabel: {},
  FailedAddLabel: { id: Schema.Number, label: Schema.String, reason: Schema.String },
  ClickedRemoveLabel: { label: Schema.String, index: Schema.Number },
  FailedRemoveLabel: { id: Schema.Number, label: Schema.String, index: Schema.Number, reason: Schema.String },
  SucceededLabelChange: { id: Schema.Number, labels: Schema.Array(Schema.String) }
})

/** Events to the app: the open count, and a related-help link to open. */
const IssuesEvents = UiSchema.TaggedEnum({
  CountedOpenIssues: { count: Schema.Number },
  OpenedRelatedHelp: { query: Schema.String, id: Schema.Number }
})

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  listStatus: LoadStatus,
  listError: Schema.String,
  issues: Schema.Array(IssueRow),
  rowError: Schema.NullOr(Schema.String),
  detail: Detail,
  title: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  related: Related,
  commentStatus: LoadStatus,
  commentsLoadError: Schema.String,
  comments: Schema.Array(CommentRow),
  nextLocalId: Schema.Number,
  commentDraft: Schema.String,
  postError: Schema.NullOr(Schema.String),
  labelStatus: LoadStatus,
  labelLoadError: Schema.String,
  labels: Schema.Array(Schema.String),
  labelDraft: Schema.String,
  labelError: Schema.NullOr(Schema.String)
})

type IssuesState = typeof IssuesModel.Type
type IssueRowValue = typeof IssueRow.Type
type DetailValue = typeof Detail.Type

const idOf = (detail: DetailValue): number | null =>
  Detail.match(detail, {
    Idle: () => null,
    Loading: ({ id }) => id,
    Loaded: ({ issue }) => issue.id,
    Missing: ({ id }) => id,
    Failed: ({ id }) => id
  })

const loadedIssue = (m: IssuesState) => (m.detail._tag === "Loaded" ? m.detail.issue : null)

const setAssignee = (issues: ReadonlyArray<IssueRowValue>, id: number, assignee: string | null) =>
  issues.map((issue) => (issue.id === id ? { ...issue, assignee } : issue))

const setTitle = (issues: ReadonlyArray<IssueRowValue>, id: number, title: string) =>
  issues.map((issue) => (issue.id === id ? { ...issue, title } : issue))

const insertAt = <A>(items: ReadonlyArray<A>, index: number, item: A): ReadonlyArray<A> =>
  [...items.slice(0, index), item, ...items.slice(index)]

/** The rows to put back after a declined close, or null when the open list should not change. */
const reinstated = (m: IssuesState, id: number, issue: IssueRowValue | null, index: number) => {
  if (issue === null || index < 0 || m.filter !== "open" || m.listStatus !== "loaded") return null
  if (m.issues.some((row) => row.id === id)) return null
  return insertAt(m.issues, Math.min(index, m.issues.length), issue)
}

const isRelatedFor = (m: IssuesState, id: number, q: string) =>
  idOf(m.detail) === id && m.related._tag === "Searching" && m.related.q === q

class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { filter: Filter },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ filter }) =>
    attempt(() => Api.fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (issues) => IssuesMessage.SucceededFetchIssues({ filter, issues }),
      onFailure: (reason) => IssuesMessage.FailedFetchIssues({ filter, reason })
    }))
  )
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => Api.fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => IssuesMessage.FetchedIssue({ id, issue }),
      onFailure: (reason) => IssuesMessage.FailedFetchIssue({ id, reason })
    }))
  )
}

class FetchRelated extends Command.Service<FetchRelated>()("issues/FetchRelated", {
  args: { id: Schema.Number, q: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, q }) =>
    attempt(() => Api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => IssuesMessage.FetchedRelated({ id, q, hits }),
      onFailure: (reason) => IssuesMessage.FailedRelated({ id, q, reason })
    }))
  )
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { id: Schema.Number, user: Schema.String, previous: Schema.NullOr(Schema.String), origin: Origin },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, user, previous, origin }) =>
    attempt(() => Api.assign(id, user)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededAssign({ id }),
      onFailure: (reason) => IssuesMessage.FailedAssign({ id, origin, previous, reason })
    }))
  )
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, title, previous }) =>
    attempt(() => Api.renameIssue(id, title)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededRename({ id }),
      onFailure: (reason) => IssuesMessage.FailedRename({ id, previous, reason })
    }))
  )
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { id: Schema.Number, origin: Origin, issue: Schema.NullOr(IssueRow), index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, origin, issue, index }) =>
    attempt(() => Api.closeIssue(id)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededClose({ id }),
      onFailure: (reason) => IssuesMessage.FailedClose({ id, origin, issue, index, reason })
    }))
  )
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => Api.fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => IssuesMessage.FetchedComments({ id, comments }),
      onFailure: (reason) => IssuesMessage.FailedFetchComments({ id, reason })
    }))
  )
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { id: Schema.Number, localId: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, localId, author, text }) =>
    attempt(() => Api.addComment(id, author, text)).pipe(Effect.match({
      onSuccess: (comment) => IssuesMessage.SucceededPost({
        id,
        localId,
        comment: { author: comment.author, text: comment.text }
      }),
      onFailure: (reason) => IssuesMessage.FailedPost({ id, localId, reason })
    }))
  )
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => Api.fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.FetchedLabels({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedFetchLabels({ id, reason })
    }))
  )
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, label }) =>
    attempt(() => Api.addLabel(id, label)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededLabelChange({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedAddLabel({ id, label, reason })
    }))
  )
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { id: Schema.Number, label: Schema.String, index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, label, index }) =>
    attempt(() => Api.removeLabel(id, label)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededLabelChange({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedRemoveLabel({ id, label, index, reason })
    }))
  )
}

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
}).make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      listStatus: "loading",
      listError: "",
      issues: [],
      rowError: null,
      detail: Detail.Idle(),
      title: "",
      assignError: null,
      renameError: null,
      closeError: null,
      related: Related.Idle(),
      commentStatus: "loading",
      commentsLoadError: "",
      comments: [],
      nextLocalId: 1,
      commentDraft: "",
      postError: null,
      labelStatus: "loading",
      labelLoadError: "",
      labels: [],
      labelDraft: "",
      labelError: null
    }).run(FetchIssues.make({ filter: "open" })),
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),

    ClickedFilter: ($, { filter }) =>
      filter === $.model.filter
        ? $.model
        : $.evolve({ filter, listStatus: "loading", listError: "", issues: [], rowError: null })
          .run(FetchIssues.make({ filter })),

    SucceededFetchIssues: ($, { filter, issues }) => {
      if (filter !== $.model.filter) return $.model
      const step = $.evolve({ listStatus: "loaded", listError: "", issues })
      return filter === "open" ? step.emit(IssuesEvents.CountedOpenIssues({ count: issues.length })) : step
    },

    FailedFetchIssues: ($, { filter, reason }) =>
      filter !== $.model.filter ? $.model : $.evolve({ listStatus: "failed", listError: reason }),

    ClickedIssue: ($, { id }) =>
      $.evolve({
        detail: Detail.Loading({ id }),
        title: "",
        assignError: null,
        renameError: null,
        closeError: null,
        related: Related.Idle(),
        commentStatus: "loading",
        commentsLoadError: "",
        comments: [],
        commentDraft: "",
        postError: null,
        labelStatus: "loading",
        labelLoadError: "",
        labels: [],
        labelDraft: "",
        labelError: null
      }).run(FetchIssue.make({ id }), FetchComments.make({ id }), FetchLabels.make({ id })),

    UpdatedTitle: ($, { title }) => $.evolve({ title }),

    ClickedRetry: ($) => {
      const id = idOf($.model.detail)
      return id === null ? $.model : $.evolve({ detail: Detail.Loading({ id }) }).run(FetchIssue.make({ id }))
    },

    FetchedIssue: ($, { id, issue }) => {
      if (idOf($.model.detail) !== id) return $.model
      if (issue === null) return $.evolve({ detail: Detail.Missing({ id }) })
      return $.evolve({
        detail: Detail.Loaded({ issue }),
        related: Related.Searching({ q: issue.title })
      }).run(FetchRelated.make({ id, q: issue.title }))
    },

    FailedFetchIssue: ($, { id, reason }) =>
      idOf($.model.detail) !== id ? $.model : $.evolve({ detail: Detail.Failed({ id, reason }) }),

    FetchedRelated: ($, { id, q, hits }) =>
      isRelatedFor($.model, id, q) ? $.evolve({ related: Related.Found({ q, hits }) }) : $.model,

    FailedRelated: ($, { id, q, reason }) =>
      isRelatedFor($.model, id, q) ? $.evolve({ related: Related.Failed({ q, reason }) }) : $.model,

    ClickedRelatedHit: ($, { id }) =>
      $.model.related._tag === "Found"
        ? $.emit(IssuesEvents.OpenedRelatedHelp({ query: $.model.related.q, id }))
        : $.model,

    ClickedRename: ($) => {
      const issue = loadedIssue($.model)
      const title = $.model.title.trim()
      if (issue === null || title === "") return $.model
      return $.evolve({
        renameError: null,
        detail: Detail.Loaded({ issue: { ...issue, title } }),
        issues: setTitle($.model.issues, issue.id, title)
      }).run(RenameIssue.make({ id: issue.id, title, previous: issue.title }))
    },

    SucceededRename: ($) => $.model,

    FailedRename: ($, { id, previous, reason }) => {
      const issue = loadedIssue($.model)
      const sameIssue = issue !== null && issue.id === id
      return $.evolve({
        issues: setTitle($.model.issues, id, previous),
        detail: sameIssue && issue !== null ? Detail.Loaded({ issue: { ...issue, title: previous } }) : $.model.detail,
        renameError: sameIssue ? `rename error: ${reason}` : $.model.renameError
      })
    },

    ClickedAssign: ($, { id, origin }) => {
      const previous = $.model.issues.find((issue) => issue.id === id)?.assignee ?? null
      return $.evolve({
        issues: setAssignee($.model.issues, id, $.model.user),
        rowError: origin === "row" ? null : $.model.rowError,
        assignError: origin === "detail" ? null : $.model.assignError
      }).run(AssignIssue.make({ id, user: $.model.user, previous, origin }))
    },

    SucceededAssign: ($) => $.model,

    FailedAssign: ($, { id, origin, previous, reason }) =>
      $.evolve({
        issues: setAssignee($.model.issues, id, previous),
        rowError: origin === "row" ? `row error: ${reason}` : $.model.rowError,
        assignError: origin === "detail" && idOf($.model.detail) === id
          ? `assign error: ${reason}`
          : $.model.assignError
      }),

    ClickedClose: ($, { id, origin }) => {
      const open = $.model.filter === "open"
      const index = open ? $.model.issues.findIndex((issue) => issue.id === id) : -1
      const issue = index >= 0 ? $.model.issues[index] ?? null : null
      const issues = issue === null ? $.model.issues : $.model.issues.filter((row) => row.id !== id)
      const step = $.evolve({
        issues,
        rowError: origin === "row" ? null : $.model.rowError,
        closeError: origin === "detail" ? null : $.model.closeError
      })
      const counted = issue !== null && $.model.listStatus === "loaded"
        ? step.emit(IssuesEvents.CountedOpenIssues({ count: issues.length }))
        : step
      return counted.run(CloseIssue.make({ id, origin, issue, index }))
    },

    SucceededClose: ($) => $.model,

    FailedClose: ($, { id, origin, issue, index, reason }) => {
      const rows = reinstated($.model, id, issue, index)
      const step = $.evolve({
        issues: rows ?? $.model.issues,
        rowError: origin === "row" ? `row error: ${reason}` : $.model.rowError,
        closeError: origin === "detail" && idOf($.model.detail) === id
          ? `close error: ${reason}`
          : $.model.closeError
      })
      return rows === null ? step : step.emit(IssuesEvents.CountedOpenIssues({ count: rows.length }))
    },

    FetchedComments: ($, { id, comments }) => {
      if (idOf($.model.detail) !== id) return $.model
      const base = $.model.nextLocalId
      const loaded = comments.map((comment, i) => ({
        localId: base + i,
        author: comment.author,
        text: comment.text,
        sending: false
      }))
      return $.evolve({
        commentStatus: "loaded",
        commentsLoadError: "",
        comments: [...loaded, ...$.model.comments.filter((row) => row.sending)],
        nextLocalId: base + comments.length
      })
    },

    FailedFetchComments: ($, { id, reason }) =>
      idOf($.model.detail) !== id
        ? $.model
        : $.evolve({ commentStatus: "failed", commentsLoadError: reason }),

    UpdatedCommentDraft: ($, { text }) => $.evolve({ commentDraft: text }),

    ClickedPost: ($) => {
      const id = idOf($.model.detail)
      const text = $.model.commentDraft.trim()
      if (id === null || text === "") return $.model
      const localId = $.model.nextLocalId
      const author = $.model.user
      return $.evolve({
        commentDraft: "",
        postError: null,
        nextLocalId: localId + 1,
        comments: [...$.model.comments, { localId, author, text, sending: true }]
      }).run(PostComment.make({ id, localId, author, text }))
    },

    SucceededPost: ($, { id, localId, comment }) =>
      idOf($.model.detail) !== id
        ? $.model
        : $.evolve({
          comments: $.model.comments.map((row) =>
            row.localId === localId
              ? { localId, author: comment.author, text: comment.text, sending: false }
              : row
          )
        }),

    FailedPost: ($, { id, localId, reason }) =>
      $.evolve({
        comments: $.model.comments.filter((row) => row.localId !== localId),
        postError: idOf($.model.detail) === id ? `post error: ${reason}` : $.model.postError
      }),

    FetchedLabels: ($, { id, labels }) =>
      idOf($.model.detail) !== id
        ? $.model
        : $.evolve({ labelStatus: "loaded", labelLoadError: "", labels }),

    FailedFetchLabels: ($, { id, reason }) =>
      idOf($.model.detail) !== id
        ? $.model
        : $.evolve({ labelStatus: "failed", labelLoadError: reason }),

    UpdatedLabelDraft: ($, { label }) => $.evolve({ labelDraft: label }),

    ClickedAddLabel: ($) => {
      const id = idOf($.model.detail)
      const label = $.model.labelDraft.trim()
      if (id === null || label === "" || $.model.labels.includes(label)) return $.model
      return $.evolve({
        labels: [...$.model.labels, label],
        labelDraft: "",
        labelError: null
      }).run(AddLabel.make({ id, label }))
    },

    FailedAddLabel: ($, { id, label, reason }) =>
      idOf($.model.detail) !== id
        ? $.model
        : $.evolve({
          labels: $.model.labels.filter((name) => name !== label),
          labelError: `label error: ${reason}`
        }),

    ClickedRemoveLabel: ($, { label, index }) => {
      const id = idOf($.model.detail)
      if (id === null) return $.model
      return $.evolve({
        labels: $.model.labels.filter((name) => name !== label),
        labelError: null
      }).run(RemoveLabel.make({ id, label, index }))
    },

    FailedRemoveLabel: ($, { id, label, index, reason }) => {
      if (idOf($.model.detail) !== id) return $.model
      const labels = $.model.labels.includes(label)
        ? $.model.labels
        : insertAt($.model.labels, Math.min(index, $.model.labels.length), label)
      return $.evolve({ labels, labelError: `label error: ${reason}` })
    },

    SucceededLabelChange: ($, { id, labels }) =>
      idOf($.model.detail) !== id ? $.model : $.evolve({ labels })
  },
  view: (h, model) => {
    const selected = idOf(model.detail)
    const open = model.filter === "open"
    const detail = model.detail
    const related = detail._tag === "Loaded" ? model.related : null
    return h.div(
      h.div.children(
        h.label.children(
          "User ",
          h.input.attr("data-testid", "user").value(model.user)
            .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
        ),
        h.button.attr("data-testid", "filter-open").on("click", IssuesMessage.ClickedFilter({ filter: "open" }))
          .children("Open"),
        h.button.attr("data-testid", "filter-closed").on("click", IssuesMessage.ClickedFilter({ filter: "closed" }))
          .children("Closed")
      ),
      h.div.attr("data-testid", "list").children(
        model.listStatus === "loading" && h.p.children(`loading ${model.filter} issues`),
        model.listStatus === "failed" && h.p.attr("role", "alert").children(`list error: ${model.listError}`),
        model.listStatus === "loaded" && h.ul.children(model.issues.map((issue) =>
          h.li.key(String(issue.id)).children(
            h.button.attr("data-testid", "issue")
              .on("click", IssuesMessage.ClickedIssue({ id: issue.id }))
              .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
            h.button.attr("data-testid", "row-assign")
              .on("click", IssuesMessage.ClickedAssign({ id: issue.id, origin: "row" }))
              .children(`assign to ${model.user}`),
            open && h.button.attr("data-testid", "row-close")
              .on("click", IssuesMessage.ClickedClose({ id: issue.id, origin: "row" }))
              .children("close")
          )
        ))
      ),
      model.rowError !== null && h.p.attr("data-testid", "row-error").attr("role", "alert").children(model.rowError),
      h.section.attr("data-testid", "detail").children(
        selected === null
          ? h.p.children("select an issue")
          : h.div(
            Detail.match(detail, {
              Idle: () => h.p.children("select an issue"),
              Loading: ({ id }) => h.p.children(`loading #${id}`),
              Missing: ({ id }) => h.p.attr("role", "alert").children(`detail error: issue #${id} not found`),
              Failed: ({ reason }) => h.p.attr("role", "alert").children(`detail error: ${reason}`),
              Loaded: ({ issue }) =>
                h.div(
                  h.h2.children(`#${issue.id} ${issue.title}`),
                  h.p.children(issue.body),
                  h.div(
                    h.input.attr("data-testid", "title-input").value(model.title)
                      .on("input", ({ value }) => IssuesMessage.UpdatedTitle({ title: value })),
                    h.button.attr("data-testid", "rename").on("click", IssuesMessage.ClickedRename())
                      .children("rename")
                  )
                )
            }),
            h.div(
              h.button.attr("data-testid", "assign")
                .on("click", IssuesMessage.ClickedAssign({ id: selected, origin: "detail" }))
                .children(`assign to ${model.user}`),
              h.button.attr("data-testid", "close")
                .on("click", IssuesMessage.ClickedClose({ id: selected, origin: "detail" }))
                .children("close"),
              h.button.attr("data-testid", "retry").on("click", IssuesMessage.ClickedRetry()).children("retry")
            ),
            model.assignError !== null && h.p.attr("role", "alert").children(model.assignError),
            model.renameError !== null && h.p.attr("role", "alert").children(model.renameError),
            model.closeError !== null && h.p.attr("role", "alert").children(model.closeError),
            related !== null && h.section.attr("data-testid", "related").children(
              Related.match(related, {
                Idle: () => null,
                Searching: () => h.p.children("finding related help"),
                Failed: ({ reason }) => h.p.attr("role", "alert").children(`related help failed: ${reason}`),
                Found: ({ hits }) =>
                  hits.length === 0
                    ? h.p.children("no related help")
                    : h.ul.children(hits.slice(0, 3).map((hit) =>
                      h.li.key(String(hit.id)).children(
                        h.button.attr("data-testid", "related-hit")
                          .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
                          .children(hit.name)
                      )
                    ))
              })
            ),
            h.section.attr("data-testid", "comments").children(
              model.commentStatus === "loading" && h.p.children("loading comments"),
              model.commentStatus === "failed" && h.p.attr("role", "alert").children(
                `comments error: ${model.commentsLoadError}`
              ),
              h.ul.children(model.comments.map((row) =>
                h.li.key(`c${row.localId}`).attr("data-testid", "comment").children(
                  `${row.author}: ${row.text}${row.sending ? " (sending…)" : ""}`
                )
              ))
            ),
            h.div(
              h.input.attr("data-testid", "comment-input").value(model.commentDraft)
                .on("input", ({ value }) => IssuesMessage.UpdatedCommentDraft({ text: value })),
              h.button.attr("data-testid", "post").on("click", IssuesMessage.ClickedPost()).children("post"),
              model.postError !== null && h.p.attr("role", "alert").children(model.postError)
            ),
            h.section.attr("data-testid", "labels").children(
              model.labelStatus === "loading" && h.p.children("loading labels"),
              model.labelStatus === "failed" && h.p.attr("role", "alert").children(
                `labels error: ${model.labelLoadError}`
              ),
              h.ul.children(model.labels.map((label, index) =>
                h.li.key(label).children(
                  h.span.attr("data-testid", "label").children(label),
                  h.button.attr("data-testid", "remove-label")
                    .on("click", IssuesMessage.ClickedRemoveLabel({ label, index }))
                    .children(`remove ${label}`)
                )
              ))
            ),
            h.div(
              h.input.attr("data-testid", "label-input").value(model.labelDraft)
                .on("input", ({ value }) => IssuesMessage.UpdatedLabelDraft({ label: value })),
              h.button.attr("data-testid", "add-label").on("click", IssuesMessage.ClickedAddLabel())
                .children("add label"),
              model.labelError !== null && h.p.attr("role", "alert").children(model.labelError)
            )
          )
      )
    )
  }
})

/** The Commands the issues page issues: the App provides them. */
export const issuesCommands = Layer.mergeAll(
  FetchIssues.layer,
  FetchIssue.layer,
  FetchRelated.layer,
  AssignIssue.layer,
  RenameIssue.layer,
  CloseIssue.layer,
  FetchComments.layer,
  PostComment.layer,
  FetchLabels.layer,
  AddLabel.layer,
  RemoveLabel.layer
)
