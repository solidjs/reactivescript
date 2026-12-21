import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { call } from "./backend.ts"
import { Hit } from "./HelpPage.ts"

// ---------------------------------------------------------------------------
// Schemas

const Filter = Schema.Literals(["open", "closed"])
type Filter = typeof Filter.Type

const Issue = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
type Issue = typeof Issue.Type
const IssueDetail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })
const Comment = Schema.Struct({ author: Schema.String, text: Schema.String })

const ListState = UiSchema.TaggedEnum({
  ListLoading: {},
  ListFailed: { message: Schema.String },
  ListLoaded: { issues: Schema.Array(Issue) }
})

const DetailState = UiSchema.TaggedEnum({
  DetailLoading: {},
  DetailLoaded: { issue: IssueDetail },
  DetailMissing: {},
  DetailFailed: { message: Schema.String }
})

const CommentsState = UiSchema.TaggedEnum({
  CommentsLoading: {},
  CommentsFailed: { message: Schema.String },
  CommentsLoaded: { comments: Schema.Array(Comment) }
})

const LabelsState = UiSchema.TaggedEnum({
  LabelsLoading: {},
  LabelsFailed: { message: Schema.String },
  LabelsLoaded: { labels: Schema.Array(Schema.String) }
})

const RelatedState = UiSchema.TaggedEnum({
  RelatedIdle: {},
  RelatedLoading: {},
  RelatedFailed: { message: Schema.String },
  RelatedLoaded: { hits: Schema.Array(Hit) }
})

const OpKind = Schema.Literals(["assign", "rename", "close"])
type OpKind = typeof OpKind.Type
const Origin = Schema.Literals(["detail", "row"])

/**
 * A change to an issue sent to the server and not answered yet. The list
 * shows the server's rows with every pending op applied in order, so a
 * declined op drops out and the row shows what it would without it.
 */
const IssueOp = Schema.Struct({
  opId: Schema.Number,
  kind: OpKind,
  issueId: Schema.Number,
  value: Schema.String,
  origin: Origin,
  /** The selection the op was started under, for its error. */
  selSeq: Schema.Number
})
type IssueOp = typeof IssueOp.Type

const LocalComment = Schema.Struct({
  opId: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  sending: Schema.Boolean
})

const LabelKind = Schema.Literals(["add", "remove"])
const LabelOp = Schema.Struct({ opId: Schema.Number, kind: LabelKind, label: Schema.String })
type LabelOp = typeof LabelOp.Type

const DetailErrors = Schema.Struct({
  assign: Schema.NullOr(Schema.String),
  rename: Schema.NullOr(Schema.String),
  close: Schema.NullOr(Schema.String),
  post: Schema.NullOr(Schema.String),
  label: Schema.NullOr(Schema.String)
})
type DetailErrors = typeof DetailErrors.Type
const noErrors: DetailErrors = { assign: null, rename: null, close: null, post: null, label: null }

const Selection = Schema.Struct({
  id: Schema.Number,
  detail: DetailState,
  detailSeq: Schema.Number,
  comments: CommentsState,
  /** Comments posted from this page, shown after the loaded ones. */
  posted: Schema.Array(LocalComment),
  labels: LabelsState,
  labelOps: Schema.Array(LabelOp),
  related: RelatedState,
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  errors: DetailErrors
})
type Selection = typeof Selection.Type

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: ListState,
  listSeq: Schema.Number,
  ops: Schema.Array(IssueOp),
  nextOpId: Schema.Number,
  rowError: Schema.NullOr(Schema.String),
  /** Bumped on every selection, so answers for an earlier one are dropped. */
  selSeq: Schema.Number,
  selection: Schema.NullOr(Selection),
  /** The open count last reported to the parent. */
  reportedCount: Schema.NullOr(Schema.Number)
})
type IssuesModel = typeof IssuesModel.Type

