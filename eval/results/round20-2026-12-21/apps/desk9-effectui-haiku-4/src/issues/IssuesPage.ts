import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Backend, call, promised } from "../backend/Backend.ts"

const Filter = Schema.Literals(["open", "closed"])
const Load = Schema.Literals(["idle", "loading", "loaded", "failed"])
const Detail = Schema.Literals(["idle", "loading", "loaded", "notFound", "failed"])
const Origin = Schema.Literals(["detail", "row"])
const Row = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
const Issue = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Comment = Schema.Struct({ token: Schema.Number, author: Schema.String, text: Schema.String })
const Label = Schema.Struct({ token: Schema.Number, label: Schema.String })
type RowT = typeof Row.Type

/**
 * The Model of the issues page. `token` on a comment or label is 0 when the
 * server has it, and a number from `seq` while its change is in flight.
 */
const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: Load,
  listError: Schema.String,
  rows: Schema.Array(Row),
  rowError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  selection: Schema.Number,
  heading: Schema.String,
  body: Schema.String,
  detail: Detail,
  detailError: Schema.String,
  detailAttempt: Schema.Number,
  relatedQuery: Schema.NullOr(Schema.String),
  related: Load,
  relatedHits: Schema.Array(Hit),
  relatedError: Schema.String,
  titleDraft: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  comments: Schema.Array(Comment),
  commentsLoad: Load,
  commentsError: Schema.String,
  commentDraft: Schema.String,
  postError: Schema.NullOr(Schema.String),
  labels: Schema.Array(Label),
  labelsLoad: Load,
  labelsError: Schema.String,
  labelDraft: Schema.String,
  labelError: Schema.NullOr(Schema.String),
  seq: Schema.Number
})
type Model = typeof IssuesModel.Type

const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  LoadedIssues: { filter: Filter, rows: Schema.Array(Row) },
  FailedIssues: { filter: Filter, reason: Schema.String },
  ClickedRow: { id: Schema.Number },
  ClickedRowAssign: { id: Schema.Number },
  ClickedRowClose: { id: Schema.Number },
  UpdatedTitle: { title: Schema.String },
  ClickedRetryDetail: {},
  LoadedDetail: { id: Schema.Number, issue: Schema.NullOr(Issue) },
  FailedDetail: { id: Schema.Number, reason: Schema.String },
  ClickedAssign: {},
  ClickedRename: {},
  ClickedClose: {},
  CompletedWrite: {},
  FailedAssign: { id: Schema.Number, origin: Origin, previous: Schema.NullOr(Schema.String), reason: Schema.String },
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  FailedClose: { id: Schema.Number, origin: Origin, row: Schema.NullOr(Row), index: Schema.Number, reason: Schema.String },
  LoadedComments: { id: Schema.Number, comments: Schema.Array(Schema.Struct({ author: Schema.String, text: Schema.String })) },
  FailedComments: { id: Schema.Number, reason: Schema.String },
  UpdatedComment: { text: Schema.String },
  ClickedPost: {},
  AcceptedComment: { id: Schema.Number, token: Schema.Number },
  FailedComment: { id: Schema.Number, token: Schema.Number, reason: Schema.String },
  LoadedLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabel: { label: Schema.String },
  ClickedAddLabel: {},
  FailedAddLabel: { id: Schema.Number, token: Schema.Number, reason: Schema.String },
  ClickedRemoveLabel: { index: Schema.Number },
  FailedRemoveLabel: { id: Schema.Number, entry: Label, index: Schema.Number, reason: Schema.String },
  LoadedRelated: { query: Schema.String, hits: Schema.Array(Hit) },
  FailedRelated: { query: Schema.String, reason: Schema.String },
  ClickedRelatedHit: { hit: Hit }
})
type IssuesMsg = typeof IssuesMessage.Type

/** What the page reports to its parent: what the user did. */
export const IssuesEvents = UiSchema.TaggedEnum({
  CountedOpenIssues: { count: Schema.NullOr(Schema.Number) },
  OpenedRelatedHelp: { query: Schema.String, hit: Hit }
})

