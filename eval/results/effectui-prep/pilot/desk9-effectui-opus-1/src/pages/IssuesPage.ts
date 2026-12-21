import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Hit } from "../domain/HelpItem.ts"
import { Comment, IssueDetail, IssueFilter, IssueRow } from "../domain/Issue.ts"
import { Help } from "../help/Help.ts"
import { Issues } from "../issues/Issues.ts"

// ---------------------------------------------------------------------------
// Messages and events

const IssuesPageMessage = UiSchema.TaggedEnum({
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: IssueFilter },
  SucceededFetchIssues: { filter: IssueFilter, issues: Schema.Array(IssueRow) },
  FailedFetchIssues: { filter: IssueFilter, message: Schema.String },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  SucceededFetchIssue: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedFetchIssue: { id: Schema.Number, message: Schema.String },
  SucceededFetchComments: { id: Schema.Number, comments: Schema.Array(Comment) },
  FailedFetchComments: { id: Schema.Number, message: Schema.String },
  SucceededFetchLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedFetchLabels: { id: Schema.Number, message: Schema.String },
  SucceededFindRelated: { id: Schema.Number, title: Schema.String, hits: Schema.Array(Hit) },
  FailedFindRelated: { id: Schema.Number, title: Schema.String, message: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  UpdatedTitleInput: { title: Schema.String },
  ClickedRename: {},
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededAssign: { opId: Schema.Number, assignee: Schema.String },
  SucceededRename: { opId: Schema.Number, title: Schema.String },
  SucceededClose: { opId: Schema.Number },
  FailedIssueChange: { opId: Schema.Number, message: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  ClickedPost: {},
  SucceededPost: { opId: Schema.Number, comment: Comment },
  FailedPost: { opId: Schema.Number, message: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  ClickedAddLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  SucceededLabelChange: { opId: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLabelChange: { opId: Schema.Number, message: Schema.String },
  ClickedRelatedHit: { hitId: Schema.Number }
})
type IssuesPageMessage = typeof IssuesPageMessage.Type

export const IssuesPageEvents = UiSchema.TaggedEnum({
  // The number of rows the list of open issues shows changed.
  ChangedOpenCount: { count: Schema.Number },
  // A related help hit was clicked: open it on the help page.
  OpenedRelatedHelp: { query: Schema.String, hitId: Schema.Number }
})

// ---------------------------------------------------------------------------
// Commands. Loads use `switch`, so a newer load replaces an older one in
// flight; writes run side by side and each settles its own optimistic change.

class FetchIssues extends Command.Service<FetchIssues>()("issues/FetchIssues", {
  args: { filter: IssueFilter },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ filter }) =>
      issues.list(filter).pipe(Effect.match({
        onSuccess: (list) => IssuesPageMessage.SucceededFetchIssues({ filter, issues: list }),
        onFailure: ({ message }) => IssuesPageMessage.FailedFetchIssues({ filter, message })
      }))
  }))
}

class FetchIssue extends Command.Service<FetchIssue>()("issues/FetchIssue", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id }) =>
      issues.get(id).pipe(Effect.match({
        onSuccess: (issue) => IssuesPageMessage.SucceededFetchIssue({ id, issue }),
        onFailure: ({ message }) => IssuesPageMessage.FailedFetchIssue({ id, message })
      }))
  }))
}

class FetchComments extends Command.Service<FetchComments>()("issues/FetchComments", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id }) =>
      issues.comments(id).pipe(Effect.match({
        onSuccess: (comments) => IssuesPageMessage.SucceededFetchComments({ id, comments }),
        onFailure: ({ message }) => IssuesPageMessage.FailedFetchComments({ id, message })
      }))
  }))
}

class FetchLabels extends Command.Service<FetchLabels>()("issues/FetchLabels", {
  args: { id: Schema.Number },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id }) =>
      issues.labels(id).pipe(Effect.match({
        onSuccess: (labels) => IssuesPageMessage.SucceededFetchLabels({ id, labels }),
        onFailure: ({ message }) => IssuesPageMessage.FailedFetchLabels({ id, message })
      }))
  }))
}

