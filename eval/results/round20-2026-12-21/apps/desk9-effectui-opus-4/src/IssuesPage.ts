import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Comment, Filter, Hit, Issue, IssueDetail, testId } from "./domain.ts"

export const IssuesPageMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  ClickedAssign: {},
  UpdatedTitleInput: { title: Schema.String },
  SubmittedRenameForm: {},
  ClickedClose: {},
  UpdatedCommentInput: { text: Schema.String },
  SubmittedCommentForm: {},
  UpdatedLabelInput: { label: Schema.String },
  SubmittedLabelForm: {},
  ClickedRemoveLabel: { label: Schema.String },
  ClickedRowAssign: { id: Schema.Number },
  ClickedRowClose: { id: Schema.Number },
  ClickedRelatedHit: { id: Schema.Number },
  SucceededFetchIssues: { filter: Filter, issues: Schema.Array(Issue) },
  FailedFetchIssues: { filter: Filter, message: Schema.String },
  SucceededFetchIssue: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { id: Schema.Number, message: Schema.String },
  SucceededFetchComments: { id: Schema.Number, comments: Schema.Array(Comment) },
  FailedFetchComments: { id: Schema.Number, message: Schema.String },
  SucceededFetchLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { id: Schema.Number, message: Schema.String },
  SucceededFindRelated: { id: Schema.Number, title: Schema.String, hits: Schema.Array(Hit) },
  FailedFindRelated: { id: Schema.Number, title: Schema.String, message: Schema.String },
  SucceededChangeIssue: { opId: Schema.Number, issue: Schema.Struct({ id: Schema.Number, assignee: Schema.optionalKey(Schema.String), title: Schema.optionalKey(Schema.String) }) },
  FailedChangeIssue: { opId: Schema.Number, message: Schema.String },
  SucceededAddComment: { opId: Schema.Number, comment: Comment },
  FailedAddComment: { opId: Schema.Number, message: Schema.String },
  SucceededChangeLabels: { opId: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedChangeLabels: { opId: Schema.Number, message: Schema.String }
})
type IssuesPageMessage = typeof IssuesPageMessage.Type

export const IssuesPageEvents = UiSchema.TaggedEnum({
  // The number of rows in the list of open issues, whenever it shows them and it changes.
  CountedOpenIssues: { count: Schema.Number },
  // A related-help hit, to open on the help page as a search for `query`.
  RequestedHelp: { query: Schema.String, id: Schema.Number }
})

const ChangeKind = Schema.Literals(["assign", "rename", "close"])
type ChangeKind = typeof ChangeKind.Type
const Source = Schema.Literals(["detail", "row"])

// An optimistic change to an issue, shown over the server's list until the server answers.
const IssueChange = Schema.Struct({
  opId: Schema.Number,
  issueId: Schema.Number,
  kind: ChangeKind,
  value: Schema.String,
  source: Source
})
type IssueChange = typeof IssueChange.Type

const PendingComment = Schema.Struct({
  opId: Schema.Number,
  issueId: Schema.Number,
  author: Schema.String,
  text: Schema.String
})

const LabelChange = Schema.Struct({
  opId: Schema.Number,
  issueId: Schema.Number,
  kind: Schema.Literals(["add", "remove"]),
  label: Schema.String
})
type LabelChange = typeof LabelChange.Type

// ---------------------------------------------------------------------------
// Commands

const reply = <A, B extends IssuesPageMessage, C extends IssuesPageMessage>(
  onSuccess: (a: A) => B,
  onFailure: (message: string) => C
) => (effect: Effect.Effect<A, string>) => Effect.match(effect, { onSuccess, onFailure })

// Loads replace an older load of the same kind still in the air.
class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { filter: Filter },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ filter }) =>
      api.fetchIssues(filter).pipe(reply(
        (issues) => IssuesPageMessage.SucceededFetchIssues({ filter, issues }),
        (message) => IssuesPageMessage.FailedFetchIssues({ filter, message })
      ))
  }))
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) =>
      api.fetchIssue(id).pipe(reply(
        (issue) => IssuesPageMessage.SucceededFetchIssue({ id, issue }),
        (message) => IssuesPageMessage.FailedFetchIssue({ id, message })
      ))
  }))
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) =>
      api.fetchComments(id).pipe(reply(
        (comments) => IssuesPageMessage.SucceededFetchComments({ id, comments }),
        (message) => IssuesPageMessage.FailedFetchComments({ id, message })
      ))
  }))
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id }) =>
      api.fetchLabels(id).pipe(reply(
        (labels) => IssuesPageMessage.SucceededFetchLabels({ id, labels }),
        (message) => IssuesPageMessage.FailedFetchLabels({ id, message })
      ))
  }))
}

