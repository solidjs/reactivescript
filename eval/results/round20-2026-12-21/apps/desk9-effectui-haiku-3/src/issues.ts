import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt, insertAt } from "./shared.js"

export const IssueFilter = Schema.Literals(["open", "closed"])

const LoadState = Schema.Literals(["loading", "ready", "failed"])

const IssueRow = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
type Row = typeof IssueRow.Type

const IssueDetail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Comment = Schema.Struct({ author: Schema.String, text: Schema.String })
const CommentRow = Schema.Struct({
  key: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  pending: Schema.Boolean
})

// Messages are facts. Each Command's result is one of these, so every
// failure reaches the page with the ids it needs to decide whether it still
// matters.
const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: IssueFilter },
  LoadedIssues: { filter: IssueFilter, rows: Schema.Array(IssueRow) },
  FailedIssues: { filter: IssueFilter, reason: Schema.String },
  ClickedRow: { id: Schema.Number },
  LoadedDetail: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedDetail: { id: Schema.Number, reason: Schema.String },
  ClickedRetry: {},
  LoadedRelated: { id: Schema.Number, hits: Schema.Array(Hit) },
  FailedRelated: { id: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  AcceptedAssign: {},
  FailedAssign: {
    id: Schema.Number,
    previous: Schema.NullOr(Schema.String),
    fromRow: Schema.Boolean,
    reason: Schema.String
  },
  UpdatedTitleDraft: { title: Schema.String },
  ClickedRename: {},
  AcceptedRename: {},
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  AcceptedClose: {},
  FailedClose: {
    id: Schema.Number,
    row: Schema.NullOr(IssueRow),
    index: Schema.Number,
    fromRow: Schema.Boolean,
    reason: Schema.String
  },
  LoadedComments: { id: Schema.Number, comments: Schema.Array(Comment) },
  FailedComments: { id: Schema.Number, reason: Schema.String },
  UpdatedCommentDraft: { text: Schema.String },
  ClickedPost: {},
  SucceededPost: { key: Schema.Number },
  FailedPost: { id: Schema.Number, key: Schema.Number, reason: Schema.String },
  LoadedLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabelDraft: { label: Schema.String },
  ClickedAddLabel: {},
  AcceptedLabel: {},
  FailedAddLabel: { id: Schema.Number, label: Schema.String, reason: Schema.String },
  ClickedRemoveLabel: { label: Schema.String },
  AcceptedRemoveLabel: {},
  FailedRemoveLabel: { id: Schema.Number, label: Schema.String, index: Schema.Number, reason: Schema.String }
})

/** What the issues page tells its parent: the open count and a jump to help. */
export const IssuesEvents = UiSchema.TaggedEnum({
  OpenCountChanged: { count: Schema.Number },
  OpenedRelatedHelp: { query: Schema.String, id: Schema.Number }
})

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: IssueFilter,
  listStatus: LoadState,
  rows: Schema.Array(IssueRow),
  listError: Schema.String,
  rowError: Schema.String,
  selected: Schema.NullOr(Schema.Number),
  detailStatus: Schema.Literals(["loading", "ready", "missing", "failed"]),
  detail: Schema.NullOr(IssueDetail),
  detailError: Schema.String,
  titleDraft: Schema.String,
  assignError: Schema.String,
  renameError: Schema.String,
  closeError: Schema.String,
  relatedStatus: Schema.Literals(["idle", "loading", "ready", "failed"]),
  related: Schema.Array(Hit),
  relatedError: Schema.String,
  commentsStatus: LoadState,
  comments: Schema.Array(CommentRow),
  commentsError: Schema.String,
  commentDraft: Schema.String,
  postError: Schema.String,
  nextKey: Schema.Number,
  labelsStatus: LoadState,
  labels: Schema.Array(Schema.String),
  labelsError: Schema.String,
  labelDraft: Schema.String,
  labelError: Schema.String
})
type IssuesModelT = typeof IssuesModel.Type