export const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededLoadIssues: { seq: Schema.Number, issues: Schema.Array(Issue) },
  FailedLoadIssues: { seq: Schema.Number, message: Schema.String },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededLoadIssue: { selSeq: Schema.Number, seq: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedLoadIssue: { selSeq: Schema.Number, seq: Schema.Number, message: Schema.String },
  SucceededLoadComments: { selSeq: Schema.Number, comments: Schema.Array(Comment) },
  FailedLoadComments: { selSeq: Schema.Number, message: Schema.String },
  SucceededLoadLabels: { selSeq: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLoadLabels: { selSeq: Schema.Number, message: Schema.String },
  SucceededFindRelated: { selSeq: Schema.Number, hits: Schema.Array(Hit) },
  FailedFindRelated: { selSeq: Schema.Number, message: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  ClickedRowClose: { id: Schema.Number },
  UpdatedTitleInput: { title: Schema.String },
  SubmittedRename: {},
  ClickedClose: {},
  SucceededIssueOp: { opId: Schema.Number, assignee: Schema.NullOr(Schema.String), title: Schema.NullOr(Schema.String) },
  FailedIssueOp: { opId: Schema.Number, message: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  SubmittedComment: {},
  SucceededPostComment: { opId: Schema.Number, comment: Comment },
  FailedPostComment: { opId: Schema.Number, selSeq: Schema.Number, message: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  SubmittedLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededLabelOp: { opId: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLabelOp: { opId: Schema.Number, message: Schema.String },
  ClickedRelatedHit: { id: Schema.Number }
})
type IssuesMessage = typeof IssuesMessage.Type

export const IssuesEvents = UiSchema.TaggedEnum({
  ChangedOpenCount: { count: Schema.Number },
  OpenedRelatedHit: { query: Schema.String, id: Schema.Number }
})

// ---------------------------------------------------------------------------
// Commands. Loads switch: a newer load interrupts the older one, so a late
// answer never overwrites a newer one. Writes run side by side.

class LoadIssues extends Command.Service<LoadIssues>()("issues/LoadIssues", {
  args: { seq: Schema.Number, filter: Filter },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ filter, seq }) =>
    call(() => api.fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (issues) => IssuesMessage.SucceededLoadIssues({ seq, issues }),
      onFailure: (message) => IssuesMessage.FailedLoadIssues({ seq, message })
    }))
  )
}

class LoadIssue extends Command.Service<LoadIssue>()("issues/LoadIssue", {
  args: { selSeq: Schema.Number, seq: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id, selSeq, seq }) =>
    call(() => api.fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => IssuesMessage.SucceededLoadIssue({ selSeq, seq, issue }),
      onFailure: (message) => IssuesMessage.FailedLoadIssue({ selSeq, seq, message })
    }))
  )
}

class LoadComments extends Command.Service<LoadComments>()("issues/LoadComments", {
  args: { selSeq: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id, selSeq }) =>
    call(() => api.fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => IssuesMessage.SucceededLoadComments({ selSeq, comments }),
      onFailure: (message) => IssuesMessage.FailedLoadComments({ selSeq, message })
    }))
  )
}

class LoadLabels extends Command.Service<LoadLabels>()("issues/LoadLabels", {
  args: { selSeq: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ id, selSeq }) =>
    call(() => api.fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededLoadLabels({ selSeq, labels }),
      onFailure: (message) => IssuesMessage.FailedLoadLabels({ selSeq, message })
    }))
  )
}

class FindRelated extends Command.Service<FindRelated>()("issues/FindRelated", {
  args: { selSeq: Schema.Number, q: Schema.String },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ q, selSeq }) =>
    call(() => api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => IssuesMessage.SucceededFindRelated({ selSeq, hits }),
      onFailure: (message) => IssuesMessage.FailedFindRelated({ selSeq, message })
    }))
  )
}

