// The issues page: the issue list for a filter, the selected issue's detail,
// and optimistic assign, rename, close, comments and labels.
//
// Fetched data is kept as the server last answered it ("base"), and every
// write in flight is kept as an op laid over that base. The screen shows the
// base with the ops applied, so a write shows at once, a declined write just
// drops its op (the screen goes back to what it was), and several writes in
// flight at once never undo each other.
import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Comment, Filter, Hit, Issue, IssueDetail } from "./Api.ts"

const maxRelatedHits = 3

export const IssuesPageMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilterOpen: {},
  ClickedFilterClosed: {},
  SucceededFetchIssues: { filter: Filter, issues: Schema.Array(Issue) },
  FailedFetchIssues: { filter: Filter, reason: Schema.String },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededFetchIssue: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { id: Schema.Number, reason: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  SucceededAssignIssue: { opId: Schema.Number, id: Schema.Number, assignee: Schema.String },
  FailedAssignIssue: { opId: Schema.Number, id: Schema.Number, reason: Schema.String },
  UpdatedTitleInput: { title: Schema.String },
  SubmittedRenameForm: {},
  SucceededRenameIssue: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedRenameIssue: { opId: Schema.Number, id: Schema.Number, reason: Schema.String },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededCloseIssue: { opId: Schema.Number, id: Schema.Number },
  FailedCloseIssue: { opId: Schema.Number, id: Schema.Number, reason: Schema.String },
  SucceededFetchComments: { id: Schema.Number, comments: Schema.Array(Comment) },
  FailedFetchComments: { id: Schema.Number, reason: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  SubmittedCommentForm: {},
  SucceededAddComment: { opId: Schema.Number, id: Schema.Number, comment: Comment },
  FailedAddComment: { opId: Schema.Number, id: Schema.Number, reason: Schema.String },
  SucceededFetchLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  SubmittedLabelForm: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededChangeLabels: { opId: Schema.Number, id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedChangeLabels: { opId: Schema.Number, id: Schema.Number, reason: Schema.String },
  SucceededFindRelated: { id: Schema.Number, hits: Schema.Array(Hit) },
  FailedFindRelated: { id: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { query: Schema.String, hitId: Schema.Number }
})
type IssuesPageMessage = typeof IssuesPageMessage.Type
const M = IssuesPageMessage

export const IssuesPageEvents = UiSchema.TaggedEnum({
  // The number of rows the open-issue list shows, whenever it changes.
  CountedOpenIssues: { count: Schema.Number },
  RequestedRelatedHelp: { query: Schema.String, hitId: Schema.Number }
})

// ---------------------------------------------------------------------------
// Commands. Loads are `switch`: a newer load interrupts an older one, so a
// slow answer never replaces a newer one. Writes run concurrently, each
// carrying its op id.

class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { filter: Filter },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ filter }) =>
      api.fetchIssues(filter).pipe(Effect.match({
        onSuccess: (issues) => M.SucceededFetchIssues({ filter, issues }),
        onFailure: ({ reason }) => M.FailedFetchIssues({ filter, reason })
      }))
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
      api.fetchIssue(id).pipe(Effect.match({
        onSuccess: (issue) => M.SucceededFetchIssue({ id, issue }),
        onFailure: ({ reason }) => M.FailedFetchIssue({ id, reason })
      }))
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
      api.fetchComments(id).pipe(Effect.match({
        onSuccess: (comments) => M.SucceededFetchComments({ id, comments }),
        onFailure: ({ reason }) => M.FailedFetchComments({ id, reason })
      }))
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
      api.fetchLabels(id).pipe(Effect.match({
        onSuccess: (labels) => M.SucceededFetchLabels({ id, labels }),
        onFailure: ({ reason }) => M.FailedFetchLabels({ id, reason })
      }))
  }))
}

