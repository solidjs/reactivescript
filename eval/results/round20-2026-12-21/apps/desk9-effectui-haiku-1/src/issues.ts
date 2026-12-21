import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  addComment,
  addLabel,
  assign,
  closeIssue,
  fetchComments,
  fetchIssue,
  fetchIssues,
  fetchLabels,
  removeLabel,
  renameIssue,
  search
} from "./api.js"
import { attempt } from "./backend.ts"

const Filter = Schema.Literals(["open", "closed"])
const Status = Schema.Literals(["loading", "ready", "failed"])
const Source = Schema.Literals(["detail", "row"])
const Row = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
const Detail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
const Comment = Schema.Struct({ author: Schema.String, text: Schema.String, sendId: Schema.NullOr(Schema.Number) })
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
type Row = typeof Row.Type

const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededLoadIssues: { filter: Filter, rows: Schema.Array(Row) },
  FailedLoadIssues: { filter: Filter, reason: Schema.String },
  ClickedRow: { id: Schema.Number },
  ClickedRetryIssue: {},
  SucceededFetchIssue: { id: Schema.Number, issue: Schema.NullOr(Detail) },
  FailedFetchIssue: { id: Schema.Number, reason: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  AcceptedAssign: { id: Schema.Number },
  DeclinedAssign: { id: Schema.Number, previous: Schema.NullOr(Schema.String), from: Source, reason: Schema.String },
  UpdatedTitle: { title: Schema.String },
  ClickedRename: {},
  AcceptedRename: { id: Schema.Number },
  DeclinedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  AcceptedClose: { id: Schema.Number },
  DeclinedClose: { id: Schema.Number, row: Schema.NullOr(Row), index: Schema.Number, from: Source, reason: Schema.String },
  SucceededFetchComments: { id: Schema.Number, comments: Schema.Array(Schema.Struct({ author: Schema.String, text: Schema.String })) },
  FailedFetchComments: { id: Schema.Number, reason: Schema.String },
  UpdatedComment: { text: Schema.String },
  ClickedPost: {},
  AcceptedPost: { id: Schema.Number, sendId: Schema.Number },
  DeclinedPost: { id: Schema.Number, sendId: Schema.Number, reason: Schema.String },
  SucceededFetchLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabel: { label: Schema.String },
  ClickedAddLabel: {},
  AcceptedLabel: { id: Schema.Number },
  DeclinedAddLabel: { id: Schema.Number, label: Schema.String, reason: Schema.String },
  ClickedRemoveLabel: { label: Schema.String, index: Schema.Number },
  DeclinedRemoveLabel: { id: Schema.Number, label: Schema.String, index: Schema.Number, reason: Schema.String },
  SucceededSearchRelated: { forId: Schema.Number, q: Schema.String, hits: Schema.Array(Hit) },
  FailedSearchRelated: { forId: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number }
})

/** Events to the parent: the open count, and a request to open the help page. */
export const IssuesEvents = UiSchema.TaggedEnum({
  ChangedOpenCount: { count: Schema.Number },
  OpenedHelp: { query: Schema.String, id: Schema.Number }
})

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  listStatus: Status,
  listError: Schema.NullOr(Schema.String),
  rows: Schema.Array(Row),
  rowError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  detailStatus: Schema.Literals(["loading", "ready", "notFound", "failed"]),
  detailError: Schema.NullOr(Schema.String),
  issue: Schema.NullOr(Detail),
  assignError: Schema.NullOr(Schema.String),
  titleDraft: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  commentDraft: Schema.String,
  comments: Schema.Array(Comment),
  commentsStatus: Status,
  commentsError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  nextSendId: Schema.Number,
  labelDraft: Schema.String,
  labels: Schema.Array(Schema.String),
  labelsStatus: Status,
  labelsError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String),
  relatedStatus: Schema.Literals(["idle", "loading", "ready", "failed"]),
  relatedHits: Schema.Array(Hit),
  relatedError: Schema.NullOr(Schema.String)
})