const initialIssues: IssuesModelT = {
  user: "guest",
  filter: "open",
  listStatus: "loading",
  rows: [],
  listError: "",
  rowError: "",
  selected: null,
  detailStatus: "loading",
  detail: null,
  detailError: "",
  titleDraft: "",
  assignError: "",
  renameError: "",
  closeError: "",
  relatedStatus: "idle",
  related: [],
  relatedError: "",
  commentsStatus: "loading",
  comments: [],
  commentsError: "",
  commentDraft: "",
  postError: "",
  nextKey: 1,
  labelsStatus: "loading",
  labels: [],
  labelsError: "",
  labelDraft: "",
  labelError: ""
}

const setRow = (rows: ReadonlyArray<Row>, id: number, change: (row: Row) => Row): Array<Row> =>
  rows.map((row) => (row.id === id ? change(row) : row))

// Every call to the API is a Command. The `switch` ones are reads of what is
// on screen, so a newer request replaces an older one still in the air.
class LoadIssues extends Command.Service<LoadIssues>()("issues/LoadIssues", {
  args: { filter: IssueFilter },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ filter }) =>
    attempt(() => Api.fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (rows) => IssuesMessage.LoadedIssues({ filter, rows }),
      onFailure: (reason) => IssuesMessage.FailedIssues({ filter, reason })
    }))
  ))
}

class LoadDetail extends Command.Service<LoadDetail>()("issues/LoadDetail", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    attempt(() => Api.fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => IssuesMessage.LoadedDetail({ id, issue }),
      onFailure: (reason) => IssuesMessage.FailedDetail({ id, reason })
    }))
  ))
}

class SearchRelated extends Command.Service<SearchRelated>()("issues/SearchRelated", {
  args: { id: Schema.Number, query: Schema.String },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, query }) =>
    attempt(() => Api.search(query)).pipe(Effect.match({
      onSuccess: (hits) => IssuesMessage.LoadedRelated({ id, hits }),
      onFailure: (reason) => IssuesMessage.FailedRelated({ id, reason })
    }))
  ))
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: {
    id: Schema.Number,
    user: Schema.String,
    previous: Schema.NullOr(Schema.String),
    fromRow: Schema.Boolean
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, user, previous, fromRow }) =>
    attempt(() => Api.assign(id, user)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedAssign(),
      onFailure: (reason) => IssuesMessage.FailedAssign({ id, previous, fromRow, reason })
    }))
  ))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, title, previous }) =>
    attempt(() => Api.renameIssue(id, title)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedRename(),
      onFailure: (reason) => IssuesMessage.FailedRename({ id, previous, reason })
    }))
  ))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: {
    id: Schema.Number,
    row: Schema.NullOr(IssueRow),
    index: Schema.Number,
    fromRow: Schema.Boolean
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, row, index, fromRow }) =>
    attempt(() => Api.closeIssue(id)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedClose(),
      onFailure: (reason) => IssuesMessage.FailedClose({ id, row, index, fromRow, reason })
    }))
  ))
}

class LoadComments extends Command.Service<LoadComments>()("issues/LoadComments", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    attempt(() => Api.fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => IssuesMessage.LoadedComments({ id, comments }),
      onFailure: (reason) => IssuesMessage.FailedComments({ id, reason })
    }))
  ))
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String, key: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, author, text, key }) =>
    attempt(() => Api.addComment(id, author, text)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededPost({ key }),
      onFailure: (reason) => IssuesMessage.FailedPost({ id, key, reason })
    }))
  ))
}

class LoadLabels extends Command.Service<LoadLabels>()("issues/LoadLabels", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id }) =>
    attempt(() => Api.fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.LoadedLabels({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedLabels({ id, reason })
    }))
  ))
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, label }) =>
    attempt(() => Api.addLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedLabel(),
      onFailure: (reason) => IssuesMessage.FailedAddLabel({ id, label, reason })
    }))
  ))
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { id: Schema.Number, label: Schema.String, index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ id, label, index }) =>
    attempt(() => Api.removeLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedRemoveLabel(),
      onFailure: (reason) => IssuesMessage.FailedRemoveLabel({ id, label, index, reason })
    }))
  ))
}