class RunIssueOp extends Command.Service<RunIssueOp>()("issues/RunIssueOp", {
  args: { opId: Schema.Number, kind: OpKind, issueId: Schema.Number, value: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ issueId, kind, opId, value }) => {
    type Answer = { readonly assignee: string | null; readonly title: string | null }
    const request: Effect.Effect<Answer, string> = kind === "assign"
      ? call(() => api.assign(issueId, value)).pipe(
        Effect.map((r): Answer => ({ assignee: r.assignee, title: null }))
      )
      : kind === "rename"
      ? call(() => api.renameIssue(issueId, value)).pipe(
        Effect.map((r): Answer => ({ assignee: null, title: r.title }))
      )
      : call(() => api.closeIssue(issueId)).pipe(Effect.as<Answer>({ assignee: null, title: null }))
    return request.pipe(Effect.match({
      onSuccess: ({ assignee, title }) => IssuesMessage.SucceededIssueOp({ opId, assignee, title }),
      onFailure: (message) => IssuesMessage.FailedIssueOp({ opId, message })
    }))
  })
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { opId: Schema.Number, selSeq: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ author, id, opId, selSeq, text }) =>
    call(() => api.addComment(id, author, text)).pipe(Effect.match({
      onSuccess: (comment) => IssuesMessage.SucceededPostComment({ opId, comment }),
      onFailure: (message) => IssuesMessage.FailedPostComment({ opId, selSeq, message })
    }))
  )
}

class ChangeLabel extends Command.Service<ChangeLabel>()("issues/ChangeLabel", {
  args: { opId: Schema.Number, id: Schema.Number, kind: LabelKind, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, kind, label, opId }) =>
    call(() => kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededLabelOp({ opId, labels }),
      onFailure: (message) => IssuesMessage.FailedLabelOp({ opId, message })
    }))
  )
}

export const IssuesLayer = Layer.mergeAll(
  LoadIssues.layer,
  LoadIssue.layer,
  LoadComments.layer,
  LoadLabels.layer,
  FindRelated.layer,
  RunIssueOp.layer,
  PostComment.layer,
  ChangeLabel.layer
)

// ---------------------------------------------------------------------------
// Derived state

const applyOp = (issues: ReadonlyArray<Issue>, op: IssueOp, filter: Filter): ReadonlyArray<Issue> => {
  switch (op.kind) {
    case "assign":
      return issues.map((i) => i.id === op.issueId ? { ...i, assignee: op.value } : i)
    case "rename":
      return issues.map((i) => i.id === op.issueId ? { ...i, title: op.value } : i)
    case "close":
      return filter === "open" ? issues.filter((i) => i.id !== op.issueId) : issues
  }
}

/** The rows as the list shows them: the server's, with every pending op applied. */
const shownIssues = (model: IssuesModel): ReadonlyArray<Issue> | null =>
  model.list._tag === "ListLoaded"
    ? model.ops.reduce((issues, op) => applyOp(issues, op, model.filter), model.list.issues)
    : null

const openCount = (model: IssuesModel): number | null => {
  if (model.filter !== "open") return null
  const rows = shownIssues(model)
  return rows === null ? null : rows.length
}

/** The title the detail's heading shows: the loaded one, with pending renames. */
const shownTitle = (model: IssuesModel, id: number, title: string): string =>
  model.ops.reduce((t, op) => op.kind === "rename" && op.issueId === id ? op.value : t, title)

const applyLabelOp = (labels: ReadonlyArray<string>, op: LabelOp): ReadonlyArray<string> =>
  op.kind === "add"
    ? labels.includes(op.label) ? labels : [...labels, op.label]
    : labels.filter((l) => l !== op.label)

const shownLabels = (sel: Selection): ReadonlyArray<string> | null =>
  sel.labels._tag === "LabelsLoaded" ? sel.labelOps.reduce(applyLabelOp, sel.labels.labels) : null

const errorKey = (kind: OpKind): "assign" | "rename" | "close" => kind

const freshSelection = (id: number, seq: number): Selection => ({
  id,
  detail: DetailState.DetailLoading(),
  detailSeq: seq,
  comments: CommentsState.CommentsLoading(),
  posted: [],
  labels: LabelsState.LabelsLoading(),
  labelOps: [],
  related: RelatedState.RelatedIdle(),
  titleInput: "",
  commentInput: "",
  labelInput: "",
  errors: noErrors
})