class FindRelated extends Command.Service<FindRelated>()("issues/FindRelated", {
  args: { id: Schema.Number, q: Schema.String },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, q }) =>
      api.search(q).pipe(Effect.match({
        onSuccess: (hits) => M.SucceededFindRelated({ id, hits }),
        onFailure: ({ reason }) => M.FailedFindRelated({ id, reason })
      }))
  }))
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { opId: Schema.Number, id: Schema.Number, user: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, opId, user }) =>
      api.assign(id, user).pipe(Effect.match({
        onSuccess: (answer) => M.SucceededAssignIssue({ opId, id, assignee: answer.assignee }),
        onFailure: ({ reason }) => M.FailedAssignIssue({ opId, id, reason })
      }))
  }))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, opId, title }) =>
      api.renameIssue(id, title).pipe(Effect.match({
        onSuccess: (answer) => M.SucceededRenameIssue({ opId, id, title: answer.title }),
        onFailure: ({ reason }) => M.FailedRenameIssue({ opId, id, reason })
      }))
  }))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ id, opId }) =>
      api.closeIssue(id).pipe(Effect.match({
        onSuccess: () => M.SucceededCloseIssue({ opId, id }),
        onFailure: ({ reason }) => M.FailedCloseIssue({ opId, id, reason })
      }))
  }))
}

class AddComment extends Command.Service<AddComment>()("issues/AddComment", {
  args: { opId: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ author, id, opId, text }) =>
      api.addComment(id, author, text).pipe(Effect.match({
        onSuccess: (comment) => M.SucceededAddComment({ opId, id, comment }),
        onFailure: ({ reason }) => M.FailedAddComment({ opId, id, reason })
      }))
  }))
}

const LabelChange = Schema.Literals(["add", "remove"])

class ChangeLabels extends Command.Service<ChangeLabels>()("issues/ChangeLabels", {
  args: { opId: Schema.Number, id: Schema.Number, change: LabelChange, label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ change, id, label, opId }) =>
      (change === "add" ? api.addLabel(id, label) : api.removeLabel(id, label)).pipe(Effect.match({
        onSuccess: (labels) => M.SucceededChangeLabels({ opId, id, labels }),
        onFailure: ({ reason }) => M.FailedChangeLabels({ opId, id, reason })
      }))
  }))
}

// ---------------------------------------------------------------------------
// Model

const Origin = Schema.Literals(["detail", "row"])

// A write to an issue in flight. `value` is the assignee or the title.
const IssueOp = Schema.Struct({
  opId: Schema.Number,
  id: Schema.Number,
  kind: Schema.Literals(["assign", "rename", "close"]),
  value: Schema.String,
  origin: Origin
})
type IssueOp = typeof IssueOp.Type

const ListState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { issues: Schema.Array(Issue) }
})
type ListState = typeof ListState.Type

const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Missing: {},
  Failed: { reason: Schema.String },
  Loaded: { issue: IssueDetail }
})

const CommentsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { comments: Schema.Array(Comment) }
})

const LabelsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { labels: Schema.Array(Schema.String) }
})

const RelatedState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { hits: Schema.Array(Hit) }
})

const PendingPost = Schema.Struct({
  opId: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  sent: Schema.Boolean
})

const LabelOp = Schema.Struct({ opId: Schema.Number, change: LabelChange, label: Schema.String })
type LabelOp = typeof LabelOp.Type

// Everything about the selected issue. Selecting another issue replaces it
// whole, so its inputs, loads and errors start over.
const Selection = Schema.Struct({
  id: Schema.Number,
  detail: DetailState,
  // The title the related search was made for.
  related: Schema.NullOr(Schema.Struct({ query: Schema.String, state: RelatedState })),
  comments: CommentsState,
  posts: Schema.Array(PendingPost),
  labels: LabelsState,
  labelOps: Schema.Array(LabelOp),
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String)
})
type Selection = typeof Selection.Type

const IssuesPageModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: ListState,
  ops: Schema.Array(IssueOp),
  // Per `<kind>:<id>`, the newest op the server has confirmed, so an older
  // answer that arrives late never overwrites a newer one.
  confirmed: Schema.Record(Schema.String, Schema.Number),
  nextOpId: Schema.Number,
  selection: Schema.NullOr(Selection),
  rowError: Schema.NullOr(Schema.String),
  reportedCount: Schema.NullOr(Schema.Number)
})
type IssuesPageModel = typeof IssuesPageModel.Type

