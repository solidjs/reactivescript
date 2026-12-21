import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Comment, Filter, Hit, Issue, IssueDetail } from "../Api.ts"

// ---------------------------------------------------------------------------
// Messages and events

const IssuesMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededFetchIssues: { req: Schema.Number, issues: Schema.Array(Issue) },
  FailedFetchIssues: { req: Schema.Number, reason: Schema.String },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededFetchIssue: { req: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { req: Schema.Number, reason: Schema.String },
  SucceededFetchComments: { sel: Schema.Number, comments: Schema.Array(Comment) },
  FailedFetchComments: { sel: Schema.Number, reason: Schema.String },
  SucceededFetchLabels: { sel: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { sel: Schema.Number, reason: Schema.String },
  SucceededFindRelated: { req: Schema.Number, hits: Schema.Array(Hit) },
  FailedFindRelated: { req: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  UpdatedTitle: { title: Schema.String },
  ClickedRename: {},
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededIssueOp: { opId: Schema.Number, value: Schema.NullOr(Schema.String) },
  FailedIssueOp: { opId: Schema.Number, reason: Schema.String },
  UpdatedComment: { text: Schema.String },
  ClickedPost: {},
  SucceededPostComment: { opId: Schema.Number, comment: Comment },
  FailedPostComment: { opId: Schema.Number, reason: Schema.String },
  UpdatedLabel: { label: Schema.String },
  ClickedAddLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededChangeLabel: { opId: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedChangeLabel: { opId: Schema.Number, reason: Schema.String }
})

export const IssuesEvents = UiSchema.TaggedEnum({
  /** The number of rows the list of open issues shows now. */
  CountedOpenIssues: { count: Schema.Number },
  /** A related help hit was clicked: open the help page at that search and hit. */
  OpenedRelatedHit: { q: Schema.String, hitId: Schema.Number }
})

// ---------------------------------------------------------------------------
// Commands

const IssueOpKind = Schema.Literals(["assign", "rename", "close"])
const LabelOpKind = Schema.Literals(["add", "remove"])

class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { req: Schema.Number, filter: Filter },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ req, filter }) =>
      api.fetchIssues(filter).pipe(Effect.match({
        onSuccess: (issues) => IssuesMessage.SucceededFetchIssues({ req, issues }),
        onFailure: ({ reason }) => IssuesMessage.FailedFetchIssues({ req, reason })
      }))
  }))
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { req: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ req, id }) =>
      api.fetchIssue(id).pipe(Effect.match({
        onSuccess: (issue) => IssuesMessage.SucceededFetchIssue({ req, issue }),
        onFailure: ({ reason }) => IssuesMessage.FailedFetchIssue({ req, reason })
      }))
  }))
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { sel: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ sel, id }) =>
      api.fetchComments(id).pipe(Effect.match({
        onSuccess: (comments) => IssuesMessage.SucceededFetchComments({ sel, comments }),
        onFailure: ({ reason }) => IssuesMessage.FailedFetchComments({ sel, reason })
      }))
  }))
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { sel: Schema.Number, id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ sel, id }) =>
      api.fetchLabels(id).pipe(Effect.match({
        onSuccess: (labels) => IssuesMessage.SucceededFetchLabels({ sel, labels }),
        onFailure: ({ reason }) => IssuesMessage.FailedFetchLabels({ sel, reason })
      }))
  }))
}

class FindRelated extends Command.Service<FindRelated>()("issues/FindRelated", {
  args: { req: Schema.Number, q: Schema.String },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ req, q }) =>
      api.search(q).pipe(Effect.match({
        onSuccess: (hits) => IssuesMessage.SucceededFindRelated({ req, hits }),
        onFailure: ({ reason }) => IssuesMessage.FailedFindRelated({ req, reason })
      }))
  }))
}

