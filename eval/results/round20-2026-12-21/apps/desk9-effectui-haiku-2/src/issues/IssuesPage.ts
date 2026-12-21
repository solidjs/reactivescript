import { Backend } from "../backend.js"
import * as api from "../api.js"
import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const Filter = Schema.Literals(["open", "closed"])
const Status = Schema.Literals(["loading", "loaded", "failed"])
const DetailStatus = Schema.Literals(["none", "loading", "loaded", "notFound", "failed"])
const Side = Schema.Literals(["detail", "row"])
const Issue = Schema.Struct({ id: Schema.Number, title: Schema.String, assignee: Schema.NullOr(Schema.String) })
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Comment = Schema.Struct({ author: Schema.String, text: Schema.String })
const CommentRow = Schema.Struct({
  key: Schema.String,
  author: Schema.String,
  text: Schema.String,
  sending: Schema.Boolean
})

const IssuesModel = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: Status,
  listError: Schema.NullOr(Schema.String),
  rows: Schema.Array(Issue),
  rowError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  detail: DetailStatus,
  detailTitle: Schema.String,
  detailBody: Schema.String,
  detailError: Schema.NullOr(Schema.String),
  titleDraft: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  assignError: Schema.NullOr(Schema.String),
  closeError: Schema.NullOr(Schema.String),
  comments: Schema.Struct({
    status: Status,
    items: Schema.Array(CommentRow),
    error: Schema.NullOr(Schema.String)
  }),
  commentDraft: Schema.String,
  postError: Schema.NullOr(Schema.String),
  nextKey: Schema.Number,
  labels: Schema.Struct({
    status: Status,
    items: Schema.Array(Schema.String),
    error: Schema.NullOr(Schema.String)
  }),
  labelDraft: Schema.String,
  labelError: Schema.NullOr(Schema.String),
  related: Schema.Struct({
    status: Schema.Literals(["idle", "loading", "loaded", "failed"]),
    hits: Schema.Array(Hit),
    error: Schema.NullOr(Schema.String)
  })
})

const IssuesMessage = UiSchema.TaggedEnum({
  Started: {},
  UpdatedUser: { user: Schema.String },
  ClickedFilter: { filter: Filter },
  LoadedIssues: { filter: Filter, rows: Schema.Array(Issue) },
  FailedLoadIssues: { filter: Filter, reason: Schema.String },
  ClickedRow: { id: Schema.Number },
  ClickedRetry: {},
  LoadedIssue: { id: Schema.Number, title: Schema.String, body: Schema.String },
  FoundNoIssue: { id: Schema.Number },
  FailedLoadIssue: { id: Schema.Number, reason: Schema.String },
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  SettledAssign: { id: Schema.Number, previous: Schema.NullOr(Schema.String), from: Side, reason: Schema.NullOr(Schema.String) },
  UpdatedTitle: { title: Schema.String },
  ClickedRename: {},
  SettledRename: { id: Schema.Number, previous: Schema.String, reason: Schema.NullOr(Schema.String) },
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  SettledClose: {
    id: Schema.Number,
    index: Schema.Number,
    row: Schema.NullOr(Issue),
    from: Side,
    reason: Schema.NullOr(Schema.String)
  },
  LoadedComments: { id: Schema.Number, items: Schema.Array(Comment) },
  FailedLoadComments: { id: Schema.Number, reason: Schema.String },
  UpdatedComment: { text: Schema.String },
  ClickedPost: {},
  SettledPost: { id: Schema.Number, key: Schema.String, reason: Schema.NullOr(Schema.String) },
  LoadedLabels: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  FailedLoadLabels: { id: Schema.Number, reason: Schema.String },
  UpdatedLabelDraft: { label: Schema.String },
  ClickedAddLabel: {},
  SettledAddLabel: { id: Schema.Number, label: Schema.String, reason: Schema.NullOr(Schema.String) },
  ClickedRemoveLabel: { label: Schema.String },
  SettledRemoveLabel: { id: Schema.Number, label: Schema.String, index: Schema.Number, reason: Schema.NullOr(Schema.String) },
  LoadedRelated: { id: Schema.Number, hits: Schema.Array(Hit) },
  FailedLoadRelated: { id: Schema.Number, reason: Schema.String },
  ClickedRelatedHit: { id: Schema.Number, name: Schema.String }
})