const freshSelection = (id: number): Selection => ({
  id,
  detail: DetailState.Loading(),
  related: null,
  comments: CommentsState.Loading(),
  posts: [],
  labels: LabelsState.Loading(),
  labelOps: [],
  titleInput: "",
  commentInput: "",
  labelInput: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null
})

// ---------------------------------------------------------------------------
// Derived values

/** The issue as it shows: the base with its pending assigns and renames. */
const applyOps = (issue: Issue, ops: ReadonlyArray<IssueOp>): Issue =>
  ops.reduce<Issue>((acc, op) =>
    op.id !== issue.id
      ? acc
      : op.kind === "assign"
      ? { ...acc, assignee: op.value }
      : op.kind === "rename"
      ? { ...acc, title: op.value }
      : acc, issue)

const isClosing = (ops: ReadonlyArray<IssueOp>, id: number) => ops.some((op) => op.kind === "close" && op.id === id)

/** The rows the list shows, or `null` when it shows no rows. */
const visibleRows = (model: IssuesPageModel): ReadonlyArray<Issue> | null => {
  if (model.list._tag !== "Loaded") return null
  const rows = model.list.issues.map((issue) => applyOps(issue, model.ops))
  return model.filter === "open" ? rows.filter((issue) => !isClosing(model.ops, issue.id)) : rows
}

const openCount = (model: IssuesPageModel): number | null =>
  model.filter === "open" ? visibleRows(model)?.length ?? null : null

const shownTitle = (model: IssuesPageModel, detail: IssueDetail): string =>
  model.ops.reduce((title, op) => (op.kind === "rename" && op.id === detail.id ? op.value : title), detail.title)

const applyLabelOps = (labels: ReadonlyArray<string>, ops: ReadonlyArray<LabelOp>): ReadonlyArray<string> =>
  ops.reduce<ReadonlyArray<string>>(
    (acc, op) =>
      op.change === "add"
        ? acc.includes(op.label) ? acc : [...acc, op.label]
        : acc.filter((label) => label !== op.label),
    labels
  )

const shownLabels = (selection: Selection): ReadonlyArray<string> | null =>
  selection.labels._tag === "Loaded" ? applyLabelOps(selection.labels.labels, selection.labelOps) : null

// ---------------------------------------------------------------------------
// Model helpers

const withSelection = (
  model: IssuesPageModel,
  id: number,
  f: (selection: Selection) => Selection
): IssuesPageModel =>
  model.selection === null || model.selection.id !== id ? model : { ...model, selection: f(model.selection) }

const mapBaseIssue = (model: IssuesPageModel, id: number, f: (issue: Issue) => Issue): IssuesPageModel =>
  model.list._tag !== "Loaded"
    ? model
    : { ...model, list: ListState.Loaded({ issues: model.list.issues.map((issue) => issue.id === id ? f(issue) : issue) }) }

const dropOp = (model: IssuesPageModel, opId: number): IssuesPageModel => ({
  ...model,
  ops: model.ops.filter((op) => op.opId !== opId)
})

const hasOp = (model: IssuesPageModel, opId: number) => model.ops.some((op) => op.opId === opId)

const opOrigin = (model: IssuesPageModel, opId: number) => model.ops.find((op) => op.opId === opId)?.origin

/** Records a confirmed op; `false` when a newer op of that kind was already confirmed. */
const confirm = (model: IssuesPageModel, key: string, opId: number): IssuesPageModel | null => {
  const last = model.confirmed[key]
  if (last !== undefined && last > opId) return null
  return { ...model, confirmed: { ...model.confirmed, [key]: opId } }
}

const addOp = (model: IssuesPageModel, op: Omit<IssueOp, "opId">): [IssuesPageModel, number] => {
  const opId = model.nextOpId
  return [{ ...model, ops: [...model.ops, { ...op, opId }], nextOpId: opId + 1 }, opId]
}