/** Assign, rename or close one issue. `value` is the assignee or the title. */
class RunIssueOp extends Command.Service<RunIssueOp>()("issues/RunIssueOp", {
  args: { opId: Schema.Number, kind: IssueOpKind, id: Schema.Number, value: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ opId, kind, id, value }) => {
      const run: Effect.Effect<string | null, { readonly reason: string }> = kind === "assign"
        ? Effect.map(api.assign(id, value), (r) => r.assignee)
        : kind === "rename"
        ? Effect.map(api.renameIssue(id, value), (r) => r.title)
        : Effect.as(api.closeIssue(id), null)
      return run.pipe(Effect.match({
        onSuccess: (value) => IssuesMessage.SucceededIssueOp({ opId, value }),
        onFailure: ({ reason }) => IssuesMessage.FailedIssueOp({ opId, reason })
      }))
    }
  }))
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { opId: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ opId, id, author, text }) =>
      api.addComment(id, author, text).pipe(Effect.match({
        onSuccess: (comment) => IssuesMessage.SucceededPostComment({ opId, comment }),
        onFailure: ({ reason }) => IssuesMessage.FailedPostComment({ opId, reason })
      }))
  }))
}

class ChangeLabel extends Command.Service<ChangeLabel>()("issues/ChangeLabel", {
  args: { opId: Schema.Number, kind: LabelOpKind, id: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ opId, kind, id, label }) =>
      (kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label)).pipe(Effect.match({
        onSuccess: (labels) => IssuesMessage.SucceededChangeLabel({ opId, labels }),
        onFailure: ({ reason }) => IssuesMessage.FailedChangeLabel({ opId, reason })
      }))
  }))
}

// ---------------------------------------------------------------------------
// Model

const ListState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("Loaded", { rows: Schema.Array(Issue) })
])

const DetailState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("NotFound", {}),
  Schema.TaggedStruct("Loaded", { issue: IssueDetail })
])

const CommentsState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("Loaded", { rows: Schema.Array(Comment) })
])

const LabelsState = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("Loaded", { labels: Schema.Array(Schema.String) })
])

const RelatedState = Schema.Union([
  Schema.TaggedStruct("Idle", {}),
  Schema.TaggedStruct("Loading", { q: Schema.String }),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("Loaded", { q: Schema.String, hits: Schema.Array(Hit) })
])

/** An assign, rename or close the server hasn't answered yet, shown as if it had succeeded. */
const PendingIssueOp = Schema.Struct({
  opId: Schema.Number,
  source: Schema.Literals(["row", "detail"]),
  sel: Schema.Number,
  kind: IssueOpKind,
  id: Schema.Number,
  value: Schema.String
})
type PendingIssueOp = typeof PendingIssueOp.Type

const PendingPost = Schema.Struct({ opId: Schema.Number, author: Schema.String, text: Schema.String })
const PendingLabelOp = Schema.Struct({ opId: Schema.Number, kind: LabelOpKind, label: Schema.String })
type PendingLabelOp = typeof PendingLabelOp.Type

const Model = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  listReq: Schema.Number,
  list: ListState,
  /** The count last reported to the parent, or null before the open issues first load. */
  reportedCount: Schema.NullOr(Schema.Number),
  nextOp: Schema.Number,
  issueOps: Schema.Array(PendingIssueOp),
  rowError: Schema.NullOr(Schema.String),
  // The selection. `sel` counts selections, `detailReq` counts detail loads.
  selected: Schema.NullOr(Schema.Number),
  sel: Schema.Number,
  detailReq: Schema.Number,
  detail: DetailState,
  related: RelatedState,
  comments: CommentsState,
  posts: Schema.Array(PendingPost),
  labels: LabelsState,
  labelOps: Schema.Array(PendingLabelOp),
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String)
})
type Model = typeof Model.Type

// ---------------------------------------------------------------------------
// Pure helpers

const applyIssueOp = (rows: ReadonlyArray<Issue>, op: PendingIssueOp, filter: Filter): ReadonlyArray<Issue> => {
  switch (op.kind) {
    case "assign":
      return rows.map((r) => r.id === op.id ? { ...r, assignee: op.value } : r)
    case "rename":
      return rows.map((r) => r.id === op.id ? { ...r, title: op.value } : r)
    case "close":
      return filter === "open" ? rows.filter((r) => r.id !== op.id) : rows
  }
}

