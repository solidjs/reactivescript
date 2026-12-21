import { Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { call } from "./backend.ts"

const Filter = Schema.Literals(["open", "closed"])
const Source = Schema.Literals(["detail", "row"])
const Status = Schema.Literals(["loading", "loaded", "failed"])

const IssueRow = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
const IssueDetail = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  body: Schema.String
})
const CommentData = Schema.Struct({ author: Schema.String, text: Schema.String })
const CommentItem = Schema.Struct({
  key: Schema.Number,
  author: Schema.String,
  text: Schema.String,
  sending: Schema.Boolean
})
const LabelItem = Schema.Struct({
  key: Schema.Number,
  label: Schema.String,
  sending: Schema.Boolean
})
const HitData = Schema.Struct({ id: Schema.Number, name: Schema.String })

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: Schema.Struct({
    status: Status,
    rows: Schema.Array(IssueRow),
    error: Schema.NullOr(Schema.String)
  }),
  rowError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  detail: Schema.Struct({
    status: Schema.Literals(["loading", "loaded", "notFound", "failed"]),
    issue: Schema.NullOr(IssueDetail),
    error: Schema.NullOr(Schema.String)
  }),
  titleInput: Schema.String,
  assignError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  comments: Schema.Struct({
    status: Status,
    items: Schema.Array(CommentItem),
    error: Schema.NullOr(Schema.String)
  }),
  commentInput: Schema.String,
  postError: Schema.NullOr(Schema.String),
  labels: Schema.Struct({
    status: Status,
    items: Schema.Array(LabelItem),
    error: Schema.NullOr(Schema.String)
  }),
  labelInput: Schema.String,
  labelError: Schema.NullOr(Schema.String),
  related: Schema.Struct({
    status: Schema.Literals(["idle", "loading", "loaded", "failed"]),
    hits: Schema.Array(HitData),
    error: Schema.NullOr(Schema.String)
  }),
  nextKey: Schema.Number
})
type IssueRowData = typeof IssueRow.Type

const IssuesMessage = UiSchema.TaggedEnum({
  OpenedIssuesPage: {},
  ChangedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  SucceededLoadIssues: { filter: Filter, rows: Schema.Array(IssueRow) },
  FailedLoadIssues: { filter: Filter, reason: Schema.String },
  ClickedIssueRow: { id: Schema.Number },
  ClickedRetryIssue: {},
  SucceededLoadIssue: { id: Schema.Number, issue: Schema.NullOr(IssueDetail) },
  FailedLoadIssue: { id: Schema.Number, reason: Schema.String },
  ChangedTitleInput: { title: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  SucceededAssign: { id: Schema.Number, assignee: Schema.String },
  FailedAssign: {
    id: Schema.Number,
    previous: Schema.NullOr(Schema.String),
    reason: Schema.String,
    source: Source
  },
  ClickedRename: {},
  SucceededRename: { id: Schema.Number, title: Schema.String },
  FailedRename: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SucceededClose: { id: Schema.Number },
  FailedClose: {
    id: Schema.Number,
    row: Schema.NullOr(IssueRow),
    index: Schema.Number,
    reason: Schema.String,
    source: Source
  },
  SucceededLoadComments: { id: Schema.Number, comments: Schema.Array(CommentData) },
  FailedLoadComments: { id: Schema.Number, reason: Schema.String },
  ChangedCommentInput: { text: Schema.String },
  ClickedPost: {},
  SucceededPost: { id: Schema.Number, key: Schema.Number, comment: CommentData },
  FailedPost: { id: Schema.Number, key: Schema.Number, reason: Schema.String },
  SucceededLoadLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLoadLabels: { id: Schema.Number, reason: Schema.String },
  ChangedLabelInput: { label: Schema.String },
  ClickedAddLabel: {},
  SucceededAddLabel: { id: Schema.Number, key: Schema.Number },
  FailedAddLabel: { id: Schema.Number, key: Schema.Number, reason: Schema.String },
  ClickedRemoveLabel: { key: Schema.Number },
  SucceededRemoveLabel: { id: Schema.Number, key: Schema.Number },
  FailedRemoveLabel: {
    id: Schema.Number,
    key: Schema.Number,
    label: Schema.String,
    index: Schema.Number,
    reason: Schema.String
  },
  SucceededSearchRelated: { id: Schema.Number, hits: Schema.Array(HitData) },
  FailedSearchRelated: { id: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number }
})

/** Reported to the parent: the open count, and a request to open help with a query. */
export const IssuesEvents = UiSchema.TaggedEnum({
  ChangedOpenCount: { count: Schema.Number },
  RequestedHelpSearch: { query: Schema.String, hitId: Schema.Number }
})

// Commands. Each one is a call to the backend; its result is a message of this page.
// The arguments carry what a rollback needs, so the result does not read the Model.

class LoadIssues extends Command.Service<LoadIssues>()("issues/LoadIssues", {
  args: { filter: Filter },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ filter }) =>
    call(() => Api.fetchIssues(filter)).pipe(Effect.match({
      onSuccess: (rows) => IssuesMessage.SucceededLoadIssues({ filter, rows }),
      onFailure: (reason) => IssuesMessage.FailedLoadIssues({ filter, reason })
    })))
}