// ---------------------------------------------------------------------------
// Component

const IssuesPageDef = Html.component({
  name: "IssuesPage",
  model: IssuesPageModel,
  message: IssuesPageMessage,
  events: IssuesPageEvents
})

const handle = IssuesPageDef.update(($, message: IssuesPageMessage) => {
  const model = $.model
  const sel = model.selection
  switch (message._tag) {
    case "UpdatedUser":
      return $.evolve({ user: message.user })

    case "ClickedFilterOpen":
    case "ClickedFilterClosed": {
      const filter = message._tag === "ClickedFilterOpen" ? "open" as const : "closed" as const
      if (filter === model.filter && model.list._tag !== "Failed") return model
      return $.evolve({ filter, list: ListState.Loading() }).run(FetchIssues.make({ filter }))
    }
    case "SucceededFetchIssues":
      return message.filter !== model.filter
        ? model
        : $.evolve({ list: ListState.Loaded({ issues: message.issues }) })
    case "FailedFetchIssues":
      return message.filter !== model.filter
        ? model
        : $.evolve({ list: ListState.Failed({ reason: message.reason }) })

    case "ClickedIssue": {
      const id = message.id
      if (sel !== null && sel.id === id) return model
      return $.evolve({ selection: freshSelection(id) }).run(
        FetchIssue.make({ id }),
        FetchComments.make({ id }),
        FetchLabels.make({ id })
      )
    }
    case "ClickedRetry":
      return sel === null
        ? model
        : $.set(withSelection(model, sel.id, (s) => ({ ...s, detail: DetailState.Loading() })))
          .run(FetchIssue.make({ id: sel.id }))
    case "SucceededFetchIssue": {
      const { id, issue } = message
      if (sel === null || sel.id !== id) return model
      if (issue === null) {
        return $.set(withSelection(model, id, (s) => ({ ...s, detail: DetailState.Missing() })))
      }
      const keepRelated = sel.related !== null && sel.related.query === issue.title && sel.related.state._tag !== "Failed"
      const next = withSelection(model, id, (s) => ({
        ...s,
        detail: DetailState.Loaded({ issue }),
        related: keepRelated ? s.related : { query: issue.title, state: RelatedState.Loading() }
      }))
      return keepRelated ? $.set(next) : $.set(next).run(FindRelated.make({ id, q: issue.title }))
    }
    case "FailedFetchIssue":
      return $.set(withSelection(model, message.id, (s) => ({ ...s, detail: DetailState.Failed({ reason: message.reason }) })))

    // Assign
    case "ClickedAssign":
    case "ClickedRowAssign": {
      const origin = message._tag === "ClickedAssign" ? "detail" as const : "row" as const
      const id = message._tag === "ClickedRowAssign" ? message.id : sel?.id
      const user = model.user.trim()
      if (id === undefined || user === "") return model
      const [next, opId] = addOp(model, { id, kind: "assign", value: user, origin })
      const cleared = origin === "row"
        ? { ...next, rowError: null }
        : withSelection(next, id, (s) => ({ ...s, assignError: null }))
      return $.set(cleared).run(AssignIssue.make({ opId, id, user }))
    }
    case "SucceededAssignIssue": {
      const { assignee, id, opId } = message
      if (!hasOp(model, opId)) return model
      const dropped = dropOp(model, opId)
      const confirmed = confirm(dropped, `assign:${id}`, opId)
      return $.set(confirmed === null ? dropped : mapBaseIssue(confirmed, id, (issue) => ({ ...issue, assignee })))
    }
    case "FailedAssignIssue": {
      const { id, opId, reason } = message
      const origin = opOrigin(model, opId)
      if (origin === undefined) return model
      const dropped = dropOp(model, opId)
      return $.set(
        origin === "row"
          ? { ...dropped, rowError: reason }
          : withSelection(dropped, id, (s) => ({ ...s, assignError: `assign error: ${reason}` }))
      )
    }

    // Rename
    case "UpdatedTitleInput":
      return sel === null ? model : $.set(withSelection(model, sel.id, (s) => ({ ...s, titleInput: message.title })))
    case "SubmittedRenameForm": {
      if (sel === null) return model
      const title = sel.titleInput.trim()
      if (title === "") return model
      const id = sel.id
      const [next, opId] = addOp(model, { id, kind: "rename", value: title, origin: "detail" })
      return $.set(withSelection(next, id, (s) => ({ ...s, renameError: null })))
        .run(RenameIssue.make({ opId, id, title }))
    }
    case "SucceededRenameIssue": {
      const { id, opId, title } = message
      if (!hasOp(model, opId)) return model
      const dropped = dropOp(model, opId)
      const confirmed = confirm(dropped, `rename:${id}`, opId)
      if (confirmed === null) return $.set(dropped)
      const renamed = withSelection(
        mapBaseIssue(confirmed, id, (issue) => ({ ...issue, title })),
        id,
        (s) => s.detail._tag === "Loaded" ? { ...s, detail: DetailState.Loaded({ issue: { ...s.detail.issue, title } }) } : s
      )
      return $.set(renamed)
    }
    case "FailedRenameIssue": {
      const { id, opId, reason } = message
      if (!hasOp(model, opId)) return model
      return $.set(withSelection(dropOp(model, opId), id, (s) => ({ ...s, renameError: `rename error: ${reason}` })))
    }

    // Close
    case "ClickedClose":
    case "ClickedRowClose": {
      const origin = message._tag === "ClickedClose" ? "detail" as const : "row" as const
      const id = message._tag === "ClickedRowClose" ? message.id : sel?.id
      if (id === undefined || isClosing(model.ops, id)) return model
      const [next, opId] = addOp(model, { id, kind: "close", value: "", origin })
      const cleared = origin === "row"
        ? { ...next, rowError: null }
        : withSelection(next, id, (s) => ({ ...s, closeError: null }))
      return $.set(cleared).run(CloseIssue.make({ opId, id }))
    }
    case "SucceededCloseIssue": {
      const { id, opId } = message
      if (!hasOp(model, opId)) return model
      const dropped = dropOp(model, opId)
      return $.set(
        dropped.filter === "open" && dropped.list._tag === "Loaded"
          ? { ...dropped, list: ListState.Loaded({ issues: dropped.list.issues.filter((issue) => issue.id !== id) }) }
          : dropped
      )
    }
    case "FailedCloseIssue": {
      const { id, opId, reason } = message
      const origin = opOrigin(model, opId)
      if (origin === undefined) return model
      const dropped = dropOp(model, opId)
      return $.set(
        origin === "row"
          ? { ...dropped, rowError: reason }
          : withSelection(dropped, id, (s) => ({ ...s, closeError: `close error: ${reason}` }))
      )
    }

    // Comments
    case "SucceededFetchComments":
      return $.set(withSelection(model, message.id, (s) => ({ ...s, comments: CommentsState.Loaded({ comments: message.comments }) })))
    case "FailedFetchComments":
      return $.set(withSelection(model, message.id, (s) => ({ ...s, comments: CommentsState.Failed({ reason: message.reason }) })))
    case "UpdatedCommentInput":
      return sel === null ? model : $.set(withSelection(model, sel.id, (s) => ({ ...s, commentInput: message.text })))
    case "SubmittedCommentForm": {
      if (sel === null) return model
      const text = sel.commentInput.trim()
      const author = model.user.trim()
      if (text === "" || author === "") return model
      const opId = model.nextOpId
      const id = sel.id
      return $.set({
        ...withSelection(model, id, (s) => ({
          ...s,
          posts: [...s.posts, { opId, author, text, sent: false }],
          commentInput: "",
          postError: null
        })),
        nextOpId: opId + 1
      }).run(AddComment.make({ opId, id, author, text }))
    }
    case "SucceededAddComment": {
      const { comment, id, opId } = message
      return $.set(withSelection(model, id, (s) => ({
        ...s,
        posts: s.posts.map((post) => post.opId === opId ? { ...post, ...comment, sent: true } : post)
      })))
    }
    case "FailedAddComment": {
      const { id, opId, reason } = message
      if (sel === null || sel.id !== id || !sel.posts.some((post) => post.opId === opId)) return model
      return $.set(withSelection(model, id, (s) => ({
        ...s,
        posts: s.posts.filter((post) => post.opId !== opId),
        postError: `post error: ${reason}`
      })))
    }

    // Labels
    case "SucceededFetchLabels":
      return $.set(withSelection(model, message.id, (s) => ({ ...s, labels: LabelsState.Loaded({ labels: message.labels }) })))
    case "FailedFetchLabels":
      return $.set(withSelection(model, message.id, (s) => ({ ...s, labels: LabelsState.Failed({ reason: message.reason }) })))
    case "UpdatedLabelInput":
      return sel === null ? model : $.set(withSelection(model, sel.id, (s) => ({ ...s, labelInput: message.label })))
    case "SubmittedLabelForm": {
      if (sel === null) return model
      const label = sel.labelInput.trim()
      if (label === "") return model
      const shown = shownLabels(sel) ?? applyLabelOps([], sel.labelOps)
      if (shown.includes(label)) return model
      const opId = model.nextOpId
      const id = sel.id
      return $.set({
        ...withSelection(model, id, (s) => ({
          ...s,
          labelOps: [...s.labelOps, { opId, change: "add", label }],
          labelInput: "",
          labelError: null
        })),
        nextOpId: opId + 1
      }).run(ChangeLabels.make({ opId, id, change: "add", label }))
    }
    case "ClickedRemoveLabel": {
      if (sel === null) return model
      const label = message.label
      if (!(shownLabels(sel) ?? []).includes(label)) return model
      const opId = model.nextOpId
      const id = sel.id
      return $.set({
        ...withSelection(model, id, (s) => ({
          ...s,
          labelOps: [...s.labelOps, { opId, change: "remove", label }],
          labelError: null
        })),
        nextOpId: opId + 1
      }).run(ChangeLabels.make({ opId, id, change: "remove", label }))
    }
    case "SucceededChangeLabels": {
      const { id, labels, opId } = message
      if (sel === null || sel.id !== id || !sel.labelOps.some((op) => op.opId === opId)) return model
      // The answer is the whole list after this change, so it becomes the
      // base; changes still in flight stay laid over it.
      return $.set(withSelection(model, id, (s) => ({
        ...s,
        labels: LabelsState.Loaded({ labels }),
        labelOps: s.labelOps.filter((op) => op.opId !== opId)
      })))
    }
    case "FailedChangeLabels": {
      const { id, opId, reason } = message
      if (sel === null || sel.id !== id || !sel.labelOps.some((op) => op.opId === opId)) return model
      return $.set(withSelection(model, id, (s) => ({
        ...s,
        labelOps: s.labelOps.filter((op) => op.opId !== opId),
        labelError: `label error: ${reason}`
      })))
    }

    // Related help
    case "SucceededFindRelated":
      return $.set(withSelection(model, message.id, (s) =>
        s.related === null
          ? s
          : { ...s, related: { query: s.related.query, state: RelatedState.Loaded({ hits: message.hits }) } }))
    case "FailedFindRelated":
      return $.set(withSelection(model, message.id, (s) =>
        s.related === null
          ? s
          : { ...s, related: { query: s.related.query, state: RelatedState.Failed({ reason: message.reason }) } }))
    case "ClickedRelatedHit":
      return $.emit(IssuesPageEvents.RequestedRelatedHelp({ query: message.query, hitId: message.hitId }))
  }
})

