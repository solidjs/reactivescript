import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Comment, Filter, Hit, Issue, IssueDetail } from "../Api.ts"

// Which control started an issue change: its errors show in different places.
export const Source = Schema.Literals(["row", "detail"])
export type Source = typeof Source.Type

export const IssuesPageMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilterOpen: {},
  ClickedFilterClosed: {},
  SucceededLoadIssues: { filter: Filter, issues: Schema.Array(Issue) },
  FailedLoadIssues: { filter: Filter, reason: Schema.String },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededLoadIssue: { seq: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedLoadIssue: { seq: Schema.Number, reason: Schema.String },
  SucceededLoadComments: { seq: Schema.Number, comments: Schema.Array(Comment) },
  FailedLoadComments: { seq: Schema.Number, reason: Schema.String },
  SucceededLoadLabels: { seq: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLoadLabels: { seq: Schema.Number, reason: Schema.String },
  SucceededFindRelated: { seq: Schema.Number, hits: Schema.Array(Hit) },
  FailedFindRelated: { seq: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  SucceededAssignIssue: { op: Schema.Number, id: Schema.Number, assignee: Schema.String },
  FailedAssignIssue: { op: Schema.Number, source: Source, seq: Schema.Number, reason: Schema.String },
  UpdatedTitleInput: { title: Schema.String },
  ClickedRename: {},
  SucceededRenameIssue: { op: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedRenameIssue: { op: Schema.Number, seq: Schema.Number, reason: Schema.String },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededCloseIssue: { op: Schema.Number, id: Schema.Number },
  FailedCloseIssue: { op: Schema.Number, source: Source, seq: Schema.Number, reason: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  ClickedPost: {},
  SucceededPostComment: { op: Schema.Number, seq: Schema.Number, comment: Comment },
  FailedPostComment: { op: Schema.Number, seq: Schema.Number, reason: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  ClickedAddLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededChangeLabels: { op: Schema.Number, seq: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedChangeLabels: { op: Schema.Number, seq: Schema.Number, reason: Schema.String }
})
export type IssuesPageMessage = typeof IssuesPageMessage.Type

export const IssuesPageEvents = UiSchema.TaggedEnum({
  // The number of rows the list of open issues shows.
  CountedOpenIssues: { count: Schema.Number },
  // The user picked a related help hit of an issue.
  RequestedHelp: { query: Schema.String, hits: Schema.Array(Hit), id: Schema.Number }
})
export type IssuesPageEvents = typeof IssuesPageEvents.Type

export const ListState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { issues: Schema.Array(Issue) }
})

// An issue change sent to the server and not yet answered. The list shows
// the server's rows with these applied in order, so an answer only has to
// add or drop its own change.
export const IssueOp = UiSchema.TaggedEnum({
  Assign: { op: Schema.Number, id: Schema.Number, user: Schema.String },
  Rename: { op: Schema.Number, id: Schema.Number, title: Schema.String },
  Close: { op: Schema.Number, id: Schema.Number }
})
export type IssueOp = typeof IssueOp.Type

export const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Missing: {},
  Loaded: { issue: IssueDetail }
})

export const CommentsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { comments: Schema.Array(Comment) }
})

export const LabelsState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: { labels: Schema.Array(Schema.String) }
})

export const RelatedState = UiSchema.TaggedEnum({
  Idle: {},
  Loading: { title: Schema.String },
  Failed: { reason: Schema.String },
  Loaded: { title: Schema.String, hits: Schema.Array(Hit) }
})

export const PendingPost = Schema.Struct({ op: Schema.Number, author: Schema.String, text: Schema.String })

export const LabelOp = Schema.Struct({
  op: Schema.Number,
  kind: Schema.Literals(["add", "remove"]),
  label: Schema.String
})
export type LabelOp = typeof LabelOp.Type

// Everything about the selected issue. Selecting another issue replaces it,
// and `seq` tells answers for an earlier selection apart.
export const Selection = Schema.Struct({
  seq: Schema.Number,
  id: Schema.Number,
  detail: DetailState,
  comments: CommentsState,
  pendingPosts: Schema.Array(PendingPost),
  labels: LabelsState,
  labelOps: Schema.Array(LabelOp),
  related: RelatedState,
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String)
})
export type Selection = typeof Selection.Type

export const IssuesPageModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: ListState,
  ops: Schema.Array(IssueOp),
  rowError: Schema.NullOr(Schema.String),
  selection: Schema.NullOr(Selection),
  // Source of op numbers and selection numbers.
  next: Schema.Number,
  // The open count last reported to the parent.
  reportedCount: Schema.NullOr(Schema.Number)
})
export type IssuesPageModel = typeof IssuesPageModel.Type

/** The rows the list shows: the server's rows with the pending changes applied. */
export const shownIssues = (model: IssuesPageModel): ReadonlyArray<Issue> | null => {
  if (model.list._tag !== "Loaded") return null
  const rows: Array<Issue> = []
  for (const issue of model.list.issues) {
    let row = issue
    let closed = false
    for (const op of model.ops) {
      if (op.id !== issue.id) continue
      switch (op._tag) {
        case "Assign":
          row = { ...row, assignee: op.user }
          break
        case "Rename":
          row = { ...row, title: op.title }
          break
        case "Close":
          closed = true
          break
      }
    }
    if (!(closed && model.filter === "open")) rows.push(row)
  }
  return rows
}

/** The title an issue shows: its last pending rename, else `title`. */
export const shownTitle = (ops: ReadonlyArray<IssueOp>, id: number, title: string): string => {
  let shown = title
  for (const op of ops) {
    if (op._tag === "Rename" && op.id === id) shown = op.title
  }
  return shown
}

/** The labels shown: the server's labels with the pending changes applied. */
export const shownLabels = (labels: ReadonlyArray<string>, ops: ReadonlyArray<LabelOp>): ReadonlyArray<string> => {
  let shown = labels
  for (const op of ops) {
    shown = op.kind === "add"
      ? (shown.includes(op.label) ? shown : [...shown, op.label])
      : shown.filter((label) => label !== op.label)
  }
  return shown
}

export const newSelection = (seq: number, id: number): Selection => ({
  seq,
  id,
  detail: DetailState.Loading(),
  comments: CommentsState.Loading(),
  pendingPosts: [],
  labels: LabelsState.Loading(),
  labelOps: [],
  related: RelatedState.Idle(),
  titleInput: "",
  commentInput: "",
  labelInput: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null
})