class FindRelatedHelp extends Command.Service<FindRelatedHelp>()("issues/FindRelatedHelp", {
  args: { id: Schema.Number, title: Schema.String },
  success: IssuesPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const help = yield* Help
    return ({ id, title }) =>
      help.search(title).pipe(Effect.match({
        onSuccess: (hits) => IssuesPageMessage.SucceededFindRelated({ id, title, hits }),
        onFailure: ({ message }) => IssuesPageMessage.FailedFindRelated({ id, title, message })
      }))
  }))
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { opId: Schema.Number, id: Schema.Number, user: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id, opId, user }) =>
      issues.assign(id, user).pipe(Effect.match({
        onSuccess: ({ assignee }) => IssuesPageMessage.SucceededAssign({ opId, assignee }),
        onFailure: ({ message }) => IssuesPageMessage.FailedIssueChange({ opId, message })
      }))
  }))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id, opId, title }) =>
      issues.rename(id, title).pipe(Effect.match({
        onSuccess: (renamed) => IssuesPageMessage.SucceededRename({ opId, title: renamed.title }),
        onFailure: ({ message }) => IssuesPageMessage.FailedIssueChange({ opId, message })
      }))
  }))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id, opId }) =>
      issues.close(id).pipe(Effect.match({
        onSuccess: () => IssuesPageMessage.SucceededClose({ opId }),
        onFailure: ({ message }) => IssuesPageMessage.FailedIssueChange({ opId, message })
      }))
  }))
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: { opId: Schema.Number, id: Schema.Number, author: Schema.String, text: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ author, id, opId, text }) =>
      issues.addComment(id, author, text).pipe(Effect.match({
        onSuccess: (comment) => IssuesPageMessage.SucceededPost({ opId, comment }),
        onFailure: ({ message }) => IssuesPageMessage.FailedPost({ opId, message })
      }))
  }))
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { opId: Schema.Number, id: Schema.Number, label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id, label, opId }) =>
      issues.addLabel(id, label).pipe(Effect.match({
        onSuccess: (labels) => IssuesPageMessage.SucceededLabelChange({ opId, labels }),
        onFailure: ({ message }) => IssuesPageMessage.FailedLabelChange({ opId, message })
      }))
  }))
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { opId: Schema.Number, id: Schema.Number, label: Schema.String },
  success: IssuesPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const issues = yield* Issues
    return ({ id, label, opId }) =>
      issues.removeLabel(id, label).pipe(Effect.match({
        onSuccess: (labels) => IssuesPageMessage.SucceededLabelChange({ opId, labels }),
        onFailure: ({ message }) => IssuesPageMessage.FailedLabelChange({ opId, message })
      }))
  }))
}

// ---------------------------------------------------------------------------
// Model. Server data is kept as the server last answered it; changes still
// in flight are kept apart as pending operations and laid over it for the
// view. A declined change is dropped from the pending list, so what it
// covered shows again exactly as it was, whatever else changed meanwhile.

const ListState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { issues: Schema.Array(IssueRow) }
})

const IssueChange = UiSchema.TaggedEnum({
  Assign: { user: Schema.String },
  Rename: { title: Schema.String },
  Close: {}
})

const IssueOp = Schema.Struct({
  opId: Schema.Number,
  id: Schema.Number,
  change: IssueChange,
  // Where it was started: detail errors show in the detail of the selection
  // that started them, row errors on the page.
  source: Schema.Literals(["detail", "row"]),
  selectionSeq: Schema.Number
})
type IssueOp = typeof IssueOp.Type

const DetailState = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { issue: IssueDetail },
  NotFound: {},
  Failed: { message: Schema.String }
})

const LoadState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {}
})

const CommentRow = Schema.Struct({
  key: Schema.String,
  author: Schema.String,
  text: Schema.String,
  // The post that added it, while this page made it.
  opId: Schema.NullOr(Schema.Number),
  sending: Schema.Boolean
})