// ---------------------------------------------------------------------------
// The component

const IssuesDef = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
})

type IssuesStep = Component.Step<IssuesModel, IssuesMessage, typeof IssuesEvents.Type>

/** Reports the open count to the parent whenever the open list's row count changes. */
const reportCount = (step: IssuesStep): IssuesStep => {
  const count = openCount(step.model)
  if (count === null || count === step.model.reportedCount) return step
  return step.set({ ...step.model, reportedCount: count }).emit(IssuesEvents.ChangedOpenCount({ count }))
}

const updateSelection = (model: IssuesModel, f: (sel: Selection) => Selection): IssuesModel =>
  model.selection === null ? model : { ...model, selection: f(model.selection) }

/** Starts an op on an issue: shown at once, then sent. */
const startIssueOp = (
  $: Component.Update<IssuesModel, IssuesMessage, typeof IssuesEvents.Type, {}>,
  kind: OpKind,
  issueId: number,
  value: string,
  origin: "detail" | "row"
) => {
  const opId = $.model.nextOpId
  const op: IssueOp = { opId, kind, issueId, value, origin, selSeq: $.model.selSeq }
  let next: IssuesModel = { ...$.model, ops: [...$.model.ops, op], nextOpId: opId + 1 }
  if (origin === "row") {
    next = { ...next, rowError: null }
  } else {
    next = updateSelection(next, (sel) => ({ ...sel, errors: { ...sel.errors, [errorKey(kind)]: null } }))
  }
  return reportCount($.set(next)).run(RunIssueOp.make({ opId, kind, issueId, value }))
}

const select = ($: Component.Update<IssuesModel, IssuesMessage, typeof IssuesEvents.Type, {}>, id: number) => {
  const selSeq = $.model.selSeq + 1
  return $.evolve({ selSeq, selection: freshSelection(id, 0) }).run(
    LoadIssue.make({ selSeq, seq: 0, id }),
    LoadComments.make({ selSeq, id }),
    LoadLabels.make({ selSeq, id })
  )
}