// Events go to the parent (the app shell): the open-issue count, and a request
// to open the help page for a related hit.
const IssuesEvents = UiSchema.TaggedEnum({
  OpenCounted: { count: Schema.Number },
  OpenedHelp: { query: Schema.String, hit: Hit }
})

// Commands. Loads and the latest-wins requests use `switch`, so a run that
// was overtaken by a newer one for the same command delivers nothing. Writes
// use the default (concurrent), and every outcome names what it changes.

class LoadIssues extends Command.Service<LoadIssues>()("issues/LoadIssues", {
  args: { filter: Filter },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ filter }) =>
      backend.call(() => api.fetchIssues(filter)).pipe(Effect.match({
        onSuccess: (rows) => IssuesMessage.LoadedIssues({ filter, rows }),
        onFailure: (reason) => IssuesMessage.FailedLoadIssues({ filter, reason })
      }))
  }))
}

class LoadIssue extends Command.Service<LoadIssue>()("issues/LoadIssue", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id }) =>
      backend.call(() => api.fetchIssue(id)).pipe(Effect.match({
        onSuccess: (issue) => issue === null
          ? IssuesMessage.FoundNoIssue({ id })
          : IssuesMessage.LoadedIssue({ id, title: issue.title, body: issue.body }),
        onFailure: (reason) => IssuesMessage.FailedLoadIssue({ id, reason })
      }))
  }))
}

class LoadComments extends Command.Service<LoadComments>()("issues/LoadComments", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id }) =>
      backend.call(() => api.fetchComments(id)).pipe(Effect.match({
        onSuccess: (items) => IssuesMessage.LoadedComments({ id, items }),
        onFailure: (reason) => IssuesMessage.FailedLoadComments({ id, reason })
      }))
  }))
}

class LoadLabels extends Command.Service<LoadLabels>()("issues/LoadLabels", {
  args: { id: Schema.Number },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id }) =>
      backend.call(() => api.fetchLabels(id)).pipe(Effect.match({
        onSuccess: (labels) => IssuesMessage.LoadedLabels({ id, labels }),
        onFailure: (reason) => IssuesMessage.FailedLoadLabels({ id, reason })
      }))
  }))
}

class LoadRelated extends Command.Service<LoadRelated>()("issues/LoadRelated", {
  args: { id: Schema.Number, q: Schema.String },
  success: IssuesMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, q }) =>
      backend.call(() => api.search(q)).pipe(Effect.match({
        onSuccess: (hits) => IssuesMessage.LoadedRelated({ id, hits: hits.slice(0, 3) }),
        onFailure: (reason) => IssuesMessage.FailedLoadRelated({ id, reason })
      }))
  }))
}

class AssignIssue extends Command.Service<AssignIssue>()("issues/AssignIssue", {
  args: { id: Schema.Number, user: Schema.String, previous: Schema.NullOr(Schema.String), from: Side },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, user, previous, from }) =>
      backend.call(() => api.assign(id, user)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledAssign({ id, previous, from, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledAssign({ id, previous, from, reason })
      }))
  }))
}

class RenameIssue extends Command.Service<RenameIssue>()("issues/RenameIssue", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, title, previous }) =>
      backend.call(() => api.renameIssue(id, title)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledRename({ id, previous, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledRename({ id, previous, reason })
      }))
  }))
}

class CloseIssue extends Command.Service<CloseIssue>()("issues/CloseIssue", {
  args: { id: Schema.Number, index: Schema.Number, row: Schema.NullOr(Issue), from: Side },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, index, row, from }) =>
      backend.call(() => api.closeIssue(id)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledClose({ id, index, row, from, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledClose({ id, index, row, from, reason })
      }))
  }))
}