class FindRelated extends Command.Service<FindRelated>()("issues/FindRelated", {
  args: { id: Schema.Number, title: Schema.String },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, title }) =>
      api.search(title).pipe(reply(
        (hits) => IssuesPageMessage.SucceededFindRelated({ id, title, hits }),
        (message) => IssuesPageMessage.FailedFindRelated({ id, title, message })
      ))
  }))
}

// Writes run side by side: each answer settles its own optimistic change.
class ChangeIssue extends Command.Service<ChangeIssue>()("issues/ChangeIssue", {
  args: { opId: Schema.Number, issueId: Schema.Number, kind: ChangeKind, value: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ issueId, kind, opId, value }) => {
      const request = kind === "assign"
        ? api.assign(issueId, value)
        : kind === "rename"
        ? api.renameIssue(issueId, value)
        : api.closeIssue(issueId)
      return request.pipe(reply(
        (issue: { readonly id: number; readonly assignee?: string; readonly title?: string }) =>
          IssuesPageMessage.SucceededChangeIssue({
            opId,
            issue: {
              id: issue.id,
              ...(typeof issue.assignee === "string" ? { assignee: issue.assignee } : {}),
              ...(typeof issue.title === "string" ? { title: issue.title } : {})
            }
          }),
        (message) => IssuesPageMessage.FailedChangeIssue({ opId, message })
      ))
    }
  }))
}

class AddComment extends Command.Service<AddComment>()("issues/AddComment", {
  args: { opId: Schema.Number, issueId: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ author, issueId, opId, text }) =>
      api.addComment(issueId, author, text).pipe(reply(
        (comment) => IssuesPageMessage.SucceededAddComment({ opId, comment }),
        (message) => IssuesPageMessage.FailedAddComment({ opId, message })
      ))
  }))
}

class ChangeLabels extends Command.Service<ChangeLabels>()("issues/ChangeLabels", {
  args: { opId: Schema.Number, issueId: Schema.Number, kind: Schema.Literals(["add", "remove"]), label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ issueId, kind, label, opId }) =>
      (kind === "add" ? api.addLabel(issueId, label) : api.removeLabel(issueId, label)).pipe(reply(
        (labels) => IssuesPageMessage.SucceededChangeLabels({ opId, labels }),
        (message) => IssuesPageMessage.FailedChangeLabels({ opId, message })
      ))
  }))
}

// ---------------------------------------------------------------------------
// Model

const ListState = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { issues: Schema.Array(Issue) },
  Failed: { message: Schema.String }
})

const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { issue: IssueDetail },
  Missing: {},
  Failed: { message: Schema.String }
})

const CommentsState = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { comments: Schema.Array(Comment) },
  Failed: { message: Schema.String }
})

const LabelsState = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { labels: Schema.Array(Schema.String) },
  Failed: { message: Schema.String }
})

const RelatedState = UiSchema.TaggedEnum({
  Idle: {},
  Loading: { title: Schema.String },
  Loaded: { title: Schema.String, hits: Schema.Array(Hit) },
  Failed: { title: Schema.String, message: Schema.String }
})

const DetailErrors = Schema.Struct({
  assign: Schema.NullOr(Schema.String),
  rename: Schema.NullOr(Schema.String),
  close: Schema.NullOr(Schema.String),
  post: Schema.NullOr(Schema.String),
  label: Schema.NullOr(Schema.String)
})
type DetailErrors = typeof DetailErrors.Type
const noErrors: DetailErrors = { assign: null, rename: null, close: null, post: null, label: null }

const IssuesPageModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: ListState,
  changes: Schema.Array(IssueChange),
  nextOpId: Schema.Number,
  rowError: Schema.NullOr(Schema.String),
  reportedCount: Schema.NullOr(Schema.Number),
  selected: Schema.NullOr(Schema.Number),
  detail: DetailState,
  comments: CommentsState,
  labels: LabelsState,
  related: RelatedState,
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  pendingComments: Schema.Array(PendingComment),
  labelChanges: Schema.Array(LabelChange),
  errors: DetailErrors
})
type IssuesPageModel = typeof IssuesPageModel.Type