// Each backend call is a Command. `mode: "switch"` keeps only the latest run
// of a fetch, so an answer for an earlier filter or issue never lands.
class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { filter: Filter },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ filter }) =>
    attempt(() => fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (rows) => IssuesMessage.SucceededLoadIssues({ filter, rows }),
      onFailure: (reason) => IssuesMessage.FailedLoadIssues({ filter, reason })
    }))
  )
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => IssuesMessage.SucceededFetchIssue({ id, issue }),
      onFailure: (reason) => IssuesMessage.FailedFetchIssue({ id, reason })
    }))
  )
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { id: Schema.Number, user: Schema.String, previous: Schema.NullOr(Schema.String), from: Source },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, user, previous, from }) =>
    attempt(() => assign(id, user)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedAssign({ id }),
      onFailure: (reason) => IssuesMessage.DeclinedAssign({ id, previous, from, reason })
    }))
  )
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, title, previous }) =>
    attempt(() => renameIssue(id, title)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedRename({ id }),
      onFailure: (reason) => IssuesMessage.DeclinedRename({ id, previous, reason })
    }))
  )
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { id: Schema.Number, row: Schema.NullOr(Row), index: Schema.Number, from: Source },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, row, index, from }) =>
    attempt(() => closeIssue(id)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedClose({ id }),
      onFailure: (reason) => IssuesMessage.DeclinedClose({ id, row, index, from, reason })
    }))
  )
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => IssuesMessage.SucceededFetchComments({ id, comments }),
      onFailure: (reason) => IssuesMessage.FailedFetchComments({ id, reason })
    }))
  )
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String, sendId: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, author, text, sendId }) =>
    attempt(() => addComment(id, author, text)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedPost({ id, sendId }),
      onFailure: (reason) => IssuesMessage.DeclinedPost({ id, sendId, reason })
    }))
  )
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id }) =>
    attempt(() => fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededFetchLabels({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedFetchLabels({ id, reason })
    }))
  )
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, label }) =>
    attempt(() => addLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedLabel({ id }),
      onFailure: (reason) => IssuesMessage.DeclinedAddLabel({ id, label, reason })
    }))
  )
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { id: Schema.Number, label: Schema.String, index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, label, index }) =>
    attempt(() => removeLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.AcceptedLabel({ id }),
      onFailure: (reason) => IssuesMessage.DeclinedRemoveLabel({ id, label, index, reason })
    }))
  )
}

class SearchRelated extends Command.Service<SearchRelated>()("issues/SearchRelated", {
  args: { q: Schema.String, forId: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ q, forId }) =>
    attempt(() => search(q)).pipe(Effect.match({
      onSuccess: (hits) => IssuesMessage.SucceededSearchRelated({ forId, q, hits }),
      onFailure: (reason) => IssuesMessage.FailedSearchRelated({ forId, reason })
    }))
  )
}

const setRowAssignee = (rows: ReadonlyArray<Row>, id: number, assignee: string | null) =>
  rows.map((r) => (r.id === id ? { ...r, assignee } : r))
const setRowTitle = (rows: ReadonlyArray<Row>, id: number, title: string) =>
  rows.map((r) => (r.id === id ? { ...r, title } : r))