// Commands. Each one's body returns this page's messages for both outcomes,
// so a declined write rolls back what was shown at once. The rollback data
// travels in the args, so the page keeps no copy of what was asked.

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { id: Schema.Number, user: Schema.String, previous: Schema.NullOr(Schema.String), origin: Origin },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, user, previous, origin }) =>
      promised(() => api.assign(id, user)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.CompletedWrite(),
        onFailure: (reason) => IssuesMessage.FailedAssign({ id, origin, previous, reason })
      }))
  }))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, title, previous }) =>
      promised(() => api.renameIssue(id, title)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.CompletedWrite(),
        onFailure: (reason) => IssuesMessage.FailedRename({ id, previous, reason })
      }))
  }))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { id: Schema.Number, origin: Origin, row: Schema.NullOr(Row), index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, origin, row, index }) =>
      promised(() => api.closeIssue(id)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.CompletedWrite(),
        onFailure: (reason) => IssuesMessage.FailedClose({ id, origin, row, index, reason })
      }))
  }))
}

class AddComment extends Command.Service<AddComment>()("issues/AddComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String, token: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, author, text, token }) =>
      promised(() => api.addComment(id, author, text)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.AcceptedComment({ id, token }),
        onFailure: (reason) => IssuesMessage.FailedComment({ id, token, reason })
      }))
  }))
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, label: Schema.String, token: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, label, token }) =>
      promised(() => api.addLabel(id, label)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.CompletedWrite(),
        onFailure: (reason) => IssuesMessage.FailedAddLabel({ id, token, reason })
      }))
  }))
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { id: Schema.Number, entry: Label, index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ id, entry, index }) =>
      promised(() => api.removeLabel(id, entry.label)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.CompletedWrite(),
        onFailure: (reason) => IssuesMessage.FailedRemoveLabel({ id, entry, index, reason })
      }))
  }))
}

// Loads. Each is a Subscription keyed on what it loads, so a change of key
// ends the old stream, and leaving the page ends them all.

const loadIssues = (filter: typeof Filter.Type) =>
  Stream.fromEffect(call((api) => api.fetchIssues(filter)).pipe(Effect.match({
    onSuccess: (rows) => IssuesMessage.LoadedIssues({ filter, rows }),
    onFailure: (reason) => IssuesMessage.FailedIssues({ filter, reason })
  })))

const loadDetail = (id: number) =>
  Stream.fromEffect(call((api) => api.fetchIssue(id)).pipe(Effect.match({
    onSuccess: (issue) => IssuesMessage.LoadedDetail({ id, issue }),
    onFailure: (reason) => IssuesMessage.FailedDetail({ id, reason })
  })))

const loadComments = (id: number) =>
  Stream.fromEffect(call((api) => api.fetchComments(id)).pipe(Effect.match({
    onSuccess: (comments) => IssuesMessage.LoadedComments({ id, comments }),
    onFailure: (reason) => IssuesMessage.FailedComments({ id, reason })
  })))

const loadLabels = (id: number) =>
  Stream.fromEffect(call((api) => api.fetchLabels(id)).pipe(Effect.match({
    onSuccess: (labels) => IssuesMessage.LoadedLabels({ id, labels }),
    onFailure: (reason) => IssuesMessage.FailedLabels({ id, reason })
  })))

const loadRelated = (query: string) =>
  Stream.fromEffect(call((api) => api.search(query)).pipe(Effect.match({
    onSuccess: (hits) => IssuesMessage.LoadedRelated({ query, hits }),
    onFailure: (reason) => IssuesMessage.FailedRelated({ query, reason })
  })))

// Pure helpers over the Model.

/** The open count the list shows, or `null` when it shows no open issues. */
const openCount = (filter: typeof Filter.Type, list: typeof Load.Type, rows: ReadonlyArray<RowT>) =>
  filter === "open" && list === "loaded" ? rows.length : null

const withAssignee = (rows: ReadonlyArray<RowT>, id: number, assignee: string | null) =>
  rows.map((row) => row.id === id ? { ...row, assignee } : row)

const withTitle = (rows: ReadonlyArray<RowT>, id: number, title: string) =>
  rows.map((row) => row.id === id ? { ...row, title } : row)