// ---------------------------------------------------------------------------
// Derived values

const applyChanges = (
  issues: ReadonlyArray<Issue>,
  changes: ReadonlyArray<IssueChange>,
  filter: Filter
): ReadonlyArray<Issue> =>
  changes.reduce<ReadonlyArray<Issue>>((rows, change) => {
    switch (change.kind) {
      case "assign":
        return rows.map((row) => row.id === change.issueId ? { ...row, assignee: change.value } : row)
      case "rename":
        return rows.map((row) => row.id === change.issueId ? { ...row, title: change.value } : row)
      case "close":
        return filter === "open" ? rows.filter((row) => row.id !== change.issueId) : rows
    }
  }, issues)

const shownIssues = (model: IssuesPageModel): ReadonlyArray<Issue> | null =>
  model.list._tag === "Loaded" ? applyChanges(model.list.issues, model.changes, model.filter) : null

const shownTitle = (model: IssuesPageModel, issue: IssueDetail): string =>
  model.changes.reduce(
    (title, change) => change.kind === "rename" && change.issueId === issue.id ? change.value : title,
    issue.title
  )

const applyLabelChanges = (labels: ReadonlyArray<string>, changes: ReadonlyArray<LabelChange>, issueId: number) =>
  changes.reduce<ReadonlyArray<string>>(
    (shown, change) =>
      change.issueId !== issueId
        ? shown
        : change.kind === "add"
        ? shown.includes(change.label) ? shown : [...shown, change.label]
        : shown.filter((label) => label !== change.label),
    labels
  )

const shownLabels = (model: IssuesPageModel): ReadonlyArray<string> | null =>
  model.labels._tag === "Loaded" && model.selected !== null
    ? applyLabelChanges(model.labels.labels, model.labelChanges, model.selected)
    : null

// ---------------------------------------------------------------------------
// Update

const IssuesPageDef = Html.component({
  name: "IssuesPage",
  model: IssuesPageModel,
  message: IssuesPageMessage,
  events: IssuesPageEvents,
  restore: false
})

const selectIssue = (model: IssuesPageModel, id: number): IssuesPageModel => ({
  ...model,
  selected: id,
  detail: DetailState.Loading(),
  comments: CommentsState.Loading(),
  labels: LabelsState.Loading(),
  related: RelatedState.Idle(),
  titleInput: "",
  commentInput: "",
  labelInput: "",
  errors: noErrors
})

const startChange = IssuesPageDef.update(($, msg) => {
  const m = $.model
  let issueId: number
  let kind: ChangeKind
  let source: "detail" | "row"
  switch (msg._tag) {
    case "ClickedAssign":
    case "ClickedClose":
    case "SubmittedRenameForm":
      if (m.selected === null) return m
      issueId = m.selected
      source = "detail"
      kind = msg._tag === "ClickedAssign" ? "assign" : msg._tag === "ClickedClose" ? "close" : "rename"
      break
    case "ClickedRowAssign":
    case "ClickedRowClose":
      issueId = msg.id
      source = "row"
      kind = msg._tag === "ClickedRowAssign" ? "assign" : "close"
      break
    default:
      return m
  }
  const user = m.user.trim()
  const value = kind === "assign" ? user : kind === "rename" ? m.titleInput.trim() : ""
  if ((kind === "assign" || kind === "rename") && value === "") return m
  const opId = m.nextOpId
  const errors: DetailErrors = source === "detail" ? { ...m.errors, [kind]: null } : m.errors
  return $.evolve({
    changes: (changes) => [...changes, { opId, issueId, kind, value, source }],
    nextOpId: opId + 1,
    errors,
    rowError: (rowError) => source === "row" ? null : rowError
  }).run(ChangeIssue.make({ opId, issueId, kind, value }))
})