/** The rows as the user sees them: the server's rows with every pending op laid over them, in order. */
const shownRows = (m: Model): ReadonlyArray<Issue> | null =>
  m.list._tag === "Loaded" ? m.issueOps.reduce((rows, op) => applyIssueOp(rows, op, m.filter), m.list.rows) : null

const shownTitle = (m: Model, issue: IssueDetail): string =>
  m.issueOps.reduce((title, op) => op.kind === "rename" && op.id === issue.id ? op.value : title, issue.title)

const applyLabelOp = (labels: ReadonlyArray<string>, op: PendingLabelOp): ReadonlyArray<string> =>
  op.kind === "add"
    ? labels.includes(op.label) ? labels : [...labels, op.label]
    : labels.filter((l) => l !== op.label)

const shownLabels = (m: Model): ReadonlyArray<string> | null =>
  m.labels._tag === "Loaded" ? m.labelOps.reduce(applyLabelOp, m.labels.labels) : null

const openCount = (m: Model): number | null => {
  if (m.filter !== "open") return null
  const rows = shownRows(m)
  return rows === null ? null : rows.length
}

const assigneeText = (assignee: string | null) => assignee === null ? "unassigned" : assignee

// ---------------------------------------------------------------------------
// Component

const initial: Model = {
  user: "guest",
  filter: "open",
  listReq: 0,
  list: { _tag: "Loading" },
  reportedCount: null,
  nextOp: 0,
  issueOps: [],
  rowError: null,
  selected: null,
  sel: 0,
  detailReq: 0,
  detail: { _tag: "Loading" },
  related: { _tag: "Idle" },
  comments: { _tag: "Loading" },
  posts: [],
  labels: { _tag: "Loading" },
  labelOps: [],
  titleInput: "",
  commentInput: "",
  labelInput: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null
}

const IssuesDef = Html.component({
  name: "IssuesPage",
  model: Model,
  message: IssuesMessage,
  events: IssuesEvents
})