const LabelOp = Schema.Struct({
  opId: Schema.Number,
  kind: Schema.Literals(["add", "remove"]),
  label: Schema.String
})
type LabelOp = typeof LabelOp.Type

const RelatedState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: { hits: Schema.Array(Hit) }
})

const Selection = Schema.Struct({
  id: Schema.Number,
  seq: Schema.Number,
  detail: DetailState,
  titleInput: Schema.String,
  commentInput: Schema.String,
  labelInput: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  postError: Schema.NullOr(Schema.String),
  labelError: Schema.NullOr(Schema.String),
  comments: LoadState,
  commentRows: Schema.Array(CommentRow),
  labels: LoadState,
  labelBase: Schema.Array(Schema.String),
  labelOps: Schema.Array(LabelOp),
  // The title related help was searched for, and its answer.
  relatedQuery: Schema.NullOr(Schema.String),
  related: RelatedState
})
type Selection = typeof Selection.Type

const IssuesPageModel = Schema.Struct({
  user: Schema.String,
  filter: IssueFilter,
  list: ListState,
  ops: Schema.Array(IssueOp),
  nextOpId: Schema.Number,
  rowError: Schema.NullOr(Schema.String),
  selectionSeq: Schema.Number,
  selection: Schema.NullOr(Selection)
})
type IssuesPageModel = typeof IssuesPageModel.Type

// ---------------------------------------------------------------------------
// Pure helpers

const applyChange = (row: IssueRow, op: IssueOp): IssueRow =>
  op.id !== row.id
    ? row
    : IssueChange.match(op.change, {
      Assign: ({ user }) => ({ ...row, assignee: user }),
      Rename: ({ title }) => ({ ...row, title }),
      Close: () => row
    })

const isClosing = (ops: ReadonlyArray<IssueOp>, id: number) =>
  ops.some((op) => op.id === id && op.change._tag === "Close")

const visibleRows = (model: IssuesPageModel): ReadonlyArray<IssueRow> | null => {
  if (model.list._tag !== "Loaded") return null
  const rows = model.filter === "open"
    ? model.list.issues.filter((row) => !isClosing(model.ops, row.id))
    : model.list.issues
  return rows.map((row) => model.ops.reduce(applyChange, row))
}

// The count follows the list of open issues while it shows; otherwise null.
const openCount = (model: IssuesPageModel): number | null =>
  model.filter === "open" ? (visibleRows(model)?.length ?? null) : null

const shownTitle = (model: IssuesPageModel, issue: IssueDetail): string =>
  model.ops.reduce(
    (title, op) => op.id === issue.id && op.change._tag === "Rename" ? op.change.title : title,
    issue.title
  )

const applyLabelOp = (labels: ReadonlyArray<string>, op: LabelOp): ReadonlyArray<string> =>
  op.kind === "add"
    ? labels.includes(op.label) ? labels : [...labels, op.label]
    : labels.filter((label) => label !== op.label)

const shownLabels = (selection: Selection): ReadonlyArray<string> =>
  selection.labelOps.reduce(applyLabelOp, selection.labelBase)

const newSelection = (id: number, seq: number): Selection => ({
  id,
  seq,
  detail: DetailState.Loading(),
  titleInput: "",
  commentInput: "",
  labelInput: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null,
  comments: LoadState.Loading(),
  commentRows: [],
  labels: LoadState.Loading(),
  labelBase: [],
  labelOps: [],
  relatedQuery: null,
  related: RelatedState.Loading()
})

const errorField = {
  Assign: "assignError",
  Rename: "renameError",
  Close: "closeError"
} as const

// Changes the selection only while it is the one with `id`.
const onSelection = (
  model: IssuesPageModel,
  id: number,
  f: (selection: Selection) => Selection
): IssuesPageModel["selection"] =>
  model.selection !== null && model.selection.id === id ? f(model.selection) : model.selection

// ---------------------------------------------------------------------------
// The component