const handle = IssuesPageDef.update(($, msg) => {
  const m = $.model
  switch (msg._tag) {
    case "UpdatedUser":
      return $.evolve({ user: msg.user })
    case "ClickedFilter":
      return msg.filter === m.filter
        ? m
        : $.evolve({ filter: msg.filter, list: ListState.Loading() }).run(FetchIssues.make({ filter: msg.filter }))
    case "SucceededFetchIssues":
      return msg.filter === m.filter ? $.evolve({ list: ListState.Loaded({ issues: msg.issues }) }) : m
    case "FailedFetchIssues":
      return msg.filter === m.filter ? $.evolve({ list: ListState.Failed({ message: msg.message }) }) : m
    case "ClickedIssue":
      return msg.id === m.selected
        ? m
        : $.set(selectIssue(m, msg.id)).run(
          FetchIssue.make({ id: msg.id }),
          FetchComments.make({ id: msg.id }),
          FetchLabels.make({ id: msg.id })
        )
    case "ClickedRetry":
      return m.selected === null
        ? m
        : $.evolve({ detail: DetailState.Loading() }).run(FetchIssue.make({ id: m.selected }))
    case "SucceededFetchIssue": {
      if (msg.id !== m.selected) return m
      if (msg.issue === null) return $.evolve({ detail: DetailState.Missing() })
      const issue = msg.issue
      const next = $.evolve({ detail: DetailState.Loaded({ issue }) })
      // Related help follows the issue's title, searched once per title.
      const searched = m.related._tag === "Idle" ? null : m.related.title
      return searched === issue.title
        ? next
        : next.evolve({ related: RelatedState.Loading({ title: issue.title }) })
          .run(FindRelated.make({ id: issue.id, title: issue.title }))
    }
    case "FailedFetchIssue":
      return msg.id === m.selected ? $.evolve({ detail: DetailState.Failed({ message: msg.message }) }) : m
    case "SucceededFetchComments":
      return msg.id === m.selected ? $.evolve({ comments: CommentsState.Loaded({ comments: msg.comments }) }) : m
    case "FailedFetchComments":
      return msg.id === m.selected ? $.evolve({ comments: CommentsState.Failed({ message: msg.message }) }) : m
    case "SucceededFetchLabels":
      return msg.id === m.selected ? $.evolve({ labels: LabelsState.Loaded({ labels: msg.labels }) }) : m
    case "FailedFetchLabels":
      return msg.id === m.selected ? $.evolve({ labels: LabelsState.Failed({ message: msg.message }) }) : m
    case "SucceededFindRelated":
      return msg.id === m.selected && m.related._tag === "Loading" && m.related.title === msg.title
        ? $.evolve({ related: RelatedState.Loaded({ title: msg.title, hits: msg.hits }) })
        : m
    case "FailedFindRelated":
      return msg.id === m.selected && m.related._tag === "Loading" && m.related.title === msg.title
        ? $.evolve({ related: RelatedState.Failed({ title: msg.title, message: msg.message }) })
        : m
    case "ClickedRelatedHit":
      return m.related._tag === "Loaded"
        ? $.emit(IssuesPageEvents.RequestedHelp({ query: m.related.title, id: msg.id }))
        : m
    case "UpdatedTitleInput":
      return $.evolve({ titleInput: msg.title })
    case "ClickedAssign":
    case "ClickedClose":
    case "SubmittedRenameForm":
    case "ClickedRowAssign":
    case "ClickedRowClose":
      return $.combine(startChange)
    case "SucceededChangeIssue": {
      const change = m.changes.find((c) => c.opId === msg.opId)
      if (change === undefined) return m
      const changes = m.changes.filter((c) => c.opId !== msg.opId)
      const { issue } = msg
      const list = m.list._tag !== "Loaded" ? m.list : ListState.Loaded({
        issues: change.kind === "close"
          ? m.filter === "open" ? m.list.issues.filter((row) => row.id !== change.issueId) : m.list.issues
          : m.list.issues.map((row) =>
            row.id !== change.issueId
              ? row
              : change.kind === "assign"
              ? { ...row, assignee: issue.assignee ?? change.value }
              : { ...row, title: issue.title ?? change.value }
          )
      })
      const detail = change.kind === "rename" && m.detail._tag === "Loaded" && m.detail.issue.id === change.issueId
        ? DetailState.Loaded({ issue: { ...m.detail.issue, title: issue.title ?? change.value } })
        : m.detail
      return $.evolve({ changes, list, detail })
    }
    case "FailedChangeIssue": {
      const change = m.changes.find((c) => c.opId === msg.opId)
      if (change === undefined) return m
      const changes = m.changes.filter((c) => c.opId !== msg.opId)
      if (change.source === "row") {
        return $.evolve({ changes, rowError: `row error: ${msg.message}` })
      }
      if (change.issueId !== m.selected) return $.evolve({ changes })
      const text = change.kind === "assign" ? msg.message : `${change.kind} error: ${msg.message}`
      return $.evolve({ changes, errors: { ...m.errors, [change.kind]: text } })
    }
    case "UpdatedCommentInput":
      return $.evolve({ commentInput: msg.text })
    case "SubmittedCommentForm": {
      const text = m.commentInput.trim()
      const author = m.user.trim()
      if (m.selected === null || text === "" || author === "") return m
      const opId = m.nextOpId
      const issueId = m.selected
      return $.evolve({
        pendingComments: (pending) => [...pending, { opId, issueId, author, text }],
        nextOpId: opId + 1,
        commentInput: "",
        errors: { ...m.errors, post: null }
      }).run(AddComment.make({ opId, issueId, author, text }))
    }
    case "SucceededAddComment": {
      const pending = m.pendingComments.find((p) => p.opId === msg.opId)
      if (pending === undefined) return m
      const pendingComments = m.pendingComments.filter((p) => p.opId !== msg.opId)
      return $.evolve({
        pendingComments,
        comments: (state) =>
          state._tag === "Loaded" && pending.issueId === m.selected
            ? CommentsState.Loaded({ comments: [...state.comments, msg.comment] })
            : state
      })
    }
    case "FailedAddComment": {
      const pending = m.pendingComments.find((p) => p.opId === msg.opId)
      if (pending === undefined) return m
      const pendingComments = m.pendingComments.filter((p) => p.opId !== msg.opId)
      return pending.issueId === m.selected
        ? $.evolve({ pendingComments, errors: { ...m.errors, post: `post error: ${msg.message}` } })
        : $.evolve({ pendingComments })
    }
    case "UpdatedLabelInput":
      return $.evolve({ labelInput: msg.label })
    case "SubmittedLabelForm": {
      const label = m.labelInput.trim()
      const shown = shownLabels(m)
      if (m.selected === null || shown === null || label === "") return m
      if (shown.includes(label)) return m
      const opId = m.nextOpId
      const issueId = m.selected
      return $.evolve({
        labelChanges: (changes) => [...changes, { opId, issueId, kind: "add", label }],
        nextOpId: opId + 1,
        labelInput: "",
        errors: { ...m.errors, label: null }
      }).run(ChangeLabels.make({ opId, issueId, kind: "add", label }))
    }
    case "ClickedRemoveLabel": {
      const shown = shownLabels(m)
      if (m.selected === null || shown === null || !shown.includes(msg.label)) return m
      const opId = m.nextOpId
      const issueId = m.selected
      return $.evolve({
        labelChanges: (changes) => [...changes, { opId, issueId, kind: "remove", label: msg.label }],
        nextOpId: opId + 1,
        errors: { ...m.errors, label: null }
      }).run(ChangeLabels.make({ opId, issueId, kind: "remove", label: msg.label }))
    }
    case "SucceededChangeLabels": {
      const change = m.labelChanges.find((c) => c.opId === msg.opId)
      if (change === undefined) return m
      const labelChanges = m.labelChanges.filter((c) => c.opId !== msg.opId)
      return $.evolve({
        labelChanges,
        labels: (state) =>
          state._tag === "Loaded" && change.issueId === m.selected
            ? LabelsState.Loaded({ labels: msg.labels })
            : state
      })
    }
    case "FailedChangeLabels": {
      const change = m.labelChanges.find((c) => c.opId === msg.opId)
      if (change === undefined) return m
      const labelChanges = m.labelChanges.filter((c) => c.opId !== msg.opId)
      return change.issueId === m.selected
        ? $.evolve({ labelChanges, errors: { ...m.errors, label: `label error: ${msg.message}` } })
        : $.evolve({ labelChanges })
    }
  }
})