const insertAt = <A,>(xs: ReadonlyArray<A>, i: number, x: A): Array<A> => [...xs.slice(0, i), x, ...xs.slice(i)]
const countOf = (rows: ReadonlyArray<Row>) => IssuesEvents.ChangedOpenCount({ count: rows.length })
const isValidTitle = (s: string) => s.trim() !== ""

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
}).make({
  init: ($) => $.set({
    user: "guest",
    filter: "open",
    listStatus: "loading",
    listError: null,
    rows: [],
    rowError: null,
    selected: null,
    detailStatus: "loading",
    detailError: null,
    issue: null,
    assignError: null,
    titleDraft: "",
    renameError: null,
    closeError: null,
    commentDraft: "",
    comments: [],
    commentsStatus: "loading",
    commentsError: null,
    postError: null,
    nextSendId: 0,
    labelDraft: "",
    labels: [],
    labelsStatus: "loading",
    labelsError: null,
    labelError: null,
    relatedStatus: "idle",
    relatedHits: [],
    relatedError: null
  }).run(FetchIssues.make({ filter: "open" })),
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),

    ClickedFilter: ($, { filter }) =>
      $.model.filter === filter
        ? $.model
        : $.evolve({ filter, listStatus: "loading", listError: null, rows: [] })
          .run(FetchIssues.make({ filter })),

    SucceededLoadIssues: ($, { filter, rows }) => {
      if (filter !== $.model.filter) return $.model
      const next = $.evolve({ rows, listStatus: "ready", listError: null })
      return filter === "open" ? next.emit(countOf(rows)) : next
    },

    FailedLoadIssues: ($, { filter, reason }) =>
      filter !== $.model.filter
        ? $.model
        : $.evolve({ listStatus: "failed", listError: `list error: ${reason}`, rows: [] }),

    ClickedRow: ($, { id }) =>
      $.evolve({
        selected: id,
        detailStatus: "loading",
        detailError: null,
        issue: null,
        assignError: null,
        titleDraft: "",
        renameError: null,
        closeError: null,
        commentDraft: "",
        comments: [],
        commentsStatus: "loading",
        commentsError: null,
        postError: null,
        labelDraft: "",
        labels: [],
        labelsStatus: "loading",
        labelsError: null,
        labelError: null,
        relatedStatus: "idle",
        relatedHits: [],
        relatedError: null
      }).run(FetchIssue.make({ id }), FetchComments.make({ id }), FetchLabels.make({ id })),

    ClickedRetryIssue: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ detailStatus: "loading", detailError: null, issue: null })
        .run(FetchIssue.make({ id }))
    },

    SucceededFetchIssue: ($, { id, issue }) => {
      if ($.model.selected !== id) return $.model
      if (issue === null) {
        return $.evolve({ detailStatus: "notFound", detailError: `detail error: issue #${id} not found`, issue: null })
      }
      return $.evolve({ detailStatus: "ready", detailError: null, issue, relatedStatus: "loading", relatedHits: [], relatedError: null })
        .run(SearchRelated.make({ q: issue.title, forId: id }))
    },

    FailedFetchIssue: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ detailStatus: "failed", detailError: `detail error: ${reason}`, issue: null }),

    ClickedAssign: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const user = $.model.user
      const previous = $.model.rows.find((r) => r.id === id)?.assignee ?? null
      return $.evolve({ assignError: null, rows: setRowAssignee($.model.rows, id, user) })
        .run(AssignIssue.make({ id, user, previous, from: "detail" }))
    },

    ClickedRowAssign: ($, { id }) => {
      const user = $.model.user
      const previous = $.model.rows.find((r) => r.id === id)?.assignee ?? null
      return $.evolve({ rowError: null, rows: setRowAssignee($.model.rows, id, user) })
        .run(AssignIssue.make({ id, user, previous, from: "row" }))
    },

    AcceptedAssign: ($) => $.model,

    DeclinedAssign: ($, { id, previous, from, reason }) => {
      const rows = setRowAssignee($.model.rows, id, previous)
      if (from === "row") return $.evolve({ rows, rowError: `row error: ${reason}` })
      if ($.model.selected !== id) return $.evolve({ rows })
      return $.evolve({ rows, assignError: `assign error: ${reason}` })
    },

    UpdatedTitle: ($, { title }) => $.evolve({ titleDraft: title }),

    ClickedRename: ($) => {
      const id = $.model.selected
      const title = $.model.titleDraft.trim()
      if (id === null || !isValidTitle(title)) return $.model
      const issue = $.model.issue
      const previous = issue !== null && issue.id === id
        ? issue.title
        : ($.model.rows.find((r) => r.id === id)?.title ?? "")
      return $.evolve({
        renameError: null,
        rows: setRowTitle($.model.rows, id, title),
        issue: issue !== null && issue.id === id ? { ...issue, title } : issue
      }).run(RenameIssue.make({ id, title, previous }))
    },

    AcceptedRename: ($) => $.model,

    DeclinedRename: ($, { id, previous, reason }) => {
      const issue = $.model.issue
      const rows = setRowTitle($.model.rows, id, previous)
      const restoredIssue = issue !== null && issue.id === id ? { ...issue, title: previous } : issue
      if ($.model.selected !== id) return $.evolve({ rows, issue: restoredIssue })
      return $.evolve({ rows, issue: restoredIssue, renameError: `rename error: ${reason}` })
    },

    ClickedClose: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const index = $.model.rows.findIndex((r) => r.id === id)
      const row = index >= 0 ? $.model.rows[index] ?? null : null
      const rows = index >= 0 ? $.model.rows.filter((r) => r.id !== id) : $.model.rows
      const step = $.evolve({ closeError: null, rows })
        .run(CloseIssue.make({ id, row, index, from: "detail" }))
      return index >= 0 && $.model.filter === "open" && $.model.listStatus === "ready"
        ? step.emit(countOf(rows))
        : step
    },

    ClickedRowClose: ($, { id }) => {
      const index = $.model.rows.findIndex((r) => r.id === id)
      const row = index >= 0 ? $.model.rows[index] ?? null : null
      const rows = index >= 0 ? $.model.rows.filter((r) => r.id !== id) : $.model.rows
      const step = $.evolve({ rowError: null, rows })
        .run(CloseIssue.make({ id, row, index, from: "row" }))
      return index >= 0 && $.model.filter === "open" && $.model.listStatus === "ready"
        ? step.emit(countOf(rows))
        : step
    },

    AcceptedClose: ($) => $.model,

    DeclinedClose: ($, { id, row, index, from, reason }) => {
      const canRestore = row !== null
        && $.model.filter === "open"
        && $.model.listStatus === "ready"
        && !$.model.rows.some((r) => r.id === id)
      const rows = canRestore && row !== null ? insertAt($.model.rows, index, row) : $.model.rows
      const step = from === "row"
        ? $.evolve({ rows, rowError: `row error: ${reason}` })
        : $.model.selected === id
          ? $.evolve({ rows, closeError: `close error: ${reason}` })
          : $.evolve({ rows })
      return canRestore ? step.emit(countOf(rows)) : step
    },

    SucceededFetchComments: ($, { id, comments }) => {
      if ($.model.selected !== id) return $.model
      const pending = $.model.comments.filter((c) => c.sendId !== null)
      return $.evolve({
        commentsStatus: "ready",
        commentsError: null,
        comments: [...comments.map((c) => ({ author: c.author, text: c.text, sendId: null })), ...pending]
      })
    },

    FailedFetchComments: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ commentsStatus: "failed", commentsError: `comments error: ${reason}` }),

    UpdatedComment: ($, { text }) => $.evolve({ commentDraft: text }),

    ClickedPost: ($) => {
      const id = $.model.selected
      const text = $.model.commentDraft.trim()
      if (id === null || !isValidTitle(text)) return $.model
      const sendId = $.model.nextSendId
      const author = $.model.user
      return $.evolve({
        postError: null,
        commentDraft: "",
        nextSendId: sendId + 1,
        comments: [...$.model.comments, { author, text, sendId }]
      }).run(PostComment.make({ id, author, text, sendId }))
    },

    AcceptedPost: ($, { sendId }) =>
      $.evolve({ comments: $.model.comments.map((c) => (c.sendId === sendId ? { ...c, sendId: null } : c)) }),

    DeclinedPost: ($, { id, sendId, reason }) => {
      const comments = $.model.comments.filter((c) => c.sendId !== sendId)
      if ($.model.selected !== id) return $.evolve({ comments })
      return $.evolve({ comments, postError: `post error: ${reason}` })
    },

    SucceededFetchLabels: ($, { id, labels }) =>
      $.model.selected !== id
        ? $.model
        // Labels added while the list was loading are still in flight: keep them.
        : $.evolve({
          labelsStatus: "ready",
          labelsError: null,
          labels: [...labels, ...$.model.labels.filter((l) => !labels.includes(l))]
        }),

    FailedFetchLabels: ($, { id, reason }) =>
      $.model.selected !== id
        ? $.model
        : $.evolve({ labelsStatus: "failed", labelsError: `labels error: ${reason}` }),

    UpdatedLabel: ($, { label }) => $.evolve({ labelDraft: label }),

    ClickedAddLabel: ($) => {
      const id = $.model.selected
      const label = $.model.labelDraft.trim()
      if (id === null || !isValidTitle(label) || $.model.labels.includes(label)) return $.model
      return $.evolve({ labelError: null, labelDraft: "", labels: [...$.model.labels, label] })
        .run(AddLabel.make({ id, label }))
    },

    AcceptedLabel: ($) => $.model,

    DeclinedAddLabel: ($, { id, label, reason }) => {
      const i = $.model.labels.lastIndexOf(label)
      const labels = i >= 0 ? $.model.labels.filter((_, j) => j !== i) : $.model.labels
      if ($.model.selected !== id) return $.evolve({ labels })
      return $.evolve({ labels, labelError: `label error: ${reason}` })
    },

    ClickedRemoveLabel: ($, { label, index }) => {
      const id = $.model.selected
      if (id === null) return $.model
      return $.evolve({ labelError: null, labels: $.model.labels.filter((_, j) => j !== index) })
        .run(RemoveLabel.make({ id, label, index }))
    },

    DeclinedRemoveLabel: ($, { id, label, index, reason }) => {
      const labels = $.model.labels.includes(label) ? $.model.labels : insertAt($.model.labels, index, label)
      if ($.model.selected !== id) return $.evolve({ labels })
      return $.evolve({ labels, labelError: `label error: ${reason}` })
    },

    SucceededSearchRelated: ($, { forId, hits }) => {
      if ($.model.selected !== forId) return $.model
      return $.evolve({ relatedStatus: "ready", relatedHits: hits, relatedError: null })
    },

    FailedSearchRelated: ($, { forId, reason }) => {
      if ($.model.selected !== forId) return $.model
      return $.evolve({ relatedStatus: "failed", relatedHits: [], relatedError: `related help failed: ${reason}` })
    },

    ClickedRelatedHit: ($, { id }) => {
      const issue = $.model.issue
      if (issue === null) return $.model
      return $.emit(IssuesEvents.OpenedHelp({ query: issue.title, id }))
    }
  },
  view: (h, model) => {
    const selected = model.selected
    const listLine = model.listStatus === "loading"
      ? `loading ${model.filter} issues`
      : model.listStatus === "failed" ? model.listError : null

    const rowViews = model.listStatus === "ready"
      ? model.rows.map((row) =>
        h.li.key(`${row.id}`).children(
          h.button.attr("data-testid", "issue")
            .on("click", IssuesMessage.ClickedRow({ id: row.id }))
            .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
          h.button.attr("data-testid", "row-assign")
            .on("click", IssuesMessage.ClickedRowAssign({ id: row.id }))
            .children(`assign to ${model.user}`),
          model.filter === "open" && h.button.attr("data-testid", "row-close")
            .on("click", IssuesMessage.ClickedRowClose({ id: row.id }))
            .children("close")
        )
      )
      : []

    const detail = selected === null
      ? "select an issue"
      : null

    const relatedView = model.relatedStatus === "loading"
      ? h.p.children("finding related help")
      : model.relatedStatus === "failed"
        ? h.p.children(model.relatedError)
        : model.relatedStatus === "ready"
          ? (model.relatedHits.length === 0
            ? h.p.children("no related help")
            : h.div.children(
              model.relatedHits.slice(0, 3).map((hit) =>
                h.button.attr("data-testid", "related-hit")
                  .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
                  .children(hit.name)
              )
            ))
          : null

    const commentsView = model.commentsStatus === "loading"
      ? h.p.children("loading comments")
      : model.commentsStatus === "failed"
        ? h.p.children(model.commentsError)
        : null

    const labelsView = model.labelsStatus === "loading"
      ? h.p.children("loading labels")
      : model.labelsStatus === "failed"
        ? h.p.children(model.labelsError)
        : null

    return h.div.children(
      h.label.children(
        "Current user",
        h.input.attr("data-testid", "user")
          .value(model.user)
          .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
      ),
      h.div.children(
        h.button.attr("data-testid", "filter-open")
          .attr("aria-pressed", model.filter === "open" ? "true" : "false")
          .on("click", IssuesMessage.ClickedFilter({ filter: "open" }))
          .children("Open"),
        h.button.attr("data-testid", "filter-closed")
          .attr("aria-pressed", model.filter === "closed" ? "true" : "false")
          .on("click", IssuesMessage.ClickedFilter({ filter: "closed" }))
          .children("Closed")
      ),
      h.div.attr("data-testid", "list").children(
        listLine !== null && h.p.children(listLine),
        h.ul.children(rowViews)
      ),
      model.rowError !== null && h.p.attr("data-testid", "row-error").children(model.rowError),
      h.section.attr("data-testid", "detail").children(
        detail !== null && h.p.children(detail),
        selected !== null && model.detailStatus === "loading" && h.p.children(`loading #${selected}`),
        (model.detailStatus === "notFound" || model.detailStatus === "failed") && h.p.children(model.detailError),
        model.issue !== null && h.h2.children(`#${model.issue.id} ${model.issue.title}`),
        model.issue !== null && h.p.children(model.issue.body),
        selected !== null && h.button.attr("data-testid", "retry")
          .on("click", IssuesMessage.ClickedRetryIssue())
          .children("retry"),
        selected !== null && h.button.attr("data-testid", "assign")
          .on("click", IssuesMessage.ClickedAssign())
          .children(`assign to ${model.user}`),
        model.assignError !== null && h.p.children(model.assignError),
        selected !== null && h.input.attr("data-testid", "title-input")
          .value(model.titleDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedTitle({ title: value })),
        selected !== null && h.button.attr("data-testid", "rename")
          .on("click", IssuesMessage.ClickedRename())
          .children("rename"),
        model.renameError !== null && h.p.children(model.renameError),
        selected !== null && h.button.attr("data-testid", "close")
          .on("click", IssuesMessage.ClickedClose())
          .children("close"),
        model.closeError !== null && h.p.children(model.closeError),
        selected !== null && model.detailStatus === "ready" && h.section.attr("data-testid", "related").children(
          relatedView
        ),
        selected !== null && h.section.attr("data-testid", "comments").children(
          commentsView,
          h.ul.children(model.comments.map((c, i) =>
            h.li.key(`${i}:${c.sendId ?? "loaded"}`).attr("data-testid", "comment")
              .children(`${c.author}: ${c.text}${c.sendId !== null ? " (sending…)" : ""}`)
          ))
        ),
        selected !== null && h.input.attr("data-testid", "comment-input")
          .value(model.commentDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedComment({ text: value })),
        selected !== null && h.button.attr("data-testid", "post")
          .on("click", IssuesMessage.ClickedPost())
          .children("post"),
        model.postError !== null && h.p.children(model.postError),
        selected !== null && h.section.attr("data-testid", "labels").children(
          labelsView,
          h.ul.children(model.labels.map((label, i) =>
            h.li.key(label).children(
              h.span.attr("data-testid", "label").children(label),
              h.button.attr("data-testid", "remove-label")
                .on("click", IssuesMessage.ClickedRemoveLabel({ label, index: i }))
                .children(`remove ${label}`)
            )
          ))
        ),
        selected !== null && h.input.attr("data-testid", "label-input")
          .value(model.labelDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedLabel({ label: value })),
        selected !== null && h.button.attr("data-testid", "add-label")
          .on("click", IssuesMessage.ClickedAddLabel())
          .children("add label"),
        model.labelError !== null && h.p.children(model.labelError)
      )
    )
  }
}).pipe(
  Component.provide(Layer.mergeAll(
    FetchIssues.layer,
    FetchIssue.layer,
    AssignIssue.layer,
    RenameIssue.layer,
    CloseIssue.layer,
    FetchComments.layer,
    PostComment.layer,
    FetchLabels.layer,
    AddLabel.layer,
    RemoveLabel.layer,
    SearchRelated.layer
  ))
)