const IssuesPageNoDeps = IssuesDef.make({
  init: ($) => $.set(initial).run(FetchIssues.make({ req: 0, filter: "open" })),
  update: ($, msg) => {
    const step = $.combine(handle)
    const count = openCount(step.model)
    return count === null || count === step.model.reportedCount
      ? step
      : step.evolve({ reportedCount: count }).emit(IssuesEvents.CountedOpenIssues({ count }))
  },
  view: (h, model) => {
    const rows = shownRows(model)
    const list = () => {
      switch (model.list._tag) {
        case "Loading":
          return h.p.attr("role", "status").children(`loading ${model.filter} issues`)
        case "Failed":
          return h.p.attr("role", "alert").children(`list error: ${model.list.reason}`)
        case "Loaded":
          return rows === null || rows.length === 0
            ? h.p(`no ${model.filter} issues`)
            : h.ul.class("issues").children(rows.map((issue) =>
              h.li.key(String(issue.id)).class(issue.id === model.selected ? "selected" : "").children(
                h.button.attr("data-testid", "issue").attr("type", "button")
                  .attr("aria-pressed", issue.id === model.selected ? "true" : "false")
                  .on("click", IssuesMessage.ClickedIssue({ id: issue.id }))
                  .children(`#${issue.id} ${issue.title} (${assigneeText(issue.assignee)})`),
                " ",
                h.button.attr("data-testid", "row-assign").attr("type", "button")
                  .on("click", IssuesMessage.ClickedRowAssign({ id: issue.id }))
                  .children(`assign to ${model.user}`),
                model.filter === "open" && h.button.attr("data-testid", "row-close").attr("type", "button")
                  .on("click", IssuesMessage.ClickedRowClose({ id: issue.id }))
                  .children("close")
              )
            ))
      }
    }

    const error = (text: string | null) => text !== null && h.p.class("error").attr("role", "alert").children(text)

    const heading = () => {
      const id = model.selected
      const d = model.detail
      switch (d._tag) {
        case "Loading":
          return h.p.attr("role", "status").children(`loading #${id}`)
        case "Failed":
          return h.p.attr("role", "alert").children(`detail error: ${d.reason}`)
        case "NotFound":
          return h.p.attr("role", "alert").children(`detail error: issue #${id} not found`)
        case "Loaded":
          return h.div.children(h.h3(`#${d.issue.id} ${shownTitle(model, d.issue)}`), h.p(d.issue.body))
      }
    }

    const related = () => {
      if (model.detail._tag !== "Loaded") return null
      const r = model.related
      return h.div.attr("data-testid", "related").children(
        h.h4("Related help"),
        r._tag === "Idle" || r._tag === "Loading"
          ? h.p.attr("role", "status").children("finding related help")
          : r._tag === "Failed"
          ? h.p.attr("role", "alert").children(`related help failed: ${r.reason}`)
          : r.hits.length === 0
          ? h.p("no related help")
          : h.ul.children(r.hits.slice(0, 3).map((hit) =>
            h.li.key(String(hit.id)).children(
              h.button.attr("data-testid", "related-hit").attr("type", "button")
                .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
                .children(hit.name)
            )
          ))
      )
    }

    const comments = () => {
      const c = model.comments
      return h.div.attr("data-testid", "comments").children(
        h.h4("Comments"),
        c._tag === "Loading"
          ? h.p.attr("role", "status").children("loading comments")
          : c._tag === "Failed"
          ? h.p.attr("role", "alert").children(`comments error: ${c.reason}`)
          : null,
        h.ul.children(
          c._tag === "Loaded"
            ? c.rows.map((row, i) =>
              h.li.key(`c${i}`).attr("data-testid", "comment").children(`${row.author}: ${row.text}`)
            )
            : [],
          model.posts.map((p) =>
            h.li.key(`p${p.opId}`).attr("data-testid", "comment").class("sending")
              .children(`${p.author}: ${p.text} (sending…)`)
          )
        )
      )
    }

    const labels = () => {
      const l = model.labels
      const shown = shownLabels(model)
      return h.div.attr("data-testid", "labels").children(
        h.h4("Labels"),
        l._tag === "Loading"
          ? h.p.attr("role", "status").children("loading labels")
          : l._tag === "Failed"
          ? h.p.attr("role", "alert").children(`labels error: ${l.reason}`)
          : null,
        shown !== null && h.ul.class("labels").children(shown.map((label) =>
          h.li.key(label).children(
            h.span.attr("data-testid", "label").children(label),
            " ",
            h.button.attr("data-testid", "remove-label").attr("type", "button")
              .on("click", IssuesMessage.ClickedRemoveLabel({ label }))
              .children(`remove ${label}`)
          )
        ))
      )
    }

    const detail = () =>
      model.selected === null ? h.p("select an issue") : h.div.children(
        heading(),
        h.button.attr("data-testid", "retry").attr("type", "button")
          .on("click", IssuesMessage.ClickedRetry()).children("retry"),
        h.div.class("actions").children(
          h.button.attr("data-testid", "assign").attr("type", "button")
            .on("click", IssuesMessage.ClickedAssign()).children(`assign to ${model.user}`),
          error(model.assignError === null ? null : `assign error: ${model.assignError}`),
          h.form.on("submit", IssuesMessage.ClickedRename()).children(
            h.input.attr("data-testid", "title-input").attr("aria-label", "New title").value(model.titleInput)
              .on("input", ({ value }) => IssuesMessage.UpdatedTitle({ title: value })),
            h.button.attr("data-testid", "rename").attr("type", "submit").children("rename")
          ),
          error(model.renameError === null ? null : `rename error: ${model.renameError}`),
          h.button.attr("data-testid", "close").attr("type", "button")
            .on("click", IssuesMessage.ClickedClose()).children("close"),
          error(model.closeError === null ? null : `close error: ${model.closeError}`)
        ),
        related(),
        comments(),
        h.form.on("submit", IssuesMessage.ClickedPost()).children(
          h.input.attr("data-testid", "comment-input").attr("aria-label", "Comment").value(model.commentInput)
            .on("input", ({ value }) => IssuesMessage.UpdatedComment({ text: value })),
          h.button.attr("data-testid", "post").attr("type", "submit").children("post")
        ),
        error(model.postError === null ? null : `post error: ${model.postError}`),
        labels(),
        h.form.on("submit", IssuesMessage.ClickedAddLabel()).children(
          h.input.attr("data-testid", "label-input").attr("aria-label", "Label").value(model.labelInput)
            .on("input", ({ value }) => IssuesMessage.UpdatedLabel({ label: value })),
          h.button.attr("data-testid", "add-label").attr("type", "submit").children("add label")
        ),
        error(model.labelError === null ? null : `label error: ${model.labelError}`)
      )

    return h.section.class("page issues").children(
      h.div.class("toolbar").children(
        h.label.children(
          "Current user ",
          h.input.attr("data-testid", "user").value(model.user)
            .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
        ),
        h.div.attr("role", "group").attr("aria-label", "Filter").children(
          h.button.attr("data-testid", "filter-open").attr("type", "button")
            .attr("aria-pressed", model.filter === "open" ? "true" : "false")
            .on("click", IssuesMessage.ClickedFilter({ filter: "open" })).children("open"),
          h.button.attr("data-testid", "filter-closed").attr("type", "button")
            .attr("aria-pressed", model.filter === "closed" ? "true" : "false")
            .on("click", IssuesMessage.ClickedFilter({ filter: "closed" })).children("closed")
        )
      ),
      model.rowError !== null &&
        h.p.attr("data-testid", "row-error").attr("role", "alert").children(`row error: ${model.rowError}`),
      h.div.class("columns").children(
        h.div.attr("data-testid", "list").children(list()),
        h.div.attr("data-testid", "detail").children(detail())
      )
    )
  }
})