class AddComment extends Command.Service<AddComment>()("issues/AddComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String, key: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, author, text, key }) =>
      backend.call(() => api.addComment(id, author, text)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledPost({ id, key, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledPost({ id, key, reason })
      }))
  }))
}

class AddLabel extends Command.Service<AddLabel>()("issues/AddLabel", {
  args: { id: Schema.Number, label: Schema.String },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, label }) =>
      backend.call(() => api.addLabel(id, label)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledAddLabel({ id, label, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledAddLabel({ id, label, reason })
      }))
  }))
}

class RemoveLabel extends Command.Service<RemoveLabel>()("issues/RemoveLabel", {
  args: { id: Schema.Number, label: Schema.String, index: Schema.Number },
  success: IssuesMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ id, label, index }) =>
      backend.call(() => api.removeLabel(id, label)).pipe(Effect.match({
        onSuccess: () => IssuesMessage.SettledRemoveLabel({ id, label, index, reason: null }),
        onFailure: (reason) => IssuesMessage.SettledRemoveLabel({ id, label, index, reason })
      }))
  }))
}

const withRow = (rows: ReadonlyArray<Schema.Schema.Type<typeof Issue>>, id: number, change: (row: Schema.Schema.Type<typeof Issue>) => Schema.Schema.Type<typeof Issue>) =>
  rows.map((row) => row.id === id ? change(row) : row)