class LoadIssue extends Command.Service<LoadIssue>()("issues/LoadIssue", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.fetchIssue(id)).pipe(Effect.match({
      onSuccess: (issue) => IssuesMessage.SucceededLoadIssue({ id, issue }),
      onFailure: (reason) => IssuesMessage.FailedLoadIssue({ id, reason })
    })))
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: {
    id: Schema.Number,
    user: Schema.String,
    previous: Schema.NullOr(Schema.String),
    source: Source
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, user, previous, source }) =>
    call(() => Api.assign(id, user)).pipe(Effect.match({
      onSuccess: (answer) => IssuesMessage.SucceededAssign({ id, assignee: answer.assignee }),
      onFailure: (reason) => IssuesMessage.FailedAssign({ id, previous, reason, source })
    })))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, title, previous }) =>
    call(() => Api.renameIssue(id, title)).pipe(Effect.match({
      onSuccess: (answer) => IssuesMessage.SucceededRename({ id, title: answer.title }),
      onFailure: (reason) => IssuesMessage.FailedRename({ id, previous, reason })
    })))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: {
    id: Schema.Number,
    row: Schema.NullOr(IssueRow),
    index: Schema.Number,
    source: Source
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, row, index, source }) =>
    call(() => Api.closeIssue(id)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededClose({ id }),
      onFailure: (reason) => IssuesMessage.FailedClose({ id, row, index, reason, source })
    })))
}

class LoadComments extends Command.Service<LoadComments>()("issues/LoadComments", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.fetchComments(id)).pipe(Effect.match({
      onSuccess: (comments) => IssuesMessage.SucceededLoadComments({ id, comments }),
      onFailure: (reason) => IssuesMessage.FailedLoadComments({ id, reason })
    })))
}

class PostComment extends Command.Service<PostComment>()("issues/PostComment", {
  args: {
    id: Schema.Number,
    key: Schema.Number,
    author: Schema.String,
    text: Schema.String
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, key, author, text }) =>
    call(() => Api.addComment(id, author, text)).pipe(Effect.match({
      onSuccess: (comment) => IssuesMessage.SucceededPost({ id, key, comment }),
      onFailure: (reason) => IssuesMessage.FailedPost({ id, key, reason })
    })))
}

class LoadLabels extends Command.Service<LoadLabels>()("issues/LoadLabels", {
  args: { id: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id }) =>
    call(() => Api.fetchLabels(id)).pipe(Effect.match({
      onSuccess: (labels) => IssuesMessage.SucceededLoadLabels({ id, labels }),
      onFailure: (reason) => IssuesMessage.FailedLoadLabels({ id, reason })
    })))
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, key: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, key, label }) =>
    call(() => Api.addLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededAddLabel({ id, key }),
      onFailure: (reason) => IssuesMessage.FailedAddLabel({ id, key, reason })
    })))
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: {
    id: Schema.Number,
    key: Schema.Number,
    label: Schema.String,
    index: Schema.Number
  },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, key, label, index }) =>
    call(() => Api.removeLabel(id, label)).pipe(Effect.match({
      onSuccess: () => IssuesMessage.SucceededRemoveLabel({ id, key }),
      onFailure: (reason) => IssuesMessage.FailedRemoveLabel({ id, key, label, index, reason })
    })))
}