/** The Layers the issues page needs; the root provides them. */
export const IssuesLayers = Layer.mergeAll(
  LoadIssues.layer,
  LoadDetail.layer,
  SearchRelated.layer,
  AssignIssue.layer,
  RenameIssue.layer,
  CloseIssue.layer,
  LoadComments.layer,
  PostComment.layer,
  LoadLabels.layer,
  AddLabel.layer,
  RemoveLabel.layer
)

export const IssuesPage = Html.component({
  name: "IssuesPage",
  events: IssuesEvents,
  model: IssuesModel,
  message: IssuesMessage
}).make({
  init: ($) => $.set(initialIssues).run(LoadIssues.make({ filter: "open" })),
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),

    ClickedFilter: ($, { filter }) =>
      filter === $.model.filter
        ? $.model
        : $.evolve({ filter, listStatus: "loading", rows: [], listError: "" })
          .run(LoadIssues.make({ filter })),

    LoadedIssues: ($, { filter, rows }) => {
      if (filter !== $.model.filter) return $.model
      const next = $.evolve({ listStatus: "ready", rows: [...rows], listError: "" })
      return filter === "open" ? next.emit(IssuesEvents.OpenCountChanged({ count: rows.length })) : next
    },

    FailedIssues: ($, { filter, reason }) =>
      filter !== $.model.filter
        ? $.model
        : $.evolve({ listStatus: "failed", rows: [], listError: reason }),

    ClickedRow: ($, { id }) =>
      $.evolve({
        selected: id,
        detailStatus: "loading",
        detail: null,
        detailError: "",
        titleDraft: "",
        assignError: "",
        renameError: "",
        closeError: "",
        relatedStatus: "idle",
        related: [],
        relatedError: "",
        commentsStatus: "loading",
        comments: [],
        commentsError: "",
        commentDraft: "",
        postError: "",
        labelsStatus: "loading",
        labels: [],
        labelsError: "",
        labelDraft: "",
        labelError: ""
      }).run(LoadDetail.make({ id }), LoadComments.make({ id }), LoadLabels.make({ id })),

    LoadedDetail: ($, { id, issue }) => {
      if ($.model.selected !== id) return $.model
      if (issue === null) return $.evolve({ detailStatus: "missing", detail: null })
      return $.evolve({
        detailStatus: "ready",
        detail: issue,
        relatedStatus: "loading",
        related: [],
        relatedError: ""
      }).run(SearchRelated.make({ id, query: issue.title }))
    },

    FailedDetail: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ detailStatus: "failed", detail: null, detailError: reason }),

    ClickedRetry: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ detailStatus: "loading", detailError: "" }).run(LoadDetail.make({ id }))
    },

    LoadedRelated: ($, { id, hits }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ relatedStatus: "ready", related: hits.slice(0, 3), relatedError: "" }),

    FailedRelated: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ relatedStatus: "failed", related: [], relatedError: reason }),

    ClickedRelatedHit: ($, { id }) =>
      $.model.detail === null
        ? $.model
        : $.emit(IssuesEvents.OpenedRelatedHelp({ query: $.model.detail.title, id })),

    ClickedAssign: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const user = $.model.user
      const row = $.model.rows.find((r) => r.id === id)
      return $.evolve({
        assignError: "",
        rows: (rows) => setRow(rows, id, (r) => ({ ...r, assignee: user }))
      }).run(AssignIssue.make({ id, user, previous: row === undefined ? null : row.assignee, fromRow: false }))
    },

    ClickedRowAssign: ($, { id }) => {
      const user = $.model.user
      const row = $.model.rows.find((r) => r.id === id)
      if (row === undefined) return $.model
      return $.evolve({
        rowError: "",
        rows: (rows) => setRow(rows, id, (r) => ({ ...r, assignee: user }))
      }).run(AssignIssue.make({ id, user, previous: row.assignee, fromRow: true }))
    },

    AcceptedAssign: ($) => $.model,

    FailedAssign: ($, { id, previous, fromRow, reason }) => {
      const reverted = (rows: ReadonlyArray<Row>) => setRow(rows, id, (r) => ({ ...r, assignee: previous }))
      return fromRow
        ? $.evolve({ rows: reverted, rowError: reason })
        : $.evolve({
          rows: reverted,
          assignError: $.model.selected === id ? reason : $.model.assignError
        })
    },

    UpdatedTitleDraft: ($, { title }) => $.evolve({ titleDraft: title }),

    ClickedRename: ($) => {
      const { selected, detail, titleDraft } = $.model
      const title = titleDraft.trim()
      if (selected === null || detail === null || title === "") return $.model
      return $.evolve({
        renameError: "",
        detail: { ...detail, title },
        rows: (rows) => setRow(rows, selected, (r) => ({ ...r, title }))
      }).run(RenameIssue.make({ id: selected, title, previous: detail.title }))
    },

    AcceptedRename: ($) => $.model,

    FailedRename: ($, { id, previous, reason }) => {
      const selectedNow = $.model.selected === id
      return $.evolve({
        rows: (rows) => setRow(rows, id, (r) => ({ ...r, title: previous })),
        detail: (detail) => (selectedNow && detail !== null ? { ...detail, title: previous } : detail),
        renameError: selectedNow ? reason : $.model.renameError
      })
    },

    ClickedClose: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const index = $.model.rows.findIndex((r) => r.id === id)
      const row = index === -1 ? null : $.model.rows[index]
      const removes = $.model.filter === "open" && index !== -1
      const rows = removes ? $.model.rows.filter((r) => r.id !== id) : $.model.rows
      const step = $.evolve({ closeError: "", rows }).run(
        CloseIssue.make({ id, row, index: Math.max(index, 0), fromRow: false })
      )
      return removes ? step.emit(IssuesEvents.OpenCountChanged({ count: rows.length })) : step
    },

    ClickedRowClose: ($, { id }) => {
      const index = $.model.rows.findIndex((r) => r.id === id)
      if (index === -1) return $.model
      const row = $.model.rows[index]
      const rows = $.model.rows.filter((r) => r.id !== id)
      return $.evolve({ rowError: "", rows })
        .run(CloseIssue.make({ id, row, index, fromRow: true }))
        .emit(IssuesEvents.OpenCountChanged({ count: rows.length }))
    },

    AcceptedClose: ($) => $.model,

    FailedClose: ($, { id, row, index, fromRow, reason }) => {
      const back = $.model.filter === "open" && row !== null && $.model.rows.every((r) => r.id !== row.id)
        ? row
        : null
      const rows = back === null ? $.model.rows : insertAt($.model.rows, index, back)
      const next = $.evolve({
        rows,
        rowError: fromRow ? reason : $.model.rowError,
        closeError: !fromRow && $.model.selected === id ? reason : $.model.closeError
      })
      return back === null ? next : next.emit(IssuesEvents.OpenCountChanged({ count: rows.length }))
    },

    LoadedComments: ($, { id, comments }) => {
      if ($.model.selected !== id) return $.model
      const loaded = comments.map((c, i) => ({
        key: $.model.nextKey + i,
        author: c.author,
        text: c.text,
        pending: false
      }))
      return $.evolve({
        commentsStatus: "ready",
        commentsError: "",
        comments: [...loaded, ...$.model.comments.filter((c) => c.pending)],
        nextKey: $.model.nextKey + comments.length
      })
    },

    FailedComments: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ commentsStatus: "failed", commentsError: reason }),

    UpdatedCommentDraft: ($, { text }) => $.evolve({ commentDraft: text }),

    ClickedPost: ($) => {
      const { selected, commentDraft, user, nextKey } = $.model
      const text = commentDraft.trim()
      if (selected === null || text === "") return $.model
      return $.evolve({
        commentDraft: "",
        postError: "",
        nextKey: nextKey + 1,
        comments: [...$.model.comments, { key: nextKey, author: user, text, pending: true }]
      }).run(PostComment.make({ id: selected, author: user, text, key: nextKey }))
    },

    SucceededPost: ($, { key }) =>
      $.evolve({
        comments: (comments) => comments.map((c) => (c.key === key ? { ...c, pending: false } : c))
      }),

    FailedPost: ($, { id, key, reason }) =>
      $.evolve({
        comments: (comments) => comments.filter((c) => c.key !== key),
        postError: $.model.selected === id ? reason : $.model.postError
      }),

    LoadedLabels: ($, { id, labels }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ labelsStatus: "ready", labels: [...labels], labelsError: "" }),

    FailedLabels: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ labelsStatus: "failed", labels: [], labelsError: reason }),

    UpdatedLabelDraft: ($, { label }) => $.evolve({ labelDraft: label }),

    ClickedAddLabel: ($) => {
      const { selected, labelDraft, labels, labelsStatus } = $.model
      const label = labelDraft.trim()
      if (selected === null || label === "" || labelsStatus === "loading" || labels.includes(label)) {
        return $.model
      }
      return $.evolve({ labelDraft: "", labelError: "", labels: [...labels, label] })
        .run(AddLabel.make({ id: selected, label }))
    },

    AcceptedLabel: ($) => $.model,

    FailedAddLabel: ($, { id, label, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({
          labels: (labels) => labels.filter((l) => l !== label),
          labelError: reason
        }),

    ClickedRemoveLabel: ($, { label }) => {
      const { selected, labels } = $.model
      const index = labels.indexOf(label)
      if (selected === null || index === -1) return $.model
      return $.evolve({ labelError: "", labels: labels.filter((l) => l !== label) })
        .run(RemoveLabel.make({ id: selected, label, index }))
    },

    AcceptedRemoveLabel: ($) => $.model,

    FailedRemoveLabel: ($, { id, label, index, reason }) => {
      if ($.model.selected !== id) return $.model
      const labels = $.model.labels.includes(label) ? $.model.labels : insertAt($.model.labels, index, label)
      return $.evolve({ labels: [...labels], labelError: reason })
    }
  },
  view: (h, m) => {
    const selectedDetail = (id: number) =>
      h.div.children(
        m.detailStatus === "loading" && h.p(`loading #${id}`),
        m.detailStatus === "missing" && h.p(`detail error: issue #${id} not found`),
        m.detailStatus === "failed" && h.p(`detail error: ${m.detailError}`),
        m.detailStatus === "ready" && m.detail !== null && h.div.children(
          h.h2(`#${m.detail.id} ${m.detail.title}`),
          h.p(m.detail.body)
        ),
        h.button.attr("data-testid", "retry").on("click", IssuesMessage.ClickedRetry()).children("Retry"),
        h.button.attr("data-testid", "assign").on("click", IssuesMessage.ClickedAssign()).children(`assign to ${m.user}`),
        m.assignError !== "" && h.p.attr("role", "alert").children(`assign error: ${m.assignError}`),
        h.input.attr("data-testid", "title-input").attr("aria-label", "Issue title")
          .value(m.titleDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedTitleDraft({ title: value })),
        h.button.attr("data-testid", "rename").on("click", IssuesMessage.ClickedRename()).children("Rename"),
        m.renameError !== "" && h.p.attr("role", "alert").children(`rename error: ${m.renameError}`),
        h.button.attr("data-testid", "close").on("click", IssuesMessage.ClickedClose()).children("Close"),
        m.closeError !== "" && h.p.attr("role", "alert").children(`close error: ${m.closeError}`),
        h.section.attr("data-testid", "comments").children(
          m.commentsStatus === "loading" && h.p("loading comments"),
          m.commentsStatus === "failed" && h.p(`comments error: ${m.commentsError}`),
          m.commentsStatus === "ready" && h.ul.children(
            m.comments.map((c) =>
              h.li.key(String(c.key)).attr("data-testid", "comment")
                .children(`${c.author}: ${c.text}${c.pending ? " (sending…)" : ""}`)
            )
          )
        ),
        h.input.attr("data-testid", "comment-input").attr("aria-label", "Comment")
          .value(m.commentDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedCommentDraft({ text: value })),
        h.button.attr("data-testid", "post").on("click", IssuesMessage.ClickedPost()).children("Post"),
        m.postError !== "" && h.p.attr("role", "alert").children(`post error: ${m.postError}`),
        h.section.attr("data-testid", "labels").children(
          m.labelsStatus === "loading" && h.p("loading labels"),
          m.labelsStatus === "failed" && h.p(`labels error: ${m.labelsError}`),
          m.labelsStatus !== "loading" && h.ul.children(
            m.labels.map((label) =>
              h.li.key(label).children(
                h.span.attr("data-testid", "label").children(label),
                h.button.attr("data-testid", "remove-label")
                  .on("click", IssuesMessage.ClickedRemoveLabel({ label }))
                  .children(`remove ${label}`)
              )
            )
          )
        ),
        h.input.attr("data-testid", "label-input").attr("aria-label", "Label")
          .value(m.labelDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedLabelDraft({ label: value })),
        h.button.attr("data-testid", "add-label").on("click", IssuesMessage.ClickedAddLabel()).children("Add label"),
        m.labelError !== "" && h.p.attr("role", "alert").children(`label error: ${m.labelError}`),
        m.detailStatus === "ready" && h.section.attr("data-testid", "related").children(
          m.relatedStatus === "failed"
            ? h.p(`related help failed: ${m.relatedError}`)
            : m.relatedStatus === "ready"
            ? (m.related.length === 0
              ? h.p("no related help")
              : h.ul.children(m.related.map((hit) =>
                h.li.key(String(hit.id)).children(
                  h.button.attr("data-testid", "related-hit")
                    .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
                    .children(hit.name)
                )
              )))
            : h.p("finding related help")
        )
      )

    return h.div.children(
      h.label.children(
        "Current user",
        h.input.attr("data-testid", "user").value(m.user)
          .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
      ),
      h.div.children(
        h.button.attr("data-testid", "filter-open").on("click", IssuesMessage.ClickedFilter({ filter: "open" })).children("Open"),
        h.button.attr("data-testid", "filter-closed").on("click", IssuesMessage.ClickedFilter({ filter: "closed" })).children("Closed")
      ),
      h.section.attr("data-testid", "list").children(
        m.listStatus === "loading" && h.p(`loading ${m.filter} issues`),
        m.listStatus === "failed" && h.p(`list error: ${m.listError}`),
        h.ul.children(m.rows.map((row) =>
          h.li.key(String(row.id)).children(
            h.button.attr("data-testid", "issue")
              .on("click", IssuesMessage.ClickedRow({ id: row.id }))
              .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
            h.button.attr("data-testid", "row-assign")
              .on("click", IssuesMessage.ClickedRowAssign({ id: row.id }))
              .children(`assign to ${m.user}`),
            m.filter === "open" && h.button.attr("data-testid", "row-close")
              .on("click", IssuesMessage.ClickedRowClose({ id: row.id }))
              .children("close")
          )
        ))
      ),
      h.p.attr("data-testid", "row-error").children(m.rowError === "" ? "" : `row error: ${m.rowError}`),
      h.section.attr("data-testid", "detail").children(
        m.selected === null ? h.p("select an issue") : selectedDetail(m.selected)
      )
    )
  }
})