const testid = (id: string) => ({ "data-testid": id })

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesPageModel,
  message: IssuesPageMessage,
  events: IssuesPageEvents
}).make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      list: ListState.Loading(),
      ops: [],
      nextOpId: 0,
      rowError: null,
      selectionSeq: 0,
      selection: null
    }).run(FetchIssues.make({ filter: "open" })),
  update: ($, message: IssuesPageMessage) => {
    const model = $.model
    const sel = model.selection
    const opId = model.nextOpId

    // Starts an assign, rename or close of issue `id` from the detail or a row.
    const startIssueOp = (id: number, change: typeof IssueChange.Type, source: "detail" | "row") => {
      const op: IssueOp = { opId, id, change, source, selectionSeq: sel?.seq ?? -1 }
      const cleared = source === "row"
        ? { rowError: null }
        : {
          selection: sel === null ? null : { ...sel, [errorField[change._tag]]: null }
        }
      const step = $.evolve({ ops: [...model.ops, op], nextOpId: opId + 1, ...cleared })
      return IssueChange.match(change, {
        Assign: ({ user }) => step.run(AssignIssue.make({ opId, id, user })),
        Rename: ({ title }) => step.run(RenameIssue.make({ opId, id, title })),
        Close: () => step.run(CloseIssue.make({ opId, id }))
      })
    }

    // Settles a pending issue change: folds an accepted one into the server data.
    const settleIssueOp = (
      done: number,
      accept: ((op: IssueOp) => { list: typeof ListState.Type; selection: Selection | null }) | null,
      failure: string | null
    ) => {
      const op = model.ops.find((o) => o.opId === done)
      if (op === undefined) return $.evolve({})
      const ops = model.ops.filter((o) => o.opId !== done)
      if (accept !== null) return $.evolve({ ops, ...accept(op) })
      if (op.source === "row") return $.evolve({ ops, rowError: `row error: ${failure}` })
      const prefix = op.change._tag === "Assign" ? "assign error" : op.change._tag === "Rename" ? "rename error" : "close error"
      return $.evolve({
        ops,
        selection: sel !== null && sel.seq === op.selectionSeq
          ? { ...sel, [errorField[op.change._tag]]: `${prefix}: ${failure}` }
          : sel
      })
    }

    const mapRows = (f: (rows: ReadonlyArray<IssueRow>) => ReadonlyArray<IssueRow>) =>
      model.list._tag === "Loaded" ? ListState.Loaded({ issues: f(model.list.issues) }) : model.list

    // Settles a pending label change of the current selection.
    const settleLabelOp = (done: number, labels: ReadonlyArray<string> | null, failure: string | null) => {
      if (sel === null) return $.evolve({})
      const op = sel.labelOps.find((o) => o.opId === done)
      if (op === undefined) return $.evolve({})
      const labelOps = sel.labelOps.filter((o) => o.opId !== done)
      if (labels === null) {
        return $.evolve({ selection: { ...sel, labelOps, labelError: `label error: ${failure}` } })
      }
      // With nothing else in flight the server's answer is the truth;
      // otherwise fold this change in and let the others settle on top.
      const labelBase = labelOps.length === 0 ? labels : applyLabelOp(sel.labelBase, op)
      return $.evolve({ selection: { ...sel, labelOps, labelBase } })
    }

    const step = IssuesPageMessage.match(message, {
      UpdatedUser: ({ user }) => $.evolve({ user }),
      ClickedFilter: ({ filter }) =>
        filter === model.filter
          ? $.evolve({})
          : $.evolve({ filter, list: ListState.Loading() }).run(FetchIssues.make({ filter })),
      SucceededFetchIssues: ({ filter, issues }) =>
        filter === model.filter ? $.evolve({ list: ListState.Loaded({ issues }) }) : $.evolve({}),
      FailedFetchIssues: ({ filter, message }) =>
        filter === model.filter ? $.evolve({ list: ListState.Failed({ message }) }) : $.evolve({}),

      ClickedIssue: ({ id }) => {
        if (sel !== null && sel.id === id) return $.evolve({})
        const seq = model.selectionSeq + 1
        return $.evolve({ selectionSeq: seq, selection: newSelection(id, seq) }).run(
          Command.interrupt(FindRelatedHelp),
          FetchIssue.make({ id }),
          FetchComments.make({ id }),
          FetchLabels.make({ id })
        )
      },
      ClickedRetry: () =>
        sel === null
          ? $.evolve({})
          : $.evolve({ selection: { ...sel, detail: DetailState.Loading() } }).run(FetchIssue.make({ id: sel.id })),
      SucceededFetchIssue: ({ id, issue }) => {
        if (sel === null || sel.id !== id) return $.evolve({})
        if (issue === null) return $.evolve({ selection: { ...sel, detail: DetailState.NotFound() } })
        const detail = DetailState.Loaded({ issue })
        // Related help follows the title the server gave; a retry that
        // answers the same title keeps what was found.
        if (sel.relatedQuery === issue.title) return $.evolve({ selection: { ...sel, detail } })
        return $.evolve({
          selection: { ...sel, detail, relatedQuery: issue.title, related: RelatedState.Loading() }
        }).run(FindRelatedHelp.make({ id, title: issue.title }))
      },
      FailedFetchIssue: ({ id, message }) =>
        $.evolve({ selection: onSelection(model, id, (s) => ({ ...s, detail: DetailState.Failed({ message }) })) }),

      SucceededFetchComments: ({ id, comments }) =>
        $.evolve({
          selection: onSelection(model, id, (s) => ({
            ...s,
            comments: LoadState.Loaded(),
            commentRows: [
              ...comments.map((c, i) => ({ key: `c${i}`, author: c.author, text: c.text, opId: null, sending: false })),
              ...s.commentRows.filter((row) => row.opId !== null)
            ]
          }))
        }),
      FailedFetchComments: ({ id, message }) =>
        $.evolve({
          selection: onSelection(model, id, (s) => ({ ...s, comments: LoadState.Failed({ message }) }))
        }),
      SucceededFetchLabels: ({ id, labels }) =>
        $.evolve({
          selection: onSelection(model, id, (s) => ({ ...s, labels: LoadState.Loaded(), labelBase: labels }))
        }),
      FailedFetchLabels: ({ id, message }) =>
        $.evolve({
          selection: onSelection(model, id, (s) => ({ ...s, labels: LoadState.Failed({ message }) }))
        }),
      SucceededFindRelated: ({ hits, id, title }) =>
        $.evolve({
          selection: onSelection(model, id, (s) =>
            s.relatedQuery === title ? { ...s, related: RelatedState.Loaded({ hits }) } : s)
        }),
      FailedFindRelated: ({ id, message, title }) =>
        $.evolve({
          selection: onSelection(model, id, (s) =>
            s.relatedQuery === title ? { ...s, related: RelatedState.Failed({ message }) } : s)
        }),

      ClickedAssign: () => {
        const user = model.user.trim()
        return sel === null || user === "" ? $.evolve({}) : startIssueOp(sel.id, IssueChange.Assign({ user }), "detail")
      },
      ClickedRowAssign: ({ id }) => {
        const user = model.user.trim()
        return user === "" ? $.evolve({}) : startIssueOp(id, IssueChange.Assign({ user }), "row")
      },
      UpdatedTitleInput: ({ title }) =>
        sel === null ? $.evolve({}) : $.evolve({ selection: { ...sel, titleInput: title } }),
      ClickedRename: () => {
        const title = sel?.titleInput.trim() ?? ""
        return sel === null || title === "" ? $.evolve({}) : startIssueOp(sel.id, IssueChange.Rename({ title }), "detail")
      },
      ClickedClose: () =>
        sel === null || isClosing(model.ops, sel.id)
          ? $.evolve({})
          : startIssueOp(sel.id, IssueChange.Close(), "detail"),
      ClickedRowClose: ({ id }) =>
        isClosing(model.ops, id) ? $.evolve({}) : startIssueOp(id, IssueChange.Close(), "row"),
      SucceededAssign: ({ assignee, opId: done }) =>
        settleIssueOp(done, (op) => ({
          list: mapRows((rows) => rows.map((row) => row.id === op.id ? { ...row, assignee } : row)),
          selection: sel
        }), null),
      SucceededRename: ({ opId: done, title }) =>
        settleIssueOp(done, (op) => ({
          list: mapRows((rows) => rows.map((row) => row.id === op.id ? { ...row, title } : row)),
          selection: onSelection(model, op.id, (s) =>
            s.detail._tag === "Loaded"
              ? { ...s, detail: DetailState.Loaded({ issue: { ...s.detail.issue, title } }) }
              : s)
        }), null),
      SucceededClose: ({ opId: done }) =>
        settleIssueOp(done, (op) => ({
          list: model.filter === "open" ? mapRows((rows) => rows.filter((row) => row.id !== op.id)) : model.list,
          selection: sel
        }), null),
      FailedIssueChange: ({ message, opId: done }) => settleIssueOp(done, null, message),

      UpdatedCommentInput: ({ text }) =>
        sel === null ? $.evolve({}) : $.evolve({ selection: { ...sel, commentInput: text } }),
      ClickedPost: () => {
        if (sel === null || sel.commentInput.trim() === "") return $.evolve({})
        const text = sel.commentInput
        const author = model.user
        return $.evolve({
          nextOpId: opId + 1,
          selection: {
            ...sel,
            commentInput: "",
            postError: null,
            commentRows: [...sel.commentRows, { key: `p${opId}`, author, text, opId, sending: true }]
          }
        }).run(PostComment.make({ opId, id: sel.id, author, text }))
      },
      SucceededPost: ({ comment, opId: done }) =>
        sel === null ? $.evolve({}) : $.evolve({
          selection: {
            ...sel,
            commentRows: sel.commentRows.map((row) =>
              row.opId === done ? { ...row, author: comment.author, text: comment.text, sending: false } : row
            )
          }
        }),
      FailedPost: ({ message, opId: done }) =>
        sel === null || !sel.commentRows.some((row) => row.opId === done) ? $.evolve({}) : $.evolve({
          selection: {
            ...sel,
            commentRows: sel.commentRows.filter((row) => row.opId !== done),
            postError: `post error: ${message}`
          }
        }),

      UpdatedLabelInput: ({ label }) =>
        sel === null ? $.evolve({}) : $.evolve({ selection: { ...sel, labelInput: label } }),
      ClickedAddLabel: () => {
        if (sel === null || sel.labels._tag !== "Loaded") return $.evolve({})
        const label = sel.labelInput.trim()
        if (label === "" || shownLabels(sel).includes(label)) return $.evolve({})
        return $.evolve({
          nextOpId: opId + 1,
          selection: {
            ...sel,
            labelInput: "",
            labelError: null,
            labelOps: [...sel.labelOps, { opId, kind: "add", label }]
          }
        }).run(AddLabel.make({ opId, id: sel.id, label }))
      },
      ClickedRemoveLabel: ({ label }) => {
        if (sel === null || !shownLabels(sel).includes(label)) return $.evolve({})
        return $.evolve({
          nextOpId: opId + 1,
          selection: { ...sel, labelError: null, labelOps: [...sel.labelOps, { opId, kind: "remove", label }] }
        }).run(RemoveLabel.make({ opId, id: sel.id, label }))
      },
      SucceededLabelChange: ({ labels, opId: done }) => settleLabelOp(done, labels, null),
      FailedLabelChange: ({ message, opId: done }) => settleLabelOp(done, null, message),

      ClickedRelatedHit: ({ hitId }) =>
        sel === null || sel.relatedQuery === null
          ? $.evolve({})
          : $.evolve({}).emit(IssuesPageEvents.OpenedRelatedHelp({ query: sel.relatedQuery, hitId }))
    })

    // Report the open count whenever the list of open issues shows a new one.
    const before = openCount(model)
    const after = openCount(step.model)
    return after !== null && after !== before
      ? step.emit(IssuesPageEvents.ChangedOpenCount({ count: after }))
      : step
  },
  view: (h, model) => {
    const rows = visibleRows(model)
    const sel = model.selection
    const user = model.user

    const listView = ListState.match(model.list, {
      Loading: () => h.p.attr("role", "status").children(`loading ${model.filter} issues`),
      Failed: ({ message }) => h.p.attr("role", "alert").children(`list error: ${message}`),
      Loaded: () =>
        rows === null || rows.length === 0
          ? h.p(`no ${model.filter} issues`)
          : h.ul(rows.map((row) =>
            h.li.key(String(row.id)).children(
              h.button
                .attrs({
                  type: "button",
                  ...testid("issue"),
                  "aria-current": sel?.id === row.id ? "true" : undefined
                })
                .on("click", IssuesPageMessage.ClickedIssue({ id: row.id }))
                .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
              " ",
              h.button.attrs({ type: "button", ...testid("row-assign") })
                .on("click", IssuesPageMessage.ClickedRowAssign({ id: row.id }))
                .children(`assign to ${user}`),
              model.filter === "open" && [
                " ",
                h.button.attrs({ type: "button", ...testid("row-close") })
                  .on("click", IssuesPageMessage.ClickedRowClose({ id: row.id }))
                  .children("close")
              ]
            )
          ))
    })

    const errorLine = (text: string | null) => text !== null && h.p.attr("role", "alert").children(text)

    const detailView = (s: Selection) => {
      const labels = shownLabels(s)
      return [
        DetailState.match(s.detail, {
          Loading: () => h.p.attr("role", "status").children(`loading #${s.id}`),
          Loaded: ({ issue }) => h.div(h.h3(`#${issue.id} ${shownTitle(model, issue)}`), h.p(issue.body)),
          NotFound: () => h.p.attr("role", "alert").children(`detail error: issue #${s.id} not found`),
          Failed: ({ message }) => h.p.attr("role", "alert").children(`detail error: ${message}`)
        }),
        h.div(
          h.button.attrs({ type: "button", ...testid("retry") })
            .on("click", IssuesPageMessage.ClickedRetry())
            .children("retry"),
          " ",
          h.button.attrs({ type: "button", ...testid("assign") })
            .on("click", IssuesPageMessage.ClickedAssign())
            .children(`assign to ${user}`),
          " ",
          h.button.attrs({ type: "button", ...testid("close") })
            .on("click", IssuesPageMessage.ClickedClose())
            .children("close")
        ),
        errorLine(s.assignError),
        errorLine(s.closeError),
        h.div(
          h.input
            .attrs({ type: "text", ...testid("title-input"), "aria-label": "New title" })
            .value(s.titleInput)
            .on("input", ({ value }) => IssuesPageMessage.UpdatedTitleInput({ title: value })),
          " ",
          h.button.attrs({ type: "button", ...testid("rename") })
            .on("click", IssuesPageMessage.ClickedRename())
            .children("rename")
        ),
        errorLine(s.renameError),
        h.h4("Comments"),
        h.div.attrs({ ...testid("comments"), "aria-live": "polite" }).children(
          LoadState.match(s.comments, {
            Loading: () => h.p.attr("role", "status").children("loading comments"),
            Failed: ({ message }) => h.p.attr("role", "alert").children(`comments error: ${message}`),
            Loaded: () => null
          }),
          (s.comments._tag === "Loaded" || s.commentRows.length > 0) && h.ul(
            s.commentRows
              .filter((row) => s.comments._tag === "Loaded" || row.opId !== null)
              .map((row) =>
                h.li.key(row.key).attr("data-testid", "comment").children(
                  `${row.author}: ${row.text}${row.sending ? " (sending…)" : ""}`
                )
              )
          )
        ),
        h.div(
          h.input
            .attrs({ type: "text", ...testid("comment-input"), "aria-label": "Comment" })
            .value(s.commentInput)
            .on("input", ({ value }) => IssuesPageMessage.UpdatedCommentInput({ text: value })),
          " ",
          h.button.attrs({ type: "button", ...testid("post") })
            .on("click", IssuesPageMessage.ClickedPost())
            .children("post")
        ),
        errorLine(s.postError),
        h.h4("Labels"),
        h.div.attrs({ ...testid("labels"), "aria-live": "polite" }).children(
          LoadState.match(s.labels, {
            Loading: () => h.p.attr("role", "status").children("loading labels"),
            Failed: ({ message }) => h.p.attr("role", "alert").children(`labels error: ${message}`),
            Loaded: () =>
              h.ul(labels.map((label) =>
                h.li.key(label).children(
                  h.span.attr("data-testid", "label").children(label),
                  " ",
                  h.button.attrs({ type: "button", ...testid("remove-label") })
                    .on("click", IssuesPageMessage.ClickedRemoveLabel({ label }))
                    .children(`remove ${label}`)
                )
              ))
          })
        ),
        h.div(
          h.input
            .attrs({ type: "text", ...testid("label-input"), "aria-label": "Label" })
            .value(s.labelInput)
            .on("input", ({ value }) => IssuesPageMessage.UpdatedLabelInput({ label: value })),
          " ",
          h.button.attrs({ type: "button", ...testid("add-label") })
            .on("click", IssuesPageMessage.ClickedAddLabel())
            .children("add label")
        ),
        errorLine(s.labelError),
        s.detail._tag === "Loaded" && s.relatedQuery !== null && h.section(
          h.h4("Related help"),
          h.div.attrs({ ...testid("related"), "aria-live": "polite" }).children(
            RelatedState.match(s.related, {
              Loading: () => h.p.attr("role", "status").children("finding related help"),
              Failed: ({ message }) => h.p.attr("role", "alert").children(`related help failed: ${message}`),
              Loaded: ({ hits }) =>
                hits.length === 0
                  ? h.p("no related help")
                  : h.ul(hits.slice(0, 3).map((hit) =>
                    h.li.key(String(hit.id)).children(
                      h.button.attrs({ type: "button", ...testid("related-hit") })
                        .on("click", IssuesPageMessage.ClickedRelatedHit({ hitId: hit.id }))
                        .children(hit.name)
                    )
                  ))
            })
          )
        )
      ]
    }

    return h.section.attr("aria-label", "Issues").children(
      h.h2("Issues"),
      h.div(
        h.label.attr("for", "issues-user").children("Current user "),
        h.input
          .attrs({ id: "issues-user", type: "text", ...testid("user") })
          .value(model.user)
          .on("input", ({ value }) => IssuesPageMessage.UpdatedUser({ user: value }))
      ),
      h.div.attrs({ role: "group", "aria-label": "Filter" }).children(
        h.button
          .attrs({ type: "button", ...testid("filter-open"), "aria-pressed": model.filter === "open" ? "true" : "false" })
          .on("click", IssuesPageMessage.ClickedFilter({ filter: "open" }))
          .children("open"),
        " ",
        h.button
          .attrs({
            type: "button",
            ...testid("filter-closed"),
            "aria-pressed": model.filter === "closed" ? "true" : "false"
          })
          .on("click", IssuesPageMessage.ClickedFilter({ filter: "closed" }))
          .children("closed")
      ),
      h.div.attrs({ ...testid("list"), "aria-live": "polite" }).children(listView),
      model.rowError !== null && h.p.attrs({ ...testid("row-error"), role: "alert" }).children(model.rowError),
      h.div.attrs({ ...testid("detail"), "aria-live": "polite" }).children(
        sel === null ? h.p("select an issue") : detailView(sel)
      )
    )
  }
}).pipe(
  Component.provide(Layer.mergeAll(
    FetchIssues.layer,
    FetchIssue.layer,
    FetchComments.layer,
    FetchLabels.layer,
    FindRelatedHelp.layer,
    AssignIssue.layer,
    RenameIssue.layer,
    CloseIssue.layer,
    PostComment.layer,
    AddLabel.layer,
    RemoveLabel.layer
  ))
)