// After every update: tell the parent when the open list's row count changes.
const reportCount = IssuesPageDef.update(($) => {
  const m = $.model
  if (m.filter !== "open") return m
  const rows = shownIssues(m)
  if (rows === null || rows.length === m.reportedCount) return m
  return $.evolve({ reportedCount: rows.length }).emit(IssuesPageEvents.CountedOpenIssues({ count: rows.length }))
})

// ---------------------------------------------------------------------------
// View

const detailView = IssuesPageDef.fragment((h, model: IssuesPageModel, id: number) => {
  const heading = DetailState.match(model.detail, {
    Loading: () => h.p.attr("role", "status").children(`loading #${id}`),
    Loaded: ({ issue }) => h.div(h.h2(`#${issue.id} ${shownTitle(model, issue)}`), h.p(issue.body)),
    Missing: () => h.p.attr("role", "alert").children(`detail error: issue #${id} not found`),
    Failed: ({ message }) => h.p.attr("role", "alert").children(`detail error: ${message}`)
  })
  const errors = [model.errors.assign, model.errors.rename, model.errors.close, model.errors.post, model.errors.label]
    .filter((error): error is string => error !== null)
  const pending = model.pendingComments.filter((p) => p.issueId === id)
  const comments = CommentsState.match(model.comments, {
    Loading: () => [h.p.attr("role", "status").children("loading comments")],
    Loaded: ({ comments }) =>
      comments.length === 0 && pending.length === 0 ? [h.p("no comments")] : [h.ul(
        comments.map((c, i) => h.li.key(`c${i}`).attr(testId, "comment").children(`${c.author}: ${c.text}`)),
        pending.map((p) => h.li.key(`p${p.opId}`).attr(testId, "comment").children(`${p.author}: ${p.text} (sending…)`))
      )],
    Failed: ({ message }) => [h.p.attr("role", "alert").children(`comments error: ${message}`)]
  })
  const labels = shownLabels(model)
  return [
    heading,
    h.button.attrs({ type: "button", [testId]: "retry" }).on("click", IssuesPageMessage.ClickedRetry()).children("retry"),
    errors.length > 0 && h.div.attr("role", "alert").children(errors.map((error, i) => h.p.key(`e${i}`).children(error))),
    h.div.class("actions").children(
      h.button.attrs({ type: "button", [testId]: "assign" })
        .on("click", IssuesPageMessage.ClickedAssign()).children(`assign to ${model.user}`),
      h.button.attrs({ type: "button", [testId]: "close" })
        .on("click", IssuesPageMessage.ClickedClose()).children("close")
    ),
    h.form.attr("aria-label", "Rename").on("submit", IssuesPageMessage.SubmittedRenameForm()).children(
      h.input.attrs({ [testId]: "title-input", "aria-label": "New title" }).value(model.titleInput)
        .on("input", ({ value }) => IssuesPageMessage.UpdatedTitleInput({ title: value })),
      h.button.attrs({ type: "submit", [testId]: "rename" }).children("rename")
    ),
    h.section.attr("aria-label", "Labels").children(
      h.div.attr(testId, "labels").children(
        LabelsState.match(model.labels, {
          Loading: () => h.p.attr("role", "status").children("loading labels"),
          Loaded: () =>
            h.ul.class("labels").children((labels ?? []).map((label) =>
              h.li.key(label).children(
                h.span.attr(testId, "label").children(label),
                " ",
                h.button.attrs({ type: "button", [testId]: "remove-label" })
                  .on("click", IssuesPageMessage.ClickedRemoveLabel({ label })).children(`remove ${label}`)
              )
            )),
          Failed: ({ message }) => h.p.attr("role", "alert").children(`labels error: ${message}`)
        })
      ),
      h.form.attr("aria-label", "Add a label").on("submit", IssuesPageMessage.SubmittedLabelForm()).children(
        h.input.attrs({ [testId]: "label-input", "aria-label": "Label" }).value(model.labelInput)
          .on("input", ({ value }) => IssuesPageMessage.UpdatedLabelInput({ label: value })),
        h.button.attrs({ type: "submit", [testId]: "add-label" }).children("add label")
      )
    ),
    h.section.attr("aria-label", "Comments").children(
      h.div.attr(testId, "comments").children(comments),
      h.form.attr("aria-label", "Post a comment").on("submit", IssuesPageMessage.SubmittedCommentForm()).children(
        h.input.attrs({ [testId]: "comment-input", "aria-label": "Comment" }).value(model.commentInput)
          .on("input", ({ value }) => IssuesPageMessage.UpdatedCommentInput({ text: value })),
        h.button.attrs({ type: "submit", [testId]: "post" }).children("post")
      )
    ),
    model.detail._tag === "Loaded" && h.section.attrs({ [testId]: "related", "aria-label": "Related help" }).children(
      RelatedState.match(model.related, {
        Idle: () => h.p("finding related help"),
        Loading: () => h.p.attr("role", "status").children("finding related help"),
        Loaded: ({ hits }) =>
          hits.length === 0
            ? h.p("no related help")
            : h.ul(hits.slice(0, 3).map((hit) =>
              h.li.key(String(hit.id)).children(
                h.button.attrs({ type: "button", [testId]: "related-hit" })
                  .on("click", IssuesPageMessage.ClickedRelatedHit({ id: hit.id })).children(hit.name)
              )
            )),
        Failed: ({ message }) => h.p.attr("role", "alert").children(`related help failed: ${message}`)
      })
    )
  ]
})