const withoutRow = (rows: ReadonlyArray<RowT>, id: number) => ({
  row: rows.find((row) => row.id === id) ?? null,
  index: rows.findIndex((row) => row.id === id),
  rows: rows.filter((row) => row.id !== id)
})

const assignment = (model: Model, id: number) => ({
  user: model.user.trim(),
  previous: model.rows.find((row) => row.id === id)?.assignee ?? null,
  rows: withAssignee(model.rows, id, model.user.trim())
})

export const IssuesNoDeps = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
}).make({
  init: () => ({
    user: "guest",
    filter: "open",
    list: "loading",
    listError: "",
    rows: [],
    rowError: null,
    selected: null,
    selection: 0,
    heading: "",
    body: "",
    detail: "idle",
    detailError: "",
    detailAttempt: 0,
    relatedQuery: null,
    related: "idle",
    relatedHits: [],
    relatedError: "",
    titleDraft: "",
    assignError: null,
    renameError: null,
    closeError: null,
    comments: [],
    commentsLoad: "idle",
    commentsError: "",
    commentDraft: "",
    postError: null,
    labels: [],
    labelsLoad: "idle",
    labelsError: "",
    labelDraft: "",
    labelError: null,
    seq: 0
  }),
  subscriptions: ({ model }) => {
    const selected = model.selected
    const related = model.relatedQuery
    return [
      Subscription.make("issues", model.filter, loadIssues),
      selected !== null &&
      Subscription.make("detail", `${model.selection}:${model.detailAttempt}`, () => loadDetail(selected)),
      selected !== null &&
      Subscription.make("comments", `${model.selection}`, () => loadComments(selected)),
      selected !== null &&
      Subscription.make("labels", `${model.selection}`, () => loadLabels(selected)),
      selected !== null && related !== null &&
      Subscription.make("related", `${model.selection}:${related}`, () => loadRelated(related))
    ]
  },
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),

    ClickedFilter: ($, { filter }) =>
      filter === $.model.filter
        ? $.evolve({})
        : $.evolve({ filter, list: "loading", listError: "", rows: [], rowError: null }),

    LoadedIssues: ($, { filter, rows }) =>
      filter !== $.model.filter
        ? $.evolve({})
        : $.evolve({ list: "loaded", listError: "", rows })
          .emit(IssuesEvents.CountedOpenIssues({ count: openCount(filter, "loaded", rows) })),

    FailedIssues: ($, { filter, reason }) =>
      filter !== $.model.filter ? $.evolve({}) : $.evolve({ list: "failed", listError: reason }),

    ClickedRow: ($, { id }) =>
      $.evolve({
        selected: id,
        selection: (n) => n + 1,
        heading: "",
        body: "",
        detail: "loading",
        detailError: "",
        detailAttempt: 0,
        relatedQuery: null,
        related: "idle",
        relatedHits: [],
        relatedError: "",
        titleDraft: "",
        assignError: null,
        renameError: null,
        closeError: null,
        comments: [],
        commentsLoad: "loading",
        commentsError: "",
        commentDraft: "",
        postError: null,
        labels: [],
        labelsLoad: "loading",
        labelsError: "",
        labelDraft: "",
        labelError: null
      }),

    ClickedRowAssign: ($, { id }) => {
      if ($.model.user.trim() === "") return $.evolve({})
      const plan = assignment($.model, id)
      return $.evolve({ rowError: null, rows: plan.rows }).run(
        AssignIssue.make({ id, user: plan.user, previous: plan.previous, origin: "row" })
      )
    },

    ClickedRowClose: ($, { id }) => {
      const removed = withoutRow($.model.rows, id)
      return $.evolve({ rowError: null, rows: removed.rows })
        .emit(IssuesEvents.CountedOpenIssues({ count: openCount($.model.filter, $.model.list, removed.rows) }))
        .run(CloseIssue.make({ id, origin: "row", row: removed.row, index: removed.index }))
    },

    UpdatedTitle: ($, { title }) => $.evolve({ titleDraft: title }),

    ClickedRetryDetail: ($) =>
      $.evolve({ detail: "loading", detailError: "", detailAttempt: (n) => n + 1 }),

    LoadedDetail: ($, { id, issue }) => {
      if (id !== $.model.selected) return $.evolve({})
      if (issue === null) {
        return $.evolve({ detail: "notFound", heading: "", body: "", relatedQuery: null })
      }
      const sameTitle = $.model.relatedQuery === issue.title
      return $.evolve({
        detail: "loaded",
        heading: issue.title,
        body: issue.body,
        relatedQuery: issue.title,
        related: sameTitle ? $.model.related : "loading",
        relatedHits: sameTitle ? $.model.relatedHits : []
      })
    },

    FailedDetail: ($, { id, reason }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({ detail: "failed", detailError: reason, relatedQuery: null }),

    ClickedAssign: ($) => {
      const id = $.model.selected
      if (id === null || $.model.user.trim() === "") return $.evolve({})
      const plan = assignment($.model, id)
      return $.evolve({ assignError: null, rows: plan.rows }).run(
        AssignIssue.make({ id, user: plan.user, previous: plan.previous, origin: "detail" })
      )
    },

    ClickedRename: ($) => {
      const id = $.model.selected
      const title = $.model.titleDraft.trim()
      if (id === null || title === "") return $.evolve({})
      const row = $.model.rows.find((r) => r.id === id)
      const previous = row === undefined ? $.model.heading : row.title
      return $.evolve({ renameError: null, heading: title, rows: withTitle($.model.rows, id, title) }).run(
        RenameIssue.make({ id, title, previous })
      )
    },

    ClickedClose: ($) => {
      const id = $.model.selected
      if (id === null) return $.evolve({})
      const removed = withoutRow($.model.rows, id)
      return $.evolve({ closeError: null, rows: removed.rows })
        .emit(IssuesEvents.CountedOpenIssues({ count: openCount($.model.filter, $.model.list, removed.rows) }))
        .run(CloseIssue.make({ id, origin: "detail", row: removed.row, index: removed.index }))
    },

    CompletedWrite: ($) => $.evolve({}),

    // A write that declines rolls back its row at once. Its error goes to the
    // detail only while that issue is still the selected one.
    FailedAssign: ($, { id, origin, previous, reason }) => {
      const rows = withAssignee($.model.rows, id, previous)
      if (origin === "row") return $.evolve({ rows, rowError: reason })
      return $.evolve({ rows, assignError: $.model.selected === id ? reason : $.model.assignError })
    },

    FailedRename: ($, { id, previous, reason }) => {
      const current = $.model.selected === id
      return $.evolve({
        heading: current ? previous : $.model.heading,
        rows: withTitle($.model.rows, id, previous),
        renameError: current ? reason : $.model.renameError
      })
    },

    FailedClose: ($, { id, origin, row, index, reason }) => {
      const back = $.model.filter === "open" && $.model.list === "loaded" &&
        !$.model.rows.some((r) => r.id === id)
      const rows = row !== null && back
        ? [...$.model.rows.slice(0, index), row, ...$.model.rows.slice(index)]
        : $.model.rows
      const count = IssuesEvents.CountedOpenIssues({ count: openCount($.model.filter, $.model.list, rows) })
      if (origin === "row") return $.evolve({ rows, rowError: reason }).emit(count)
      return $.evolve({ rows, closeError: $.model.selected === id ? reason : $.model.closeError }).emit(count)
    },

    LoadedComments: ($, { id, comments }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({
          commentsLoad: "loaded",
          comments: [
            ...comments.map((c) => ({ token: 0, author: c.author, text: c.text })),
            ...$.model.comments.filter((c) => c.token !== 0)
          ]
        }),

    FailedComments: ($, { id, reason }) =>
      id !== $.model.selected ? $.evolve({}) : $.evolve({ commentsLoad: "failed", commentsError: reason }),

    UpdatedComment: ($, { text }) => $.evolve({ commentDraft: text }),

    ClickedPost: ($) => {
      const id = $.model.selected
      const text = $.model.commentDraft.trim()
      const author = $.model.user.trim()
      if (id === null || text === "" || author === "") return $.evolve({})
      const token = $.model.seq + 1
      return $.evolve({
        seq: token,
        postError: null,
        commentDraft: "",
        comments: [...$.model.comments, { token, author, text }]
      }).run(AddComment.make({ id, author, text, token }))
    },

    AcceptedComment: ($, { id, token }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({ comments: $.model.comments.map((c) => c.token === token ? { ...c, token: 0 } : c) }),

    FailedComment: ($, { id, token, reason }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({ comments: $.model.comments.filter((c) => c.token !== token), postError: reason }),

    LoadedLabels: ($, { id, labels }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({
          labelsLoad: "loaded",
          labels: [
            ...labels.map((label) => ({ token: 0, label })),
            ...$.model.labels.filter((l) => l.token !== 0)
          ]
        }),

    FailedLabels: ($, { id, reason }) =>
      id !== $.model.selected ? $.evolve({}) : $.evolve({ labelsLoad: "failed", labelsError: reason }),

    UpdatedLabel: ($, { label }) => $.evolve({ labelDraft: label }),

    ClickedAddLabel: ($) => {
      const id = $.model.selected
      const label = $.model.labelDraft.trim()
      if (id === null || label === "" || $.model.labels.some((l) => l.label === label)) return $.evolve({})
      const token = $.model.seq + 1
      return $.evolve({
        seq: token,
        labelError: null,
        labelDraft: "",
        labels: [...$.model.labels, { token, label }]
      }).run(AddLabel.make({ id, label, token }))
    },

    FailedAddLabel: ($, { id, token, reason }) =>
      id !== $.model.selected
        ? $.evolve({})
        : $.evolve({ labels: $.model.labels.filter((l) => l.token !== token), labelError: reason }),

    ClickedRemoveLabel: ($, { index }) => {
      const id = $.model.selected
      const entry = $.model.labels[index]
      if (id === null || entry === undefined) return $.evolve({})
      return $.evolve({
        labelError: null,
        labels: $.model.labels.filter((_, i) => i !== index)
      }).run(RemoveLabel.make({ id, entry, index }))
    },

    FailedRemoveLabel: ($, { id, entry, index, reason }) => {
      if (id !== $.model.selected) return $.evolve({})
      const present = $.model.labels.some((l) => l.token === entry.token && l.label === entry.label)
      const labels = present
        ? $.model.labels
        : [...$.model.labels.slice(0, index), entry, ...$.model.labels.slice(index)]
      return $.evolve({ labels, labelError: reason })
    },

    LoadedRelated: ($, { query, hits }) =>
      query !== $.model.relatedQuery
        ? $.evolve({})
        : $.evolve({ related: "loaded", relatedHits: hits, relatedError: "" }),

    FailedRelated: ($, { query, reason }) =>
      query !== $.model.relatedQuery
        ? $.evolve({})
        : $.evolve({ related: "failed", relatedError: reason }),

    ClickedRelatedHit: ($, { hit }) =>
      $.emit(IssuesEvents.OpenedRelatedHelp({ query: $.model.relatedQuery ?? $.model.heading, hit }))
  },
  view: (h, model) => {
    const selected = model.selected

    const rowsView = h.ul.children(model.rows.map((row) =>
      h.li.key(String(row.id)).children(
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
    ))

    const detailView = selected === null
      ? h.p.children("select an issue")
      : h.div.children(
        model.detail === "loading" && h.p.children(`loading #${selected}`),
        model.detail === "notFound" && h.p.attr("role", "alert").children(`detail error: issue #${selected} not found`),
        model.detail === "failed" && h.p.attr("role", "alert").children(`detail error: ${model.detailError}`),
        model.detail === "loaded" && h.div.children(
          h.h2.children(`#${selected} ${model.heading}`),
          h.p.children(model.body)
        ),
        h.button.attr("data-testid", "retry").on("click", IssuesMessage.ClickedRetryDetail()).children("Retry"),
        h.div.children(
          h.button.attr("data-testid", "assign")
            .on("click", IssuesMessage.ClickedAssign())
            .children(`assign to ${model.user}`),
          model.assignError !== null && h.p.attr("role", "alert").children(model.assignError)
        ),
        h.div.children(
          h.input.attr("data-testid", "title-input").attr("aria-label", "New title")
            .value(model.titleDraft)
            .on("input", ({ value }) => IssuesMessage.UpdatedTitle({ title: value })),
          h.button.attr("data-testid", "rename").on("click", IssuesMessage.ClickedRename()).children("Rename"),
          model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`)
        ),
        h.div.children(
          h.button.attr("data-testid", "close").on("click", IssuesMessage.ClickedClose()).children("Close issue"),
          model.closeError !== null && h.p.attr("role", "alert").children(`close error: ${model.closeError}`)
        ),
        h.section.attr("data-testid", "comments").attr("aria-label", "Comments").children(
          model.commentsLoad === "loading" && h.p.children("loading comments"),
          model.commentsLoad === "failed" && h.p.attr("role", "alert").children(`comments error: ${model.commentsError}`),
          h.ul.children(model.comments.map((c, i) =>
            h.li.key(String(i)).attr("data-testid", "comment").children(
              `${c.author}: ${c.text}${c.token === 0 ? "" : " (sending…)"}`
            )
          ))
        ),
        h.div.children(
          h.input.attr("data-testid", "comment-input").attr("aria-label", "Comment")
            .value(model.commentDraft)
            .on("input", ({ value }) => IssuesMessage.UpdatedComment({ text: value })),
          h.button.attr("data-testid", "post").on("click", IssuesMessage.ClickedPost()).children("Post"),
          model.postError !== null && h.p.attr("role", "alert").children(`post error: ${model.postError}`)
        ),
        h.section.attr("data-testid", "labels").attr("aria-label", "Labels").children(
          model.labelsLoad === "loading" && h.p.children("loading labels"),
          model.labelsLoad === "failed" && h.p.attr("role", "alert").children(`labels error: ${model.labelsError}`),
          h.ul.children(model.labels.map((entry, index) =>
            h.li.key(String(index)).children(
              h.span.attr("data-testid", "label").children(entry.label),
              h.button.attr("data-testid", "remove-label")
                .on("click", IssuesMessage.ClickedRemoveLabel({ index }))
                .children(`remove ${entry.label}`)
            )
          ))
        ),
        h.div.children(
          h.input.attr("data-testid", "label-input").attr("aria-label", "Label")
            .value(model.labelDraft)
            .on("input", ({ value }) => IssuesMessage.UpdatedLabel({ label: value })),
          h.button.attr("data-testid", "add-label").on("click", IssuesMessage.ClickedAddLabel()).children("Add label"),
          model.labelError !== null && h.p.attr("role", "alert").children(`label error: ${model.labelError}`)
        ),
        model.detail === "loaded" && h.section.attr("data-testid", "related").children(
          (model.related === "idle" || model.related === "loading") && h.p.children("finding related help"),
          model.related === "failed" && h.p.attr("role", "alert").children(`related help failed: ${model.relatedError}`),
          model.related === "loaded" && (model.relatedHits.length === 0
            ? h.p.children("no related help")
            : h.ul.children(model.relatedHits.slice(0, 3).map((hit) =>
              h.li.key(String(hit.id)).children(
                h.button.attr("data-testid", "related-hit")
                  .on("click", IssuesMessage.ClickedRelatedHit({ hit }))
                  .children(hit.name)
              )
            )))
        )
      )

    return h.div.children(
      h.label.children(
        "Current user ",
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
        model.list === "loading" && h.p.children(`loading ${model.filter} issues`),
        model.list === "failed" && h.p.attr("role", "alert").children(`list error: ${model.listError}`),
        rowsView
      ),
      model.rowError !== null && h.p.attr("data-testid", "row-error").attr("role", "alert")
        .children(`row error: ${model.rowError}`),
      h.section.attr("data-testid", "detail").attr("aria-label", "Issue detail").children(detailView)
    )
  }
})

// The page's Commands and loads need the backend. The page provides it, so
// its parent needs nothing.
export const IssuesPage = IssuesNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      AssignIssue.layer,
      RenameIssue.layer,
      CloseIssue.layer,
      AddComment.layer,
      AddLabel.layer,
      RemoveLabel.layer
    ).pipe(Layer.provideMerge(Backend.layer))
  )
)