// The open count is reported only while the open list is the one shown and loaded.
const openCountEvent = (filter: "open" | "closed", list: "loading" | "loaded" | "failed", rows: ReadonlyArray<unknown>) =>
  filter === "open" && list === "loaded" ? IssuesEvents.OpenCounted({ count: rows.length }) : null

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesModel,
  message: IssuesMessage,
  events: IssuesEvents
}).make({
  init: () => ({
    user: "guest",
    filter: "open",
    list: "loading",
    listError: null,
    rows: [],
    rowError: null,
    selected: null,
    detail: "none",
    detailTitle: "",
    detailBody: "",
    detailError: null,
    titleDraft: "",
    renameError: null,
    assignError: null,
    closeError: null,
    comments: { status: "loading", items: [], error: null },
    commentDraft: "",
    postError: null,
    nextKey: 0,
    labels: { status: "loading", items: [], error: null },
    labelDraft: "",
    labelError: null,
    related: { status: "idle", hits: [], error: null }
  }),
  // Started once per mount: a page that is left and opened again loads again.
  subscriptions: () => [Subscription.make("started", Stream.make(IssuesMessage.Started()))],
  update: {
    Started: ($) => $.run(LoadIssues.make({ filter: $.model.filter })),
    UpdatedUser: ($, { user }) => $.evolve({ user }),
    ClickedFilter: ($, { filter }) =>
      filter === $.model.filter
        ? $.model
        : $.evolve({ filter, list: "loading", listError: null, rows: [] })
          .run(LoadIssues.make({ filter })),
    LoadedIssues: ($, { filter, rows }) => {
      if (filter !== $.model.filter) return $.model
      const step = $.evolve({ list: "loaded", listError: null, rows })
      const count = openCountEvent(filter, "loaded", rows)
      return count === null ? step : step.emit(count)
    },
    FailedLoadIssues: ($, { filter, reason }) =>
      filter !== $.model.filter ? $.model : $.evolve({ list: "failed", listError: reason }),
    ClickedRow: ($, { id }) =>
      $.evolve({
        selected: id,
        detail: "loading",
        detailTitle: "",
        detailBody: "",
        detailError: null,
        titleDraft: "",
        renameError: null,
        assignError: null,
        closeError: null,
        commentDraft: "",
        postError: null,
        comments: { status: "loading", items: [], error: null },
        labelDraft: "",
        labelError: null,
        labels: { status: "loading", items: [], error: null },
        related: { status: "idle", hits: [], error: null }
      })
        .run(LoadIssue.make({ id }))
        .run(LoadComments.make({ id }))
        .run(LoadLabels.make({ id })),
    ClickedRetry: ($) => {
      const id = $.model.selected
      return id === null
        ? $.model
        : $.evolve({ detail: "loading", detailError: null }).run(LoadIssue.make({ id }))
    },
    LoadedIssue: ($, { id, title, body }) => {
      if (id !== $.model.selected) return $.model
      return $.evolve({
        detail: "loaded",
        detailTitle: title,
        detailBody: body,
        detailError: null,
        related: { status: "loading", hits: [], error: null }
      }).run(LoadRelated.make({ id, q: title }))
    },
    FoundNoIssue: ($, { id }) =>
      id !== $.model.selected ? $.model : $.evolve({ detail: "notFound", detailError: null }),
    FailedLoadIssue: ($, { id, reason }) =>
      id !== $.model.selected ? $.model : $.evolve({ detail: "failed", detailError: reason }),
    ClickedAssign: ($) => {
      const { selected, user, rows } = $.model
      if (selected === null) return $.model
      const previous = rows.find((row) => row.id === selected)?.assignee ?? null
      return $.evolve({
        rows: withRow(rows, selected, (row) => ({ ...row, assignee: user })),
        assignError: null
      }).run(AssignIssue.make({ id: selected, user, previous, from: "detail" }))
    },
    ClickedRowAssign: ($, { id }) => {
      const { user, rows } = $.model
      const previous = rows.find((row) => row.id === id)?.assignee ?? null
      return $.evolve({
        rows: withRow(rows, id, (row) => ({ ...row, assignee: user })),
        rowError: null
      }).run(AssignIssue.make({ id, user, previous, from: "row" }))
    },
    SettledAssign: ($, { id, previous, from, reason }) => {
      if (reason === null) return $.model
      const rows = withRow($.model.rows, id, (row) => ({ ...row, assignee: previous }))
      if (from === "row") return $.evolve({ rows, rowError: reason })
      return $.evolve({ rows, assignError: $.model.selected === id ? reason : $.model.assignError })
    },
    UpdatedTitle: ($, { title }) => $.evolve({ titleDraft: title }),
    ClickedRename: ($) => {
      const { selected, titleDraft, rows, detailTitle } = $.model
      const title = titleDraft.trim()
      if (selected === null || title === "") return $.model
      const previous = rows.find((row) => row.id === selected)?.title ?? detailTitle
      return $.evolve({
        rows: withRow(rows, selected, (row) => ({ ...row, title })),
        detailTitle: title,
        renameError: null
      }).run(RenameIssue.make({ id: selected, title, previous }))
    },
    SettledRename: ($, { id, previous, reason }) => {
      if (reason === null) return $.model
      const rows = withRow($.model.rows, id, (row) => ({ ...row, title: previous }))
      return $.model.selected === id
        ? $.evolve({ rows, detailTitle: previous, renameError: reason })
        : $.evolve({ rows })
    },
    ClickedClose: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const m = $.model
      const index = m.rows.findIndex((row) => row.id === id)
      const row = index < 0 ? null : m.rows[index] ?? null
      const rows = m.rows.filter((r) => r.id !== id)
      const step = $.evolve({ rows, closeError: null }).run(CloseIssue.make({ id, index, row, from: "detail" }))
      const count = openCountEvent(m.filter, m.list, rows)
      return count === null ? step : step.emit(count)
    },
    ClickedRowClose: ($, { id }) => {
      const m = $.model
      const index = m.rows.findIndex((row) => row.id === id)
      const row = index < 0 ? null : m.rows[index] ?? null
      const rows = m.rows.filter((r) => r.id !== id)
      const step = $.evolve({ rows, rowError: null }).run(CloseIssue.make({ id, index, row, from: "row" }))
      const count = openCountEvent(m.filter, m.list, rows)
      return count === null ? step : step.emit(count)
    },
    SettledClose: ($, { id, index, row, from, reason }) => {
      if (reason === null) return $.model
      const m = $.model
      const restore = row !== null && m.filter === "open" && m.list === "loaded" && !m.rows.some((r) => r.id === id)
      const rows = row !== null && restore
        ? [...m.rows.slice(0, index), row, ...m.rows.slice(index)]
        : m.rows
      const step = from === "row"
        ? $.evolve({ rows, rowError: reason })
        : $.evolve({ rows, closeError: m.selected === id ? reason : m.closeError })
      const count = restore ? openCountEvent(m.filter, m.list, rows) : null
      return count === null ? step : step.emit(count)
    },
    LoadedComments: ($, { id, items }) => {
      if (id !== $.model.selected) return $.model
      const sending = $.model.comments.items.filter((item) => item.sending)
      const server = items.map((item, i) => ({ key: `s${i}`, author: item.author, text: item.text, sending: false }))
      return $.evolve({ comments: { status: "loaded", items: [...server, ...sending], error: null } })
    },
    FailedLoadComments: ($, { id, reason }) =>
      id !== $.model.selected
        ? $.model
        : $.evolve({ comments: { ...$.model.comments, status: "failed", error: reason } }),
    UpdatedComment: ($, { text }) => $.evolve({ commentDraft: text }),
    ClickedPost: ($) => {
      const { selected, commentDraft, user, nextKey, comments } = $.model
      const text = commentDraft.trim()
      if (selected === null || text === "") return $.model
      const key = `p${nextKey}`
      return $.evolve({
        nextKey: nextKey + 1,
        commentDraft: "",
        postError: null,
        comments: { ...comments, items: [...comments.items, { key, author: user, text, sending: true }] }
      }).run(AddComment.make({ id: selected, author: user, text, key }))
    },
    SettledPost: ($, { key, reason }) => {
      const { comments } = $.model
      if (reason === null) {
        return $.evolve({
          comments: { ...comments, items: comments.items.map((item) => item.key === key ? { ...item, sending: false } : item) }
        })
      }
      return $.evolve({
        comments: { ...comments, items: comments.items.filter((item) => item.key !== key) },
        postError: reason
      })
    },
    LoadedLabels: ($, { id, labels }) =>
      id !== $.model.selected ? $.model : $.evolve({ labels: { status: "loaded", items: labels, error: null } }),
    FailedLoadLabels: ($, { id, reason }) =>
      id !== $.model.selected ? $.model : $.evolve({ labels: { ...$.model.labels, status: "failed", error: reason } }),
    UpdatedLabelDraft: ($, { label }) => $.evolve({ labelDraft: label }),
    ClickedAddLabel: ($) => {
      const { selected, labelDraft, labels } = $.model
      const label = labelDraft.trim()
      if (selected === null || label === "" || labels.items.includes(label)) return $.model
      return $.evolve({
        labels: { ...labels, items: [...labels.items, label] },
        labelDraft: "",
        labelError: null
      }).run(AddLabel.make({ id: selected, label }))
    },
    SettledAddLabel: ($, { id, label, reason }) => {
      if (reason === null) return $.model
      const labels = { ...$.model.labels, items: $.model.labels.items.filter((item) => item !== label) }
      return $.model.selected === id ? $.evolve({ labels, labelError: reason }) : $.evolve({ labels })
    },
    ClickedRemoveLabel: ($, { label }) => {
      const { selected, labels } = $.model
      if (selected === null || !labels.items.includes(label)) return $.model
      const index = labels.items.indexOf(label)
      return $.evolve({
        labels: { ...labels, items: labels.items.filter((item) => item !== label) },
        labelError: null
      }).run(RemoveLabel.make({ id: selected, label, index }))
    },
    SettledRemoveLabel: ($, { id, label, index, reason }) => {
      if (reason === null) return $.model
      const { labels } = $.model
      const items = labels.items.includes(label)
        ? labels.items
        : [...labels.items.slice(0, index), label, ...labels.items.slice(index)]
      const next = { ...labels, items }
      return $.model.selected === id ? $.evolve({ labels: next, labelError: reason }) : $.evolve({ labels: next })
    },
    LoadedRelated: ($, { id, hits }) =>
      id !== $.model.selected ? $.model : $.evolve({ related: { status: "loaded", hits, error: null } }),
    FailedLoadRelated: ($, { id, reason }) =>
      id !== $.model.selected ? $.model : $.evolve({ related: { status: "failed", hits: [], error: reason } }),
    ClickedRelatedHit: ($, { id, name }) =>
      $.emit(IssuesEvents.OpenedHelp({ query: $.model.detailTitle, hit: { id, name } }))
  },
  view: (h, m) => {
    const rowView = (row: Schema.Schema.Type<typeof Issue>) =>
      h.li.key(String(row.id)).children(
        h.button.attr("type", "button").attr("data-testid", "issue")
          .on("click", IssuesMessage.ClickedRow({ id: row.id }))
          .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
        h.button.attr("type", "button").attr("data-testid", "row-assign")
          .on("click", IssuesMessage.ClickedRowAssign({ id: row.id }))
          .children(`assign to ${m.user}`),
        m.filter === "open" && h.button.attr("type", "button").attr("data-testid", "row-close")
          .on("click", IssuesMessage.ClickedRowClose({ id: row.id }))
          .children("close")
      )

    const filterButton = (filter: "open" | "closed") =>
      h.button.attr("type", "button").attr("data-testid", `filter-${filter}`)
        .attr("aria-pressed", (m.filter === filter) ? "true" : "false")
        .on("click", IssuesMessage.ClickedFilter({ filter }))
        .children(filter === "open" ? "Open" : "Closed")

    const list = h.div.attr("data-testid", "list").children(
      m.list === "loading" && h.p.children(`loading ${m.filter} issues`),
      m.list === "failed" && h.p.attr("role", "alert").children(`list error: ${m.listError}`),
      m.list === "loaded" && h.ul.children(m.rows.map(rowView)),
      m.rowError !== null && h.p.attr("data-testid", "row-error").attr("role", "alert").children(`row error: ${m.rowError}`)
    )

    const id = m.selected
    const selectedView = id === null ? null : h.div.children(
      h.button.attr("type", "button").attr("data-testid", "retry")
        .on("click", IssuesMessage.ClickedRetry()).children("retry"),
      m.detail === "loading" && h.p.children(`loading #${id}`),
      m.detail === "notFound" && h.p.attr("role", "alert").children(`detail error: issue #${id} not found`),
      m.detail === "failed" && h.p.attr("role", "alert").children(`detail error: ${m.detailError}`),
      m.detail === "loaded" && h.div.children(
        h.h2.children(`#${id} ${m.detailTitle}`),
        h.p.children(m.detailBody)
      ),
      h.div.children(
        h.button.attr("type", "button").attr("data-testid", "assign")
          .on("click", IssuesMessage.ClickedAssign()).children(`assign to ${m.user}`),
        m.assignError !== null && h.p.attr("role", "alert").children(`assign error: ${m.assignError}`)
      ),
      h.div.children(
        h.input.attr("type", "text").attr("data-testid", "title-input").attr("aria-label", "New title")
          .value(m.titleDraft)
          .on("input", ({ value }) => IssuesMessage.UpdatedTitle({ title: value })),
        h.button.attr("type", "button").attr("data-testid", "rename")
          .on("click", IssuesMessage.ClickedRename()).children("rename"),
        m.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${m.renameError}`)
      ),
      h.div.children(
        h.button.attr("type", "button").attr("data-testid", "close")
          .on("click", IssuesMessage.ClickedClose()).children("close"),
        m.closeError !== null && h.p.attr("role", "alert").children(`close error: ${m.closeError}`)
      ),
      m.detail === "loaded" && h.section.attr("data-testid", "related").attr("aria-label", "Related help").children(
        m.related.status === "failed" && h.p.attr("role", "alert").children(`related help failed: ${m.related.error}`),
        (m.related.status === "idle" || m.related.status === "loading") && h.p.children("finding related help"),
        m.related.status === "loaded" && m.related.hits.length === 0 && h.p.children("no related help"),
        m.related.status === "loaded" && h.ul.children(m.related.hits.slice(0, 3).map((hit) =>
          h.li.key(String(hit.id)).children(
            h.button.attr("type", "button").attr("data-testid", "related-hit")
              .on("click", IssuesMessage.ClickedRelatedHit({ id: hit.id, name: hit.name }))
              .children(hit.name)
          )
        ))
      ),
      h.section.attr("aria-label", "Comments").children(
        h.div.attr("data-testid", "comments").children(
          m.comments.status === "loading" && h.p.children("loading comments"),
          m.comments.status === "failed" && h.p.attr("role", "alert").children(`comments error: ${m.comments.error}`),
          h.ul.children(m.comments.items.map((item) =>
            h.li.key(item.key).attr("data-testid", "comment")
              .children(`${item.author}: ${item.text}${item.sending ? " (sending…)" : ""}`)
          ))
        ),
        h.div.children(
          h.input.attr("type", "text").attr("data-testid", "comment-input").attr("aria-label", "Comment")
            .value(m.commentDraft)
            .on("input", ({ value }) => IssuesMessage.UpdatedComment({ text: value })),
          h.button.attr("type", "button").attr("data-testid", "post")
            .on("click", IssuesMessage.ClickedPost()).children("post"),
          m.postError !== null && h.p.attr("role", "alert").children(`post error: ${m.postError}`)
        )
      ),
      h.section.attr("aria-label", "Labels").children(
        h.div.attr("data-testid", "labels").children(
          m.labels.status === "loading" && h.p.children("loading labels"),
          m.labels.status === "failed" && h.p.attr("role", "alert").children(`labels error: ${m.labels.error}`),
          h.ul.children(m.labels.items.map((label) =>
            h.li.key(label).children(
              h.span.attr("data-testid", "label").children(label),
              h.button.attr("type", "button").attr("data-testid", "remove-label")
                .on("click", IssuesMessage.ClickedRemoveLabel({ label }))
                .children(`remove ${label}`)
            )
          ))
        ),
        h.div.children(
          h.input.attr("type", "text").attr("data-testid", "label-input").attr("aria-label", "Label")
            .value(m.labelDraft)
            .on("input", ({ value }) => IssuesMessage.UpdatedLabelDraft({ label: value })),
          h.button.attr("type", "button").attr("data-testid", "add-label")
            .on("click", IssuesMessage.ClickedAddLabel()).children("add label"),
          m.labelError !== null && h.p.attr("role", "alert").children(`label error: ${m.labelError}`)
        )
      )
    )

    return h.section.attr("aria-label", "Issues").children(
      h.div.children(
        h.label.children(
          "Current user ",
          h.input.attr("type", "text").attr("data-testid", "user").value(m.user)
            .on("input", ({ value }) => IssuesMessage.UpdatedUser({ user: value }))
        ),
        filterButton("open"),
        filterButton("closed")
      ),
      list,
      h.section.attr("data-testid", "detail").attr("aria-label", "Issue detail").children(
        id === null ? h.p.children("select an issue") : selectedView
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(
  LoadIssues.layer,
  LoadIssue.layer,
  LoadComments.layer,
  LoadLabels.layer,
  LoadRelated.layer,
  AssignIssue.layer,
  RenameIssue.layer,
  CloseIssue.layer,
  AddComment.layer,
  AddLabel.layer,
  RemoveLabel.layer
)))