const listView = IssuesPageDef.fragment((h, model: IssuesPageModel) =>
  ListState.match(model.list, {
    Loading: () => h.p.attr("role", "status").children(`loading ${model.filter} issues`),
    Failed: ({ message }) => h.p.attr("role", "alert").children(`list error: ${message}`),
    Loaded: () => {
      const rows = shownIssues(model) ?? []
      return rows.length === 0 ? h.p(`no ${model.filter} issues`) : h.ul(rows.map((issue) =>
        h.li.key(String(issue.id)).class("row", issue.id === model.selected && "selected").children(
          h.span.attrs({
            [testId]: "issue",
            role: "button",
            tabindex: "0",
            "aria-current": issue.id === model.selected ? "true" : undefined
          })
            .on("click", IssuesPageMessage.ClickedIssue({ id: issue.id }))
            .on("keydown", ({ key }) =>
              key === "Enter" || key === " " ? IssuesPageMessage.ClickedIssue({ id: issue.id }) : undefined, {
              preventDefault: true
            })
            .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
          " ",
          h.button.attrs({ type: "button", [testId]: "row-assign" })
            .on("click", IssuesPageMessage.ClickedRowAssign({ id: issue.id })).children(`assign to ${model.user}`),
          model.filter === "open" && h.button.attrs({ type: "button", [testId]: "row-close" })
            .on("click", IssuesPageMessage.ClickedRowClose({ id: issue.id })).children("close")
        )
      ))
    }
  })
)