// After every update: tell the parent when the open-issue count changed.
const reportCount = IssuesPageDef.update(($) => {
  const count = openCount($.model)
  return count === null || count === $.model.reportedCount
    ? $.model
    : $.evolve({ reportedCount: count }).emit(IssuesPageEvents.CountedOpenIssues({ count }))
})

const detailView = IssuesPageDef.fragment((h, model: IssuesPageModel, sel: Selection) => {
  const id = sel.id
  const labels = shownLabels(sel)
  const errors = [sel.assignError, sel.renameError, sel.closeError, sel.postError, sel.labelError]
    .filter((error): error is string => error !== null)
  return h.div.children(
    h.div.class("detail-head").children(
      DetailState.match(sel.detail, {
        Loading: () => h.p.attr("role", "status").children(`loading #${id}`),
        Missing: () => h.p.attr("role", "alert").children(`detail error: issue #${id} not found`),
        Failed: ({ reason }) => h.p.attr("role", "alert").children(`detail error: ${reason}`),
        Loaded: ({ issue }) =>
          h.div(
            h.h3.attr("data-testid", "detail-title").children(`#${issue.id} ${shownTitle(model, issue)}`),
            h.p.class("body").children(issue.body)
          )
      }),
      h.button.attr("type", "button").attr("data-testid", "retry")
        .on("click", M.ClickedRetry()).children("retry")
    ),
    errors.length > 0 &&
      h.div.attr("role", "alert").class("errors").children(errors.map((error, i) => h.p.key(String(i)).children(error))),
    h.div.class("actions").children(
      h.button.attr("type", "button").attr("data-testid", "assign")
        .disabled(model.user.trim() === "")
        .on("click", M.ClickedAssign()).children(`assign to ${model.user}`),
      h.button.attr("type", "button").attr("data-testid", "close")
        .disabled(isClosing(model.ops, id))
        .on("click", M.ClickedClose()).children("close")
    ),
    h.form.attr("aria-label", "Rename issue").on("submit", M.SubmittedRenameForm()).children(
      h.input.attr("type", "text").attr("data-testid", "title-input").attr("aria-label", "New title")
        .attr("placeholder", "New title")
        .value(sel.titleInput)
        .on("input", ({ value }) => M.UpdatedTitleInput({ title: value })),
      h.button.attr("type", "submit").attr("data-testid", "rename").children("rename")
    ),
    sel.detail._tag === "Loaded" && sel.related !== null &&
      h.section.attr("data-testid", "related").attr("aria-label", "Related help").children(
        RelatedState.match(sel.related.state, {
          Loading: () => h.p("finding related help"),
          Failed: ({ reason }) => h.p.attr("role", "alert").children(`related help failed: ${reason}`),
          Loaded: ({ hits }) => {
            const query = sel.related?.query ?? ""
            return hits.length === 0
              ? h.p("no related help")
              : h.ul(hits.slice(0, maxRelatedHits).map((hit) =>
                h.li.key(String(hit.id)).children(
                  h.button.attr("type", "button").attr("data-testid", "related-hit")
                    .on("click", M.ClickedRelatedHit({ query, hitId: hit.id })).children(hit.name)
                )
              ))
          }
        })
      ),
    h.section.attr("data-testid", "comments").attr("aria-label", "Comments").children(
      CommentsState.match(sel.comments, {
        Loading: () => h.p("loading comments"),
        Failed: ({ reason }) => h.p.attr("role", "alert").children(`comments error: ${reason}`),
        Loaded: ({ comments }) =>
          h.ul(
            ...comments.map((comment, i) =>
              h.li.key(`c${i}`).attr("data-testid", "comment").children(`${comment.author}: ${comment.text}`)
            ),
            ...sel.posts.map((post) =>
              h.li.key(`p${post.opId}`).attr("data-testid", "comment").children(
                `${post.author}: ${post.text}${post.sent ? "" : " (sending…)"}`
              )
            )
          )
      })
    ),
    h.form.attr("aria-label", "Add a comment").on("submit", M.SubmittedCommentForm()).children(
      h.input.attr("type", "text").attr("data-testid", "comment-input").attr("aria-label", "Comment")
        .attr("placeholder", "Comment")
        .value(sel.commentInput)
        .on("input", ({ value }) => M.UpdatedCommentInput({ text: value })),
      h.button.attr("type", "submit").attr("data-testid", "post").children("post")
    ),
    h.section.attr("data-testid", "labels").attr("aria-label", "Labels").children(
      LabelsState.match(sel.labels, {
        Loading: () => h.p("loading labels"),
        Failed: ({ reason }) => h.p.attr("role", "alert").children(`labels error: ${reason}`),
        Loaded: () =>
          h.ul((labels ?? []).map((label) =>
            h.li.key(label).children(
              h.span.attr("data-testid", "label").children(label),
              " ",
              h.button.attr("type", "button").attr("data-testid", "remove-label")
                .on("click", M.ClickedRemoveLabel({ label })).children(`remove ${label}`)
            )
          ))
      })
    ),
    h.form.attr("aria-label", "Add a label").on("submit", M.SubmittedLabelForm()).children(
      h.input.attr("type", "text").attr("data-testid", "label-input").attr("aria-label", "Label")
        .attr("placeholder", "Label")
        .value(sel.labelInput)
        .on("input", ({ value }) => M.UpdatedLabelInput({ label: value })),
      h.button.attr("type", "submit").attr("data-testid", "add-label").children("add label")
    )
  )
})