class SearchRelated extends Command.Service<SearchRelated>()("issues/SearchRelated", {
  args: { id: Schema.Number, q: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(({ id, q }) =>
    call(() => Api.search(q)).pipe(Effect.match({
      onSuccess: (hits) => IssuesMessage.SucceededSearchRelated({ id, hits }),
      onFailure: (reason) => IssuesMessage.FailedSearchRelated({ id, reason })
    })))
}

/** The layers this page's Commands need. The app provides them. */
export const IssuesLayers = [
  LoadIssues.layer,
  LoadIssue.layer,
  AssignIssue.layer,
  RenameIssue.layer,
  CloseIssue.layer,
  LoadComments.layer,
  PostComment.layer,
  LoadLabels.layer,
  AddLabel.layer,
  RemoveLabel.layer,
  SearchRelated.layer
] as const

const PageOpened = Mount.make("IssuesPageOpened", {}, () => Effect.void)

const setAssignee = (rows: ReadonlyArray<IssueRowData>, id: number, assignee: string | null) =>
  rows.map((row) => (row.id === id ? { ...row, assignee } : row))

const setTitle = (rows: ReadonlyArray<IssueRowData>, id: number, title: string) =>
  rows.map((row) => (row.id === id ? { ...row, title } : row))

const insertRow = (rows: ReadonlyArray<IssueRowData>, row: IssueRowData, index: number) => {
  if (rows.some((other) => other.id === row.id)) return rows
  const at = Math.min(Math.max(index, 0), rows.length)
  return [...rows.slice(0, at), row, ...rows.slice(at)]
}

/** The open count is reported while the open list is on screen and loaded. */
const countEvents = (
  filter: typeof Filter.Type,
  status: typeof Status.Type,
  rows: ReadonlyArray<IssueRowData>
) => filter === "open" && status === "loaded" ? [IssuesEvents.ChangedOpenCount({ count: rows.length })] : []

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
}).make({
  init: () => ({
    user: "guest",
    filter: "open",
    list: { status: "loading", rows: [], error: null },
    rowError: null,
    selected: null,
    detail: { status: "loading", issue: null, error: null },
    titleInput: "",
    assignError: null,
    renameError: null,
    closeError: null,
    comments: { status: "loading", items: [], error: null },
    commentInput: "",
    postError: null,
    labels: { status: "loading", items: [], error: null },
    labelInput: "",
    labelError: null,
    related: { status: "idle", hits: [], error: null },
    nextKey: 0
  }),
  update: {
    OpenedIssuesPage: ($) => $.run(LoadIssues.make({ filter: $.model.filter })),

    ChangedUser: ($, { user }) => $.evolve({ user }),

    ClickedFilter: ($, { filter }) =>
      filter === $.model.filter
        ? $.model
        : $.evolve({ filter, list: { status: "loading", rows: [], error: null } })
          .run(LoadIssues.make({ filter })),

    SucceededLoadIssues: ($, { filter, rows }) =>
      filter !== $.model.filter
        ? $.model
        : $.evolve({ list: { status: "loaded", rows, error: null } })
          .emit(...countEvents(filter, "loaded", rows)),

    FailedLoadIssues: ($, { filter, reason }) =>
      filter !== $.model.filter
        ? $.model
        : $.evolve({ list: { status: "failed", rows: [], error: reason } }),

    ClickedIssueRow: ($, { id }) =>
      $.evolve({
        selected: id,
        detail: { status: "loading", issue: null, error: null },
        titleInput: "",
        assignError: null,
        renameError: null,
        closeError: null,
        postError: null,
        labelError: null,
        comments: { status: "loading", items: [], error: null },
        commentInput: "",
        labels: { status: "loading", items: [], error: null },
        labelInput: "",
        related: { status: "idle", hits: [], error: null }
      }).run(
        LoadIssue.make({ id }),
        LoadComments.make({ id }),
        LoadLabels.make({ id })
      ),

    ClickedRetryIssue: ($) => {
      const id = $.model.selected
      return id === null
        ? $.model
        : $.evolve({ detail: { status: "loading", issue: null, error: null } })
          .run(LoadIssue.make({ id }))
    },

    SucceededLoadIssue: ($, { id, issue }) => {
      if (id !== $.model.selected) return $.model
      if (issue === null) return $.evolve({ detail: { status: "notFound", issue: null, error: null } })
      return $.evolve({
        detail: { status: "loaded", issue, error: null },
        related: { status: "loading", hits: [], error: null }
      }).run(SearchRelated.make({ id, q: issue.title }))
    },

    FailedLoadIssue: ($, { id, reason }) =>
      id !== $.model.selected
        ? $.model
        : $.evolve({ detail: { status: "failed", issue: null, error: reason } }),

    ChangedTitleInput: ($, { title }) => $.evolve({ titleInput: title }),

    ClickedAssign: ($) => {
      const { selected, user, list } = $.model
      if (selected === null || user.trim() === "") return $.model
      const row = list.rows.find((r) => r.id === selected)
      return $.evolve({
        assignError: null,
        list: { ...list, rows: setAssignee(list.rows, selected, user) }
      }).run(AssignIssue.make({
        id: selected,
        user,
        previous: row === undefined ? null : row.assignee,
        source: "detail"
      }))
    },

    ClickedRowAssign: ($, { id }) => {
      const { user, list } = $.model
      if (user.trim() === "") return $.model
      const row = list.rows.find((r) => r.id === id)
      if (row === undefined) return $.model
      return $.evolve({
        rowError: null,
        list: { ...list, rows: setAssignee(list.rows, id, user) }
      }).run(AssignIssue.make({ id, user, previous: row.assignee, source: "row" }))
    },

    SucceededClose: ($) => $.model,

    SucceededAssign: ($, { id, assignee }) =>
      $.evolve({ list: { ...$.model.list, rows: setAssignee($.model.list.rows, id, assignee) } }),

    FailedAssign: ($, { id, previous, reason, source }) => {
      const { list, selected } = $.model
      const restored = { ...list, rows: setAssignee(list.rows, id, previous) }
      if (source === "row") return $.evolve({ list: restored, rowError: reason })
      return id === selected
        ? $.evolve({ list: restored, assignError: reason })
        : $.evolve({ list: restored })
    },

    ClickedRename: ($) => {
      const { selected, detail, titleInput, list } = $.model
      const issue = detail.issue
      const title = titleInput.trim()
      if (selected === null || issue === null || title === "") return $.model
      return $.evolve({
        renameError: null,
        detail: { ...detail, issue: { ...issue, title } },
        list: { ...list, rows: setTitle(list.rows, selected, title) }
      }).run(RenameIssue.make({ id: selected, title, previous: issue.title }))
    },

    SucceededRename: ($, { id, title }) => {
      const { selected, detail, list } = $.model
      const rows = { ...list, rows: setTitle(list.rows, id, title) }
      return id === selected && detail.issue !== null
        ? $.evolve({ list: rows, detail: { ...detail, issue: { ...detail.issue, title } } })
        : $.evolve({ list: rows })
    },

    FailedRename: ($, { id, previous, reason }) => {
      const { selected, detail, list } = $.model
      const rows = { ...list, rows: setTitle(list.rows, id, previous) }
      if (id !== selected) return $.evolve({ list: rows })
      return $.evolve({
        list: rows,
        renameError: reason,
        detail: detail.issue === null ? detail : { ...detail, issue: { ...detail.issue, title: previous } }
      })
    },

    ClickedClose: ($) => {
      const { selected, filter, list } = $.model
      if (selected === null) return $.model
      const index = list.rows.findIndex((r) => r.id === selected)
      const row = index < 0 ? null : list.rows[index]!
      const rows = list.rows.filter((r) => r.id !== selected)
      return $.evolve({ closeError: null, list: { ...list, rows } })
        .emit(...countEvents(filter, list.status, rows))
        .run(CloseIssue.make({ id: selected, row, index, source: "detail" }))
    },

    ClickedRowClose: ($, { id }) => {
      const { filter, list } = $.model
      const index = list.rows.findIndex((r) => r.id === id)
      const row = index < 0 ? null : list.rows[index]!
      const rows = list.rows.filter((r) => r.id !== id)
      return $.evolve({ rowError: null, list: { ...list, rows } })
        .emit(...countEvents(filter, list.status, rows))
        .run(CloseIssue.make({ id, row, index, source: "row" }))
    },


    FailedClose: ($, { id, row, index, reason, source }) => {
      const { filter, list, selected } = $.model
      const rows = row === null || filter !== "open" || list.status !== "loaded"
        ? list.rows
        : insertRow(list.rows, row, index)
      const restored = { ...list, rows }
      const counted = countEvents(filter, list.status, rows)
      if (source === "row") return $.evolve({ list: restored, rowError: reason }).emit(...counted)
      return id === selected
        ? $.evolve({ list: restored, closeError: reason }).emit(...counted)
        : $.evolve({ list: restored }).emit(...counted)
    },

    SucceededLoadComments: ($, { id, comments }) => {
      if (id !== $.model.selected) return $.model
      const base = $.model.nextKey
      const loaded = comments.map((comment, i) => ({
        key: base + i,
        author: comment.author,
        text: comment.text,
        sending: false
      }))
      const pending = $.model.comments.items.filter((item) => item.sending)
      return $.evolve({
        comments: { status: "loaded", items: [...loaded, ...pending], error: null },
        nextKey: base + comments.length
      })
    },

    FailedLoadComments: ($, { id, reason }) => {
      if (id !== $.model.selected) return $.model
      return $.evolve({
        comments: {
          status: "failed",
          items: $.model.comments.items.filter((item) => item.sending),
          error: reason
        }
      })
    },

    ChangedCommentInput: ($, { text }) => $.evolve({ commentInput: text }),

    ClickedPost: ($) => {
      const { selected, commentInput, user, nextKey, comments } = $.model
      const text = commentInput.trim()
      if (selected === null || text === "") return $.model
      return $.evolve({
        postError: null,
        commentInput: "",
        nextKey: nextKey + 1,
        comments: {
          ...comments,
          items: [...comments.items, { key: nextKey, author: user, text, sending: true }]
        }
      }).run(PostComment.make({ id: selected, key: nextKey, author: user, text }))
    },

    SucceededPost: ($, { id, key, comment }) => {
      if (id !== $.model.selected) return $.model
      const { comments } = $.model
      return $.evolve({
        comments: {
          ...comments,
          items: comments.items.map((item) =>
            item.key === key
              ? { key, author: comment.author, text: comment.text, sending: false }
              : item)
        }
      })
    },

    FailedPost: ($, { id, key, reason }) => {
      if (id !== $.model.selected) return $.model
      const { comments } = $.model
      return $.evolve({
        postError: reason,
        comments: { ...comments, items: comments.items.filter((item) => item.key !== key) }
      })
    },

    SucceededLoadLabels: ($, { id, labels }) => {
      if (id !== $.model.selected) return $.model
      const base = $.model.nextKey
      const loaded = labels.map((label, i) => ({ key: base + i, label, sending: false }))
      const pending = $.model.labels.items.filter((item) => item.sending)
      return $.evolve({
        labels: { status: "loaded", items: [...loaded, ...pending], error: null },
        nextKey: base + labels.length
      })
    },

    FailedLoadLabels: ($, { id, reason }) => {
      if (id !== $.model.selected) return $.model
      return $.evolve({
        labels: {
          status: "failed",
          items: $.model.labels.items.filter((item) => item.sending),
          error: reason
        }
      })
    },

    ChangedLabelInput: ($, { label }) => $.evolve({ labelInput: label }),

    ClickedAddLabel: ($) => {
      const { selected, labelInput, labels, nextKey } = $.model
      const label = labelInput.trim()
      if (selected === null || label === "" || labels.items.some((item) => item.label === label)) {
        return $.model
      }
      return $.evolve({
        labelError: null,
        labelInput: "",
        nextKey: nextKey + 1,
        labels: {
          ...labels,
          items: [...labels.items, { key: nextKey, label, sending: true }]
        }
      }).run(AddLabel.make({ id: selected, key: nextKey, label }))
    },

    SucceededRemoveLabel: ($) => $.model,

    SucceededAddLabel: ($, { id, key }) => {
      if (id !== $.model.selected) return $.model
      const { labels } = $.model
      return $.evolve({
        labels: {
          ...labels,
          items: labels.items.map((item) => (item.key === key ? { ...item, sending: false } : item))
        }
      })
    },

    FailedAddLabel: ($, { id, key, reason }) => {
      if (id !== $.model.selected) return $.model
      const { labels } = $.model
      return $.evolve({
        labelError: reason,
        labels: { ...labels, items: labels.items.filter((item) => item.key !== key) }
      })
    },

    ClickedRemoveLabel: ($, { key }) => {
      const { selected, labels } = $.model
      const index = labels.items.findIndex((item) => item.key === key)
      if (selected === null || index < 0) return $.model
      const item = labels.items[index]!
      if (item.sending) return $.model
      return $.evolve({
        labelError: null,
        labels: { ...labels, items: labels.items.filter((other) => other.key !== key) }
      }).run(RemoveLabel.make({ id: selected, key, label: item.label, index }))
    },


    FailedRemoveLabel: ($, { id, key, label, index, reason }) => {
      if (id !== $.model.selected) return $.model
      const { labels } = $.model
      const at = Math.min(Math.max(index, 0), labels.items.length)
      const restored = labels.items.some((item) => item.key === key)
        ? labels.items
        : [...labels.items.slice(0, at), { key, label, sending: false }, ...labels.items.slice(at)]
      return $.evolve({ labelError: reason, labels: { ...labels, items: restored } })
    },

    SucceededSearchRelated: ($, { id, hits }) =>
      id !== $.model.selected || $.model.related.status !== "loading"
        ? $.model
        : $.evolve({ related: { status: "loaded", hits, error: null } }),

    FailedSearchRelated: ($, { id, reason }) =>
      id !== $.model.selected
        ? $.model
        : $.evolve({ related: { status: "failed", hits: [], error: reason } }),

    ClickedRelatedHit: ($, { id }) => {
      const issue = $.model.detail.issue
      return issue === null
        ? $.model
        : $.emit(IssuesEvents.RequestedHelpSearch({ query: issue.title, hitId: id }))
    }
  },
  view: (h, model) => {
    const { user, filter, list, selected, detail, related } = model
    const listBody = list.status === "loading"
      ? h.p(`loading ${filter} issues`)
      : list.status === "failed"
      ? h.p.attr("role", "alert").children(`list error: ${list.error}`)
      : h.ul(list.rows.map((row) =>
        h.li.key(String(row.id)).children(
          h.button.attr("data-testid", "issue")
            .on("click", IssuesMessage.ClickedIssueRow({ id: row.id }))
            .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
          h.button.attr("data-testid", "row-assign")
            .on("click", IssuesMessage.ClickedRowAssign({ id: row.id }))
            .children(`assign to ${user}`),
          filter === "open"
            ? h.button.attr("data-testid", "row-close")
              .on("click", IssuesMessage.ClickedRowClose({ id: row.id }))
              .children("close")
            : null
        )
      ))

    const commentsBody = model.comments.status === "loading"
      ? "loading comments"
      : model.comments.status === "failed"
      ? `comments error: ${model.comments.error}`
      : model.comments.items.map((item) =>
        h.div.key(String(item.key)).attr("data-testid", "comment")
          .children(`${item.author}: ${item.text}${item.sending ? " (sending…)" : ""}`)
      )

    const labelsBody = model.labels.status === "loading"
      ? "loading labels"
      : model.labels.status === "failed"
      ? `labels error: ${model.labels.error}`
      : h.ul(model.labels.items.map((item) =>
        h.li.key(String(item.key)).children(
          h.span.attr("data-testid", "label").children(item.label),
          h.button.attr("data-testid", "remove-label")
            .on("click", IssuesMessage.ClickedRemoveLabel({ key: item.key }))
            .children(`remove ${item.label}`)
        )
      ))

    const relatedBody = related.status === "loading"
      ? "finding related help"
      : related.status === "failed"
      ? `related help failed: ${related.error}`
      : related.status === "loaded"
      ? (related.hits.length === 0
        ? "no related help"
        : related.hits.slice(0, 3).map((hit) =>
          h.button.key(String(hit.id)).attr("data-testid", "related-hit")
            .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id }))
            .children(hit.name)))
      : null

    const detailBody = selected === null
      ? h.p("select an issue")
      : h.div(
        detail.status === "loading" ? h.p(`loading #${selected}`) : null,
        detail.status === "loaded" && detail.issue !== null
          ? h.div(h.h2(`#${selected} ${detail.issue.title}`), h.p(detail.issue.body))
          : null,
        detail.status === "notFound"
          ? h.p.attr("role", "alert").children(`detail error: issue #${selected} not found`)
          : null,
        detail.status === "failed"
          ? h.p.attr("role", "alert").children(`detail error: ${detail.error}`)
          : null,
        h.button.attr("data-testid", "retry")
          .on("click", IssuesMessage.ClickedRetryIssue())
          .children("retry"),
        h.div(
          h.input.attr("data-testid", "title-input")
            .value(model.titleInput)
            .on("input", ({ value }) => IssuesMessage.ChangedTitleInput({ title: value })),
          h.button.attr("data-testid", "rename")
            .on("click", IssuesMessage.ClickedRename())
            .children("rename")
        ),
        model.renameError === null ? null : h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
        h.button.attr("data-testid", "assign")
          .on("click", IssuesMessage.ClickedAssign())
          .children(`assign to ${user}`),
        model.assignError === null ? null : h.p.attr("role", "alert").children(model.assignError),
        h.button.attr("data-testid", "close")
          .on("click", IssuesMessage.ClickedClose())
          .children("close"),
        model.closeError === null ? null : h.p.attr("role", "alert").children(`close error: ${model.closeError}`),
        h.section.attr("data-testid", "comments").children(commentsBody),
        h.div(
          h.input.attr("data-testid", "comment-input")
            .value(model.commentInput)
            .on("input", ({ value }) => IssuesMessage.ChangedCommentInput({ text: value })),
          h.button.attr("data-testid", "post")
            .on("click", IssuesMessage.ClickedPost())
            .children("post")
        ),
        model.postError === null ? null : h.p.attr("role", "alert").children(`post error: ${model.postError}`),
        h.section.attr("data-testid", "labels").children(labelsBody),
        h.div(
          h.input.attr("data-testid", "label-input")
            .value(model.labelInput)
            .on("input", ({ value }) => IssuesMessage.ChangedLabelInput({ label: value })),
          h.button.attr("data-testid", "add-label")
            .on("click", IssuesMessage.ClickedAddLabel())
            .children("add label")
        ),
        model.labelError === null ? null : h.p.attr("role", "alert").children(`label error: ${model.labelError}`),
        detail.status === "loaded"
          ? h.section.attr("data-testid", "related").children(relatedBody)
          : null
      )

    return h.section.attr("data-testid", "issues-page")
      .onMount(PageOpened().pipe(Mount.map(() => IssuesMessage.OpenedIssuesPage())))
      .children(
        h.div.attr("class", "toolbar").children(
          h.label("Current user",
            h.input.attr("data-testid", "user")
              .value(user)
              .on("input", ({ value }) => IssuesMessage.ChangedUser({ user: value }))
          ),
          h.button.attr("data-testid", "filter-open")
            .on("click", IssuesMessage.ClickedFilter({ filter: "open" }))
            .children("Open"),
          h.button.attr("data-testid", "filter-closed")
            .on("click", IssuesMessage.ClickedFilter({ filter: "closed" }))
            .children("Closed")
        ),
        h.div.attr("class", "columns").children(
          h.div.attr("data-testid", "list").children(
            listBody,
            model.rowError === null ? null : h.p.attr("data-testid", "row-error").attr("role", "alert").children(`row error: ${model.rowError}`)
          ),
          h.section.attr("data-testid", "detail").children(detailBody)
        )
      )
  }
})