export const IssuesPageNoDeps = IssuesPageDef.make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      list: ListState.Loading(),
      changes: [],
      nextOpId: 0,
      rowError: null,
      reportedCount: null,
      selected: null,
      detail: DetailState.Loading(),
      comments: CommentsState.Loading(),
      labels: LabelsState.Loading(),
      related: RelatedState.Idle(),
      titleInput: "",
      commentInput: "",
      labelInput: "",
      pendingComments: [],
      labelChanges: [],
      errors: noErrors
    }).run(FetchIssues.make({ filter: "open" })),
  update: ($) => $.combine(handle, reportCount),
  view: (h, model) =>
    h.div.class("issues").children(
      h.div.class("toolbar").children(
        h.label(
          "Current user ",
          h.input.attr(testId, "user").value(model.user)
            .on("input", ({ value }) => IssuesPageMessage.UpdatedUser({ user: value }))
        ),
        h.div.attrs({ role: "group", "aria-label": "Filter" }).children(
          h.button.attrs({ type: "button", [testId]: "filter-open", "aria-pressed": `${model.filter === "open"}` })
            .on("click", IssuesPageMessage.ClickedFilter({ filter: "open" })).children("open"),
          h.button.attrs({ type: "button", [testId]: "filter-closed", "aria-pressed": `${model.filter === "closed"}` })
            .on("click", IssuesPageMessage.ClickedFilter({ filter: "closed" })).children("closed")
        )
      ),
      h.div.attrs({ [testId]: "list", "aria-label": "Issues" }).children(listView(h, model)),
      model.rowError !== null && h.p.attrs({ [testId]: "row-error", role: "alert" }).children(model.rowError),
      h.div.attrs({ [testId]: "detail", "aria-label": "Issue" }).children(
        model.selected === null ? h.p("select an issue") : detailView(h, model, model.selected)
      )
    )
})

export const IssuesPage = IssuesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(
    FetchIssues.layer,
    FetchIssue.layer,
    FetchComments.layer,
    FetchLabels.layer,
    FindRelated.layer,
    ChangeIssue.layer,
    AddComment.layer,
    ChangeLabels.layer
  ))
)