const IssuesPageNoDeps = IssuesPageDef.make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      list: ListState.Loading(),
      ops: [],
      confirmed: {},
      nextOpId: 0,
      selection: null,
      rowError: null,
      reportedCount: null
    }).run(FetchIssues.make({ filter: "open" })),
  update: ($) => $.combine(handle, reportCount),
  view: (h, model) => {
    const rows = visibleRows(model)
    const sel = model.selection
    return h.section.class("page issues-page").attr("aria-label", "Issues").children(
      h.div.class("toolbar").children(
        h.label.attr("for", "issues-user").children("Current user"),
        h.input.id("issues-user").attr("type", "text").attr("data-testid", "user").value(model.user)
          .on("input", ({ value }) => M.UpdatedUser({ user: value })),
        h.div.attr("role", "group").attr("aria-label", "Filter").children(
          h.button.attr("type", "button").attr("data-testid", "filter-open")
            .attr("aria-pressed", model.filter === "open" ? "true" : "false")
            .on("click", M.ClickedFilterOpen()).children("open"),
          h.button.attr("type", "button").attr("data-testid", "filter-closed")
            .attr("aria-pressed", model.filter === "closed" ? "true" : "false")
            .on("click", M.ClickedFilterClosed()).children("closed")
        )
      ),
      model.rowError !== null &&
        h.p.attr("data-testid", "row-error").attr("role", "alert").children(`row error: ${model.rowError}`),
      h.div.class("columns").children(
        h.div.attr("data-testid", "list").attr("aria-label", "Issue list").children(
          ListState.match(model.list, {
            Loading: () => h.p.attr("role", "status").children(`loading ${model.filter} issues`),
            Failed: ({ reason }) => h.p.attr("role", "alert").children(`list error: ${reason}`),
            Loaded: () =>
              h.ul((rows ?? []).map((issue) =>
                h.li.key(String(issue.id)).class("row").children(
                  h.button.attr("type", "button").attr("data-testid", "issue")
                    .attr("aria-current", sel?.id === issue.id ? "true" : "false")
                    .on("click", M.ClickedIssue({ id: issue.id }))
                    .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
                  h.button.attr("type", "button").attr("data-testid", "row-assign")
                    .disabled(model.user.trim() === "")
                    .on("click", M.ClickedRowAssign({ id: issue.id })).children(`assign to ${model.user}`),
                  model.filter === "open" &&
                    h.button.attr("type", "button").attr("data-testid", "row-close")
                      .on("click", M.ClickedRowClose({ id: issue.id })).children("close")
                )
              ))
          })
        ),
        h.div.attr("data-testid", "detail").attr("aria-label", "Issue detail").children(
          sel === null ? h.p("select an issue") : detailView(h, model, sel)
        )
      )
    )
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
      AssignIssue.layer,
      RenameIssue.layer,
      CloseIssue.layer,
      AddComment.layer,
      ChangeLabels.layer
    ).pipe(Layer.provide(Api.layer))
  )
)