// One handler for every message; `update` adds the open-issue count after it.
const handle = IssuesDef.update(($, msg) => {
  const m = $.model
  switch (msg._tag) {
    case "UpdatedUser":
      return $.evolve({ user: msg.user })

    case "ClickedFilter": {
      if (msg.filter === m.filter) return $.evolve({})
      const req = m.listReq + 1
      return $.evolve({ filter: msg.filter, listReq: req, list: { _tag: "Loading" } })
        .run(FetchIssues.make({ req, filter: msg.filter }))
    }
    case "SucceededFetchIssues":
      return msg.req !== m.listReq ? $.evolve({}) : $.evolve({ list: { _tag: "Loaded", rows: msg.issues } })
    case "FailedFetchIssues":
      return msg.req !== m.listReq ? $.evolve({}) : $.evolve({ list: { _tag: "Failed", reason: msg.reason } })

    case "ClickedIssue": {
      if (msg.id === m.selected) return $.evolve({})
      const sel = m.sel + 1
      const req = m.detailReq + 1
      return $.evolve({
        selected: msg.id,
        sel,
        detailReq: req,
        detail: { _tag: "Loading" },
        related: { _tag: "Idle" },
        comments: { _tag: "Loading" },
        posts: [],
        labels: { _tag: "Loading" },
        labelOps: [],
        titleInput: "",
        commentInput: "",
        labelInput: "",
        assignError: null,
        renameError: null,
        closeError: null,
        postError: null,
        labelError: null
      }).run(
        FetchIssue.make({ req, id: msg.id }),
        FetchComments.make({ sel, id: msg.id }),
        FetchLabels.make({ sel, id: msg.id }),
        Command.interrupt(FindRelated)
      )
    }
    case "ClickedRetry": {
      if (m.selected === null) return $.evolve({})
      const req = m.detailReq + 1
      return $.evolve({ detailReq: req, detail: { _tag: "Loading" }, related: { _tag: "Idle" } })
        .run(FetchIssue.make({ req, id: m.selected }), Command.interrupt(FindRelated))
    }
    case "SucceededFetchIssue": {
      if (msg.req !== m.detailReq) return $.evolve({})
      if (msg.issue === null) return $.evolve({ detail: { _tag: "NotFound" } })
      const q = msg.issue.title
      return $.evolve({ detail: { _tag: "Loaded", issue: msg.issue }, related: { _tag: "Loading", q } })
        .run(FindRelated.make({ req: msg.req, q }))
    }
    case "FailedFetchIssue":
      return msg.req !== m.detailReq ? $.evolve({}) : $.evolve({ detail: { _tag: "Failed", reason: msg.reason } })

    case "SucceededFetchComments":
      return msg.sel !== m.sel ? $.evolve({}) : $.evolve({ comments: { _tag: "Loaded", rows: msg.comments } })
    case "FailedFetchComments":
      return msg.sel !== m.sel ? $.evolve({}) : $.evolve({ comments: { _tag: "Failed", reason: msg.reason } })
    case "SucceededFetchLabels":
      return msg.sel !== m.sel ? $.evolve({}) : $.evolve({ labels: { _tag: "Loaded", labels: msg.labels } })
    case "FailedFetchLabels":
      return msg.sel !== m.sel ? $.evolve({}) : $.evolve({ labels: { _tag: "Failed", reason: msg.reason } })

    case "SucceededFindRelated":
      return msg.req !== m.detailReq || m.related._tag !== "Loading"
        ? $.evolve({})
        : $.evolve({ related: { _tag: "Loaded", q: m.related.q, hits: msg.hits } })
    case "FailedFindRelated":
      return msg.req !== m.detailReq ? $.evolve({}) : $.evolve({ related: { _tag: "Failed", reason: msg.reason } })
    case "ClickedRelatedHit":
      return m.related._tag !== "Loaded"
        ? $.evolve({})
        : $.evolve({}).emit(IssuesEvents.OpenedRelatedHit({ q: m.related.q, hitId: msg.id }))

    case "ClickedAssign":
    case "ClickedRowAssign":
    case "ClickedRename":
    case "ClickedClose":
    case "ClickedRowClose": {
      const fromRow = msg._tag === "ClickedRowAssign" || msg._tag === "ClickedRowClose"
      const id = fromRow ? msg.id : m.selected
      if (id === null) return $.evolve({})
      const kind = msg._tag === "ClickedAssign" || msg._tag === "ClickedRowAssign"
        ? "assign" as const
        : msg._tag === "ClickedRename"
        ? "rename" as const
        : "close" as const
      const title = m.titleInput.trim()
      if (kind === "rename" && title === "") return $.evolve({})
      if (fromRow && kind === "close" && m.filter !== "open") return $.evolve({})
      const value = kind === "assign" ? m.user : kind === "rename" ? title : ""
      const opId = m.nextOp
      const op: PendingIssueOp = { opId, source: fromRow ? "row" : "detail", sel: m.sel, kind, id, value }
      const cleared = fromRow
        ? { rowError: null }
        : kind === "assign"
        ? { assignError: null }
        : kind === "rename"
        ? { renameError: null }
        : { closeError: null }
      return $.evolve({ nextOp: opId + 1, issueOps: [...m.issueOps, op], ...cleared })
        .run(RunIssueOp.make({ opId, kind, id, value }))
    }
    case "SucceededIssueOp": {
      const op = m.issueOps.find((o) => o.opId === msg.opId)
      if (op === undefined) return $.evolve({})
      const issueOps = m.issueOps.filter((o) => o.opId !== msg.opId)
      const value = msg.value ?? op.value
      // Fold the confirmed change into the server's rows, so it outlives its pending op.
      const list = m.list._tag === "Loaded"
        ? { _tag: "Loaded" as const, rows: applyIssueOp(m.list.rows, { ...op, value }, m.filter) }
        : m.list
      const detail = op.kind === "rename" && m.detail._tag === "Loaded" && m.detail.issue.id === op.id
        ? { _tag: "Loaded" as const, issue: { ...m.detail.issue, title: value } }
        : m.detail
      return $.evolve({ issueOps, list, detail })
    }
    case "FailedIssueOp": {
      const op = m.issueOps.find((o) => o.opId === msg.opId)
      if (op === undefined) return $.evolve({})
      const issueOps = m.issueOps.filter((o) => o.opId !== msg.opId)
      if (op.source === "row") return $.evolve({ issueOps, rowError: msg.reason })
      if (op.sel !== m.sel) return $.evolve({ issueOps })
      return $.evolve({
        issueOps,
        ...(op.kind === "assign"
          ? { assignError: msg.reason }
          : op.kind === "rename"
          ? { renameError: msg.reason }
          : { closeError: msg.reason })
      })
    }

    case "UpdatedTitle":
      return $.evolve({ titleInput: msg.title })

    case "UpdatedComment":
      return $.evolve({ commentInput: msg.text })
    case "ClickedPost": {
      const text = m.commentInput.trim()
      if (m.selected === null || text === "") return $.evolve({})
      const opId = m.nextOp
      return $.evolve({
        nextOp: opId + 1,
        posts: [...m.posts, { opId, author: m.user, text }],
        commentInput: "",
        postError: null
      }).run(PostComment.make({ opId, id: m.selected, author: m.user, text }))
    }
    case "SucceededPostComment": {
      if (!m.posts.some((p) => p.opId === msg.opId)) return $.evolve({})
      const posts = m.posts.filter((p) => p.opId !== msg.opId)
      const comments = m.comments._tag === "Loaded"
        ? { _tag: "Loaded" as const, rows: [...m.comments.rows, msg.comment] }
        : m.comments
      return $.evolve({ posts, comments })
    }
    case "FailedPostComment":
      return !m.posts.some((p) => p.opId === msg.opId)
        ? $.evolve({})
        : $.evolve({ posts: m.posts.filter((p) => p.opId !== msg.opId), postError: msg.reason })

    case "UpdatedLabel":
      return $.evolve({ labelInput: msg.label })
    case "ClickedAddLabel":
    case "ClickedRemoveLabel": {
      const shown = shownLabels(m)
      if (m.selected === null || shown === null) return $.evolve({})
      const add = msg._tag === "ClickedAddLabel"
      const label = add ? m.labelInput.trim() : msg.label
      if (label === "" || (add ? shown.includes(label) : !shown.includes(label))) return $.evolve({})
      const opId = m.nextOp
      const kind = add ? "add" as const : "remove" as const
      return $.evolve({
        nextOp: opId + 1,
        labelOps: [...m.labelOps, { opId, kind, label }],
        labelError: null,
        ...(add ? { labelInput: "" } : {})
      }).run(ChangeLabel.make({ opId, kind, id: m.selected, label }))
    }
    case "SucceededChangeLabel":
      return !m.labelOps.some((o) => o.opId === msg.opId)
        ? $.evolve({})
        : $.evolve({
          labelOps: m.labelOps.filter((o) => o.opId !== msg.opId),
          labels: { _tag: "Loaded", labels: msg.labels }
        })
    case "FailedChangeLabel":
      return !m.labelOps.some((o) => o.opId === msg.opId)
        ? $.evolve({})
        : $.evolve({ labelOps: m.labelOps.filter((o) => o.opId !== msg.opId), labelError: msg.reason })
  }
})

export const IssuesPage = IssuesPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      FetchIssues.layer,
      FetchIssue.layer,
      FetchComments.layer,
      FetchLabels.layer,
      FindRelated.layer,
      RunIssueOp.layer,
      PostComment.layer,
      ChangeLabel.layer
    ).pipe(Layer.provide(Api.layer))
  )
)