export const IssuesPage = IssuesDef.make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      list: ListState.ListLoading(),
      listSeq: 0,
      ops: [],
      nextOpId: 0,
      rowError: null,
      selSeq: 0,
      selection: null,
      reportedCount: null
    }).run(LoadIssues.make({ seq: 0, filter: "open" })),
  update: {
    UpdatedUser: ($, { user }) => $.evolve({ user }),
    ClickedFilter: ($, { filter }) => {
      if (filter === $.model.filter && $.model.list._tag !== "ListFailed") return $.model
      const seq = $.model.listSeq + 1
      return $.evolve({ filter, list: ListState.ListLoading(), listSeq: seq })
        .run(LoadIssues.make({ seq, filter }))
    },
    SucceededLoadIssues: ($, { issues, seq }) =>
      seq !== $.model.listSeq ? $.model : reportCount($.evolve({ list: ListState.ListLoaded({ issues }) })),
    FailedLoadIssues: ($, { message, seq }) =>
      seq !== $.model.listSeq ? $.model : $.evolve({ list: ListState.ListFailed({ message }) }),

    ClickedIssue: ($, { id }) => $.model.selection?.id === id ? $.model : select($, id),
    ClickedRetry: ($) => {
      const sel = $.model.selection
      if (sel === null) return $.model
      const seq = sel.detailSeq + 1
      return $.set(updateSelection($.model, (s) => ({ ...s, detail: DetailState.DetailLoading(), detailSeq: seq })))
        .run(LoadIssue.make({ selSeq: $.model.selSeq, seq, id: sel.id }))
    },
    SucceededLoadIssue: ($, { issue, selSeq, seq }) => {
      const sel = $.model.selection
      if (sel === null || selSeq !== $.model.selSeq || seq !== sel.detailSeq) return $.model
      if (issue === null) {
        return $.set(updateSelection($.model, (s) => ({ ...s, detail: DetailState.DetailMissing() })))
      }
      const next = updateSelection($.model, (s) => ({ ...s, detail: DetailState.DetailLoaded({ issue }) }))
      // Related help is looked up once per selection, from the loaded title.
      if (sel.related._tag !== "RelatedIdle") return $.set(next)
      return $.set(updateSelection(next, (s) => ({ ...s, related: RelatedState.RelatedLoading() })))
        .run(FindRelated.make({ selSeq, q: issue.title }))
    },
    FailedLoadIssue: ($, { message, selSeq, seq }) => {
      const sel = $.model.selection
      if (sel === null || selSeq !== $.model.selSeq || seq !== sel.detailSeq) return $.model
      return $.set(updateSelection($.model, (s) => ({ ...s, detail: DetailState.DetailFailed({ message }) })))
    },
    SucceededLoadComments: ($, { comments, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, comments: CommentsState.CommentsLoaded({ comments }) }))),
    FailedLoadComments: ($, { message, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, comments: CommentsState.CommentsFailed({ message }) }))),
    SucceededLoadLabels: ($, { labels, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, labels: LabelsState.LabelsLoaded({ labels }) }))),
    FailedLoadLabels: ($, { message, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, labels: LabelsState.LabelsFailed({ message }) }))),
    SucceededFindRelated: ($, { hits, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, related: RelatedState.RelatedLoaded({ hits }) }))),
    FailedFindRelated: ($, { message, selSeq }) =>
      selSeq !== $.model.selSeq
        ? $.model
        : $.set(updateSelection($.model, (s) => ({ ...s, related: RelatedState.RelatedFailed({ message }) }))),

    ClickedAssign: ($) => {
      const sel = $.model.selection
      const user = $.model.user.trim()
      if (sel === null || user === "") return $.model
      return startIssueOp($, "assign", sel.id, user, "detail")
    },
    ClickedRowAssign: ($, { id }) => {
      const user = $.model.user.trim()
      if (user === "") return $.model
      return startIssueOp($, "assign", id, user, "row")
    },
    ClickedRowClose: ($, { id }) =>
      $.model.filter !== "open" ? $.model : startIssueOp($, "close", id, "", "row"),
    UpdatedTitleInput: ($, { title }) => $.set(updateSelection($.model, (s) => ({ ...s, titleInput: title }))),
    SubmittedRename: ($) => {
      const sel = $.model.selection
      if (sel === null) return $.model
      const title = sel.titleInput.trim()
      if (title === "") return $.model
      return startIssueOp($, "rename", sel.id, title, "detail")
    },
    ClickedClose: ($) => {
      const sel = $.model.selection
      if (sel === null) return $.model
      return startIssueOp($, "close", sel.id, "", "detail")
    },
    SucceededIssueOp: ($, { assignee, opId, title }) => {
      const op = $.model.ops.find((o) => o.opId === opId)
      if (op === undefined) return $.model
      const ops = $.model.ops.filter((o) => o.opId !== opId)
      // Fold the accepted change into the server's rows, as the server answered it.
      const confirmed: IssueOp = {
        ...op,
        value: op.kind === "assign" ? assignee ?? op.value : op.kind === "rename" ? title ?? op.value : op.value
      }
      const list = $.model.list._tag === "ListLoaded"
        ? ListState.ListLoaded({ issues: applyOp($.model.list.issues, confirmed, $.model.filter) })
        : $.model.list
      let next: IssuesModel = { ...$.model, ops, list }
      if (confirmed.kind === "rename") {
        next = updateSelection(next, (s) =>
          s.id === op.issueId && s.detail._tag === "DetailLoaded"
            ? { ...s, detail: DetailState.DetailLoaded({ issue: { ...s.detail.issue, title: confirmed.value } }) }
            : s)
      }
      return reportCount($.set(next))
    },
    FailedIssueOp: ($, { message, opId }) => {
      const op = $.model.ops.find((o) => o.opId === opId)
      if (op === undefined) return $.model
      let next: IssuesModel = { ...$.model, ops: $.model.ops.filter((o) => o.opId !== opId) }
      if (op.origin === "row") {
        next = { ...next, rowError: `row error: ${message}` }
      } else if (op.selSeq === $.model.selSeq) {
        const text = `${op.kind} error: ${message}`
        next = updateSelection(next, (s) => ({ ...s, errors: { ...s.errors, [errorKey(op.kind)]: text } }))
      }
      return reportCount($.set(next))
    },

    UpdatedCommentInput: ($, { text }) => $.set(updateSelection($.model, (s) => ({ ...s, commentInput: text }))),
    SubmittedComment: ($) => {
      const sel = $.model.selection
      const author = $.model.user.trim()
      if (sel === null || author === "") return $.model
      const text = sel.commentInput.trim()
      if (text === "") return $.model
      const opId = $.model.nextOpId
      return $.set({
        ...updateSelection($.model, (s) => ({
          ...s,
          commentInput: "",
          posted: [...s.posted, { opId, author, text, sending: true }],
          errors: { ...s.errors, post: null }
        })),
        nextOpId: opId + 1
      }).run(PostComment.make({ opId, selSeq: $.model.selSeq, id: sel.id, author, text }))
    },
    SucceededPostComment: ($, { comment, opId }) =>
      $.set(updateSelection($.model, (s) => ({
        ...s,
        posted: s.posted.map((p) => p.opId === opId ? { ...p, ...comment, sending: false } : p)
      }))),
    FailedPostComment: ($, { message, opId, selSeq }) =>
      selSeq !== $.model.selSeq ? $.model : $.set(updateSelection($.model, (s) => ({
        ...s,
        posted: s.posted.filter((p) => p.opId !== opId),
        errors: { ...s.errors, post: `post error: ${message}` }
      }))),

    UpdatedLabelInput: ($, { label }) => $.set(updateSelection($.model, (s) => ({ ...s, labelInput: label }))),
    SubmittedLabel: ($) => {
      const sel = $.model.selection
      if (sel === null) return $.model
      const labels = shownLabels(sel)
      const label = sel.labelInput.trim()
      if (labels === null || label === "" || labels.includes(label)) return $.model
      const opId = $.model.nextOpId
      return $.set({
        ...updateSelection($.model, (s) => ({
          ...s,
          labelInput: "",
          labelOps: [...s.labelOps, { opId, kind: "add" as const, label }],
          errors: { ...s.errors, label: null }
        })),
        nextOpId: opId + 1
      }).run(ChangeLabel.make({ opId, id: sel.id, kind: "add", label }))
    },
    ClickedRemoveLabel: ($, { label }) => {
      const sel = $.model.selection
      if (sel === null) return $.model
      const labels = shownLabels(sel)
      if (labels === null || !labels.includes(label)) return $.model
      const opId = $.model.nextOpId
      return $.set({
        ...updateSelection($.model, (s) => ({
          ...s,
          labelOps: [...s.labelOps, { opId, kind: "remove" as const, label }],
          errors: { ...s.errors, label: null }
        })),
        nextOpId: opId + 1
      }).run(ChangeLabel.make({ opId, id: sel.id, kind: "remove", label }))
    },
    SucceededLabelOp: ($, { labels, opId }) =>
      $.set(updateSelection($.model, (s) => {
        const op = s.labelOps.find((o) => o.opId === opId)
        if (op === undefined || s.labels._tag !== "LabelsLoaded") return s
        const labelOps = s.labelOps.filter((o) => o.opId !== opId)
        // The server's answer is the issue's labels after this change. With
        // other changes still in flight, answers can cross, so fold this one
        // into what is held instead.
        const base = labelOps.length === 0 ? labels : applyLabelOp(s.labels.labels, op)
        return { ...s, labelOps, labels: LabelsState.LabelsLoaded({ labels: base }) }
      })),
    FailedLabelOp: ($, { message, opId }) =>
      $.set(updateSelection($.model, (s) =>
        s.labelOps.some((o) => o.opId === opId)
          ? {
            ...s,
            labelOps: s.labelOps.filter((o) => o.opId !== opId),
            errors: { ...s.errors, label: `label error: ${message}` }
          }
          : s)),

    ClickedRelatedHit: ($, { id }) => {
      const sel = $.model.selection
      if (sel === null || sel.detail._tag !== "DetailLoaded") return $.model
      return $.emit(IssuesEvents.OpenedRelatedHit({ query: sel.detail.issue.title, id }))
    }
  },
  view: (h, model) => {
    const rows = shownIssues(model)
    const sel = model.selection

    const listView = model.list._tag === "ListLoading"
      ? h.p.attr("role", "status").children(`loading ${model.filter} issues`)
      : model.list._tag === "ListFailed"
      ? h.p.attr("role", "alert").children(`list error: ${model.list.message}`)
      : h.ul.children(
        (rows ?? []).map((issue) =>
          h.li.key(String(issue.id)).class(sel?.id === issue.id && "selected").children(
            h.button.attrs({
              type: "button",
              "data-testid": "issue",
              "aria-current": sel?.id === issue.id ? "true" : "false"
            }).on("click", IssuesMessage.ClickedIssue({ id: issue.id }))
              .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
            " ",
            h.button.attrs({ type: "button", "data-testid": "row-assign" })
              .on("click", IssuesMessage.ClickedRowAssign({ id: issue.id }))
              .children(`assign to ${model.user}`),
            model.filter === "open" && " ",
            model.filter === "open" &&
              h.button.attrs({ type: "button", "data-testid": "row-close" })
                .on("click", IssuesMessage.ClickedRowClose({ id: issue.id }))
                .children("close")
          )
        )
      )

    const detailView = (s: Selection) => {
      const d = s.detail
      const heading = d._tag === "DetailLoading"
        ? h.p.attr("role", "status").children(`loading #${s.id}`)
        : d._tag === "DetailLoaded"
        ? h.div(h.h2(`#${d.issue.id} ${shownTitle(model, d.issue.id, d.issue.title)}`), h.p(d.issue.body))
        : d._tag === "DetailMissing"
        ? h.p.attr("role", "alert").children(`detail error: issue #${s.id} not found`)
        : h.p.attr("role", "alert").children(`detail error: ${d.message}`)

      const errors = [s.errors.assign, s.errors.rename, s.errors.close, s.errors.post, s.errors.label]
        .filter((e): e is string => e !== null)

      const comments = s.comments._tag === "CommentsLoading"
        ? [h.p("loading comments")]
        : s.comments._tag === "CommentsFailed"
        ? [h.p.attr("role", "alert").children(`comments error: ${s.comments.message}`)]
        : [
          h.ul.children(
            ...s.comments.comments.map((c, i) =>
              h.li.key(`c${i}`).attr("data-testid", "comment").children(`${c.author}: ${c.text}`)
            ),
            ...s.posted.map((p) =>
              h.li.key(`p${p.opId}`).attr("data-testid", "comment").children(
                `${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`
              )
            )
          )
        ]

      const labels = shownLabels(s)
      const labelsView = s.labels._tag === "LabelsLoading"
        ? [h.p("loading labels")]
        : s.labels._tag === "LabelsFailed"
        ? [h.p.attr("role", "alert").children(`labels error: ${s.labels.message}`)]
        : [
          h.ul.children(
            (labels ?? []).map((label) =>
              h.li.key(label).children(
                h.span.attr("data-testid", "label").children(label),
                " ",
                h.button.attrs({ type: "button", "data-testid": "remove-label" })
                  .on("click", IssuesMessage.ClickedRemoveLabel({ label }))
                  .children(`remove ${label}`)
              )
            )
          )
        ]

      const related = d._tag !== "DetailLoaded"
        ? null
        : h.div.attrs({ "data-testid": "related", "aria-label": "Related help" }).children(
          s.related._tag === "RelatedLoaded"
            ? s.related.hits.length === 0
              ? "no related help"
              : h.ul(
                s.related.hits.slice(0, 3).map((hit) =>
                  h.li.key(String(hit.id)).children(
                    h.button.attrs({ type: "button", "data-testid": "related-hit" })
                      .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
                      .children(hit.name)
                  )
                )
              )
            : s.related._tag === "RelatedFailed"
            ? `related help failed: ${s.related.message}`
            : "finding related help"
        )

      return [
        heading,
        h.div.attr("role", "group").attr("aria-label", "Actions").children(
          h.button.attrs({ type: "button", "data-testid": "retry" })
            .on("click", IssuesMessage.ClickedRetry()).children("retry"),
          " ",
          h.button.attrs({ type: "button", "data-testid": "assign" })
            .on("click", IssuesMessage.ClickedAssign()).children(`assign to ${model.user}`),
          " ",
          h.button.attrs({ type: "button", "data-testid": "close" })
            .on("click", IssuesMessage.ClickedClose()).children("close")
        ),
        h.form.attr("aria-label", "Rename").on("submit", IssuesMessage.SubmittedRename()).children(
          h.input.attrs({ "data-testid": "title-input", type: "text", "aria-label": "New title" })
            .value(s.titleInput)
            .on("input", ({ value }) => IssuesMessage.UpdatedTitleInput({ title: value })),
          " ",
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("rename")
        ),
        errors.length > 0 && h.div.attr("role", "alert").children(...errors.map((e) => h.p(e))),
        h.section.attrs({ "data-testid": "labels", "aria-label": "Labels" }).children(...labelsView),
        h.form.attr("aria-label", "Add label").on("submit", IssuesMessage.SubmittedLabel()).children(
          h.input.attrs({ "data-testid": "label-input", type: "text", "aria-label": "Label" })
            .value(s.labelInput)
            .on("input", ({ value }) => IssuesMessage.UpdatedLabelInput({ label: value })),
          " ",
          h.button.attrs({ type: "submit", "data-testid": "add-label" }).children("add label")
        ),
        h.section.attrs({ "data-testid": "comments", "aria-label": "Comments" }).children(...comments),
        h.form.attr("aria-label", "Comment").on("submit", IssuesMessage.SubmittedComment()).children(
          h.input.attrs({ "data-testid": "comment-input", type: "text", "aria-label": "Comment" })
            .value(s.commentInput)
            .on("input", ({ value }) => IssuesMessage.UpdatedCommentInput({ text: value })),
          " ",
          h.button.attrs({ type: "submit", "data-testid": "post" }).children("post")
        ),
        related
      ]
    }

    return h.section.attr("aria-label", "Issues").children(
      h.div(
        h.label.children(
          "Current user ",
          h.input.attrs({ "data-testid": "user", type: "text" }).value(model.user)
            .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
        )
      ),
      h.div.attr("role", "group").attr("aria-label", "Filter").children(
        h.button.attrs({
          type: "button",
          "data-testid": "filter-open",
          "aria-pressed": model.filter === "open" ? "true" : "false"
        }).on("click", IssuesMessage.ClickedFilter({ filter: "open" })).children("open"),
        h.button.attrs({
          type: "button",
          "data-testid": "filter-closed",
          "aria-pressed": model.filter === "closed" ? "true" : "false"
        }).on("click", IssuesMessage.ClickedFilter({ filter: "closed" })).children("closed")
      ),
      model.rowError !== null && h.p.attrs({ "data-testid": "row-error", role: "alert" }).children(model.rowError),
      h.div.attrs({ "data-testid": "list", "aria-busy": model.list._tag === "ListLoading" ? "true" : "false" })
        .children(listView),
      h.div.attrs({ "data-testid": "detail", "aria-live": "polite" }).children(
        ...(sel === null ? ["select an issue"] : detailView(sel))
      )
    )
  }
})
