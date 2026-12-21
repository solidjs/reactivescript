import { Effect, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  addComment,
  addLabel,
  assign,
  closeIssue,
  fetchComments,
  fetchIssue,
  fetchIssues,
  fetchItem,
  fetchLabels,
  loadSettings,
  removeLabel,
  renameIssue,
  saveSettings,
  search
} from "./api.js"

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const Filter = Schema.Literals(["open", "closed"])
const Page = Schema.Literals(["issues", "help", "settings"])
const Phase = Schema.Literals(["loading", "loaded", "failed"])
const DetailPhase = Schema.Literals(["loading", "loaded", "notFound", "failed"])
const ItemPhase = Schema.Literals(["loading", "loaded", "notFound", "failed"])
const SearchPhase = Schema.Literals(["idle", "loading", "loaded", "failed"])
const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])

const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
const IssueRow = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  assignee: Schema.NullOr(Schema.String)
})
const Comment = Schema.Struct({ author: Schema.String, text: Schema.String })
const CommentRow = Schema.Struct({
  author: Schema.String,
  text: Schema.String,
  pending: Schema.Boolean
})
const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
const Item = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })
const Detail = Schema.Struct({ id: Schema.Number, title: Schema.String, body: Schema.String })

const IssuesState = Schema.Struct({
  user: Schema.String,
  filter: Filter,
  list: Schema.Struct({ phase: Phase, rows: Schema.Array(IssueRow), error: Schema.String }),
  // The selected issue, and counters that restart its reads: `seq` on every
  // selection, `detailSeq` on a detail retry.
  selected: Schema.NullOr(Schema.Number),
  seq: Schema.Number,
  detailSeq: Schema.Number,
  detailPhase: DetailPhase,
  detail: Schema.NullOr(Detail),
  loadedTitle: Schema.String,
  detailError: Schema.String,
  titleInput: Schema.String,
  renameError: Schema.String,
  assignError: Schema.String,
  closeError: Schema.String,
  rowError: Schema.String,
  comments: Schema.Struct({ phase: Phase, rows: Schema.Array(CommentRow), error: Schema.String }),
  commentInput: Schema.String,
  postError: Schema.String,
  labels: Schema.Struct({ phase: Phase, rows: Schema.Array(Schema.String), error: Schema.String }),
  labelInput: Schema.String,
  labelError: Schema.String,
  related: Schema.Struct({ phase: Phase, hits: Schema.Array(Hit), error: Schema.String })
})
type IssuesT = typeof IssuesState.Type

const HelpState = Schema.Struct({
  query: Schema.String,
  searchPhase: SearchPhase,
  searchedQuery: Schema.String,
  hits: Schema.Array(Hit),
  searchError: Schema.String,
  selected: Schema.NullOr(Schema.Number),
  itemSeq: Schema.Number,
  itemPhase: ItemPhase,
  item: Schema.NullOr(Item),
  itemError: Schema.String
})
type HelpT = typeof HelpState.Type

const SettingsState = Schema.Struct({
  seq: Schema.Number,
  loadPhase: Phase,
  loadError: Schema.String,
  saved: Schema.NullOr(Settings),
  draft: Schema.NullOr(Settings),
  saving: Schema.NullOr(Settings),
  saveError: Schema.String
})
type SettingsT = typeof SettingsState.Type

const AppModel = Schema.Struct({
  page: Page,
  openCount: Schema.NullOr(Schema.Number),
  issues: IssuesState,
  help: HelpState,
  settings: SettingsState
})
type AppModel = typeof AppModel.Type
type IssueRowT = typeof IssueRow.Type

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

const AppMessage = UiSchema.TaggedEnum({
  // Tabs
  ClickedTab: { page: Page },

  // Issues: the list
  UpdatedUser: { name: Schema.String },
  ClickedFilter: { filter: Filter },
  LoadedList: { filter: Filter, rows: Schema.Array(IssueRow) },
  FailedList: { filter: Filter, message: Schema.String },

  // Issues: the detail
  ClickedIssue: { id: Schema.Number },
  LoadedDetail: { id: Schema.Number, title: Schema.String, body: Schema.String },
  NotFoundDetail: { id: Schema.Number },
  FailedDetail: { id: Schema.Number, message: Schema.String },
  ClickedRetryDetail: {},
  UpdatedTitleInput: { title: Schema.String },

  // Issues: assign, rename, close
  ClickedAssign: {},
  ClickedRowAssign: { id: Schema.Number },
  DeclinedAssign: {
    id: Schema.Number,
    prev: Schema.NullOr(Schema.String),
    row: Schema.Boolean,
    message: Schema.String
  },
  AcceptedAssign: {},
  ClickedRename: {},
  DeclinedRename: { id: Schema.Number, prevTitle: Schema.String, message: Schema.String },
  AcceptedRename: {},
  ClickedClose: {},
  ClickedRowClose: { id: Schema.Number },
  DeclinedClose: {
    id: Schema.Number,
    index: Schema.Number,
    row: Schema.NullOr(IssueRow),
    fromRow: Schema.Boolean,
    message: Schema.String
  },
  AcceptedClose: {},

  // Issues: comments
  LoadedComments: { id: Schema.Number, rows: Schema.Array(Comment) },
  FailedComments: { id: Schema.Number, message: Schema.String },
  UpdatedCommentInput: { text: Schema.String },
  ClickedPost: {},
  AcceptedPost: { id: Schema.Number, author: Schema.String, text: Schema.String },
  DeclinedPost: { id: Schema.Number, author: Schema.String, text: Schema.String, message: Schema.String },

  // Issues: labels
  LoadedLabels: { id: Schema.Number, rows: Schema.Array(Schema.String) },
  FailedLabels: { id: Schema.Number, message: Schema.String },
  UpdatedLabelInput: { label: Schema.String },
  ClickedAddLabel: {},
  AcceptedAddLabel: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  DeclinedAddLabel: { id: Schema.Number, label: Schema.String, message: Schema.String },
  ClickedRemoveLabel: { label: Schema.String },
  AcceptedRemoveLabel: { id: Schema.Number, labels: Schema.Array(Schema.String) },
  DeclinedRemoveLabel: {
    id: Schema.Number,
    label: Schema.String,
    index: Schema.Number,
    message: Schema.String
  },

  // Issues: related help
  LoadedRelated: { title: Schema.String, hits: Schema.Array(Hit) },
  FailedRelated: { title: Schema.String, message: Schema.String },
  ClickedRelatedHit: { id: Schema.Number, title: Schema.String },

  // Help
  UpdatedQuery: { query: Schema.String },
  LoadedSearch: { query: Schema.String, hits: Schema.Array(Hit) },
  FailedSearch: { query: Schema.String, message: Schema.String },
  ClickedHit: { id: Schema.Number },
  LoadedItem: { id: Schema.Number, name: Schema.String, blurb: Schema.String },
  NotFoundItem: { id: Schema.Number },
  FailedItem: { id: Schema.Number, message: Schema.String },
  ClickedRetryItem: {},

  // Settings
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensity: {},
  ClickedSave: {},
  LoadedSettings: { settings: Settings },
  FailedSettings: { message: Schema.String },
  ClickedRetryLoad: {},
  SavedSettings: { settings: Settings },
  FailedSave: { message: Schema.String }
})

// ---------------------------------------------------------------------------
// Commands: the writes. Each one answers with the message that settles it.
// ---------------------------------------------------------------------------

const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** Runs a promise-based call; a rejection becomes its message. */
const settle = <A, M1, M2>(
  run: () => Promise<A>,
  onOk: (value: A) => M1,
  onErr: (message: string) => M2
): Effect.Effect<M1 | M2> => Effect.tryPromise({ try: run, catch: errorText }).pipe(
  Effect.match({ onSuccess: onOk, onFailure: onErr })
)

const AssignIssue = Command.make("issues.assign", {
  args: { id: Schema.Number, user: Schema.String, prev: Schema.NullOr(Schema.String), row: Schema.Boolean }
}, ({ id, user, prev, row }) =>
  settle(
    () => assign(id, user),
    () => AppMessage.AcceptedAssign(),
    (message) => AppMessage.DeclinedAssign({ id, prev, row, message })
  ))

const RenameIssue = Command.make("issues.rename", {
  args: { id: Schema.Number, title: Schema.String, prevTitle: Schema.String }
}, ({ id, title, prevTitle }) =>
  settle(
    () => renameIssue(id, title),
    () => AppMessage.AcceptedRename(),
    (message) => AppMessage.DeclinedRename({ id, prevTitle, message })
  ))

const CloseIssue = Command.make("issues.close", {
  args: {
    id: Schema.Number,
    index: Schema.Number,
    row: Schema.NullOr(IssueRow),
    fromRow: Schema.Boolean
  }
}, ({ id, index, row, fromRow }) =>
  settle(
    () => closeIssue(id),
    () => AppMessage.AcceptedClose(),
    (message) => AppMessage.DeclinedClose({ id, index, row, fromRow, message })
  ))

const PostComment = Command.make("issues.postComment", {
  args: { id: Schema.Number, author: Schema.String, text: Schema.String }
}, ({ id, author, text }) =>
  settle(
    () => addComment(id, author, text),
    () => AppMessage.AcceptedPost({ id, author, text }),
    (message) => AppMessage.DeclinedPost({ id, author, text, message })
  ))

const AddLabel = Command.make("issues.addLabel", {
  args: { id: Schema.Number, label: Schema.String }
}, ({ id, label }) =>
  settle(
    () => addLabel(id, label),
    (labels) => AppMessage.AcceptedAddLabel({ id, labels }),
    (message) => AppMessage.DeclinedAddLabel({ id, label, message })
  ))

const RemoveLabel = Command.make("issues.removeLabel", {
  args: { id: Schema.Number, label: Schema.String, index: Schema.Number }
}, ({ id, label, index }) =>
  settle(
    () => removeLabel(id, label),
    (labels) => AppMessage.AcceptedRemoveLabel({ id, labels }),
    (message) => AppMessage.DeclinedRemoveLabel({ id, label, index, message })
  ))

const SaveSettings = Command.make("settings.save", {
  args: { settings: Settings }
}, ({ settings }) =>
  settle(
    () => saveSettings(settings),
    (saved) => AppMessage.SavedSettings({ settings: saved }),
    (message) => AppMessage.FailedSave({ message })
  ))

// ---------------------------------------------------------------------------
// Pure helpers for the Model
// ---------------------------------------------------------------------------

const freshIssues = (): IssuesT => ({
  user: "guest",
  filter: "open",
  list: { phase: "loading", rows: [], error: "" },
  selected: null,
  seq: 0,
  detailSeq: 0,
  detailPhase: "loading",
  detail: null,
  loadedTitle: "",
  detailError: "",
  titleInput: "",
  renameError: "",
  assignError: "",
  closeError: "",
  rowError: "",
  comments: { phase: "loading", rows: [], error: "" },
  commentInput: "",
  postError: "",
  labels: { phase: "loading", rows: [], error: "" },
  labelInput: "",
  labelError: "",
  related: { phase: "loading", hits: [], error: "" }
})

const freshHelp = (): HelpT => ({
  query: "",
  searchPhase: "idle",
  searchedQuery: "",
  hits: [],
  searchError: "",
  selected: null,
  itemSeq: 0,
  itemPhase: "loading",
  item: null,
  itemError: ""
})

const freshSettings = (): SettingsT => ({
  seq: 0,
  loadPhase: "loading",
  loadError: "",
  saved: null,
  draft: null,
  saving: null,
  saveError: ""
})

const setIssues = (m: AppModel, patch: Partial<IssuesT>): AppModel => ({
  ...m,
  issues: { ...m.issues, ...patch }
})
const setHelp = (m: AppModel, patch: Partial<HelpT>): AppModel => ({
  ...m,
  help: { ...m.help, ...patch }
})
const setSettings = (m: AppModel, patch: Partial<SettingsT>): AppModel => ({
  ...m,
  settings: { ...m.settings, ...patch }
})

const rowAssignee = (rows: ReadonlyArray<IssueRowT>, id: number): string | null =>
  rows.find((row) => row.id === id)?.assignee ?? null

const setAssignee = (m: AppModel, id: number, assignee: string | null): AppModel =>
  setIssues(m, {
    list: {
      ...m.issues.list,
      rows: m.issues.list.rows.map((row) => row.id === id ? { ...row, assignee } : row)
    }
  })

const setTitle = (m: AppModel, id: number, title: string): AppModel => {
  const detail = m.issues.detail
  return setIssues(m, {
    list: {
      ...m.issues.list,
      rows: m.issues.list.rows.map((row) => row.id === id ? { ...row, title } : row)
    },
    detail: detail !== null && detail.id === id ? { ...detail, title } : detail
  })
}

/** Takes an open issue out of the open list, and takes one off the count. */
const takeOutOfOpenList = (m: AppModel, id: number): {
  model: AppModel
  index: number
  row: IssueRowT | null
} => {
  const i = m.issues
  const index = i.list.rows.findIndex((row) => row.id === id)
  if (i.filter !== "open" || index === -1) return { model: m, index: -1, row: null }
  const row = i.list.rows[index]
  return {
    model: setIssues(
      { ...m, openCount: m.openCount === null ? null : m.openCount - 1 },
      { list: { ...i.list, rows: i.list.rows.filter((r) => r.id !== id) } }
    ),
    index,
    row
  }
}

const selectIssue = (m: AppModel, id: number): AppModel =>
  setIssues(m, {
    selected: id,
    seq: m.issues.seq + 1,
    detailPhase: "loading",
    detail: null,
    loadedTitle: "",
    detailError: "",
    titleInput: "",
    renameError: "",
    assignError: "",
    closeError: "",
    comments: { phase: "loading", rows: [], error: "" },
    commentInput: "",
    postError: "",
    labels: { phase: "loading", rows: [], error: "" },
    labelInput: "",
    labelError: "",
    related: { phase: "loading", hits: [], error: "" }
  })

const validName = (name: string): boolean => name.trim() !== "" && name.length <= 20

const nameError = (name: string): string =>
  name.trim() === ""
    ? "Display name is required"
    : name.length > 20
    ? `Display name must be at most 20 characters, not ${name.length}`
    : ""

const formatSettings = (s: typeof Settings.Type): string => `${s.name} · ${s.theme} · ${s.density}`

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

export const App = Html.component({
  name: "App",
  model: AppModel,
  message: AppMessage
}).make({
  init: (): AppModel => ({
    page: "issues",
    openCount: null,
    issues: freshIssues(),
    help: freshHelp(),
    settings: freshSettings()
  }),

  update: {
    ClickedTab: ($, { page }) => {
      const m = $.model
      if (page === m.page) return m
      // Leaving a page discards it: entering one starts it afresh.
      return {
        ...m,
        page,
        issues: page === "issues" ? freshIssues() : m.issues,
        help: page === "help" ? freshHelp() : m.help,
        settings: page === "settings" ? freshSettings() : m.settings
      }
    },

    // -- list ---------------------------------------------------------------
    UpdatedUser: ($, { name }) => setIssues($.model, { user: name }),

    ClickedFilter: ($, { filter }) => {
      if (filter === $.model.issues.filter) return $.model
      return setIssues($.model, { filter, list: { phase: "loading", rows: [], error: "" } })
    },

    LoadedList: ($, { filter, rows }) => {
      const m = $.model
      if (m.page !== "issues" || filter !== m.issues.filter) return m
      return {
        ...setIssues(m, { list: { phase: "loaded", rows, error: "" } }),
        openCount: filter === "open" ? rows.length : m.openCount
      }
    },

    FailedList: ($, { filter, message }) => {
      const m = $.model
      if (m.page !== "issues" || filter !== m.issues.filter) return m
      return setIssues(m, { list: { phase: "failed", rows: [], error: message } })
    },

    // -- detail -------------------------------------------------------------
    ClickedIssue: ($, { id }) => selectIssue($.model, id),

    LoadedDetail: ($, { id, title, body }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, {
        detailPhase: "loaded",
        detail: { id, title, body },
        loadedTitle: title,
        detailError: "",
        related: { phase: "loading", hits: [], error: "" }
      })
    },

    NotFoundDetail: ($, { id }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { detailPhase: "notFound", detail: null, detailError: `issue #${id} not found` })
    },

    FailedDetail: ($, { id, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { detailPhase: "failed", detail: null, detailError: message })
    },

    ClickedRetryDetail: ($) => {
      const m = $.model
      if (m.issues.selected === null) return m
      return setIssues(m, {
        detailSeq: m.issues.detailSeq + 1,
        detailPhase: "loading",
        detail: null,
        loadedTitle: "",
        detailError: "",
        related: { phase: "loading", hits: [], error: "" }
      })
    },

    UpdatedTitleInput: ($, { title }) => setIssues($.model, { titleInput: title }),

    // -- assign -------------------------------------------------------------
    ClickedAssign: ($) => {
      const m = $.model
      const i = m.issues
      if (i.selected === null) return m
      const id = i.selected
      const prev = rowAssignee(i.list.rows, id)
      return $.set(setIssues(setAssignee(m, id, i.user), { assignError: "" })).run(
        AssignIssue.make({ id, user: i.user, prev, row: false })
      )
    },

    ClickedRowAssign: ($, { id }) => {
      const m = $.model
      const i = m.issues
      const prev = rowAssignee(i.list.rows, id)
      return $.set(setIssues(setAssignee(m, id, i.user), { rowError: "" })).run(
        AssignIssue.make({ id, user: i.user, prev, row: true })
      )
    },

    DeclinedAssign: ($, { id, prev, row, message }) => {
      const m = $.model
      const reverted = setAssignee(m, id, prev)
      if (row) return setIssues(reverted, { rowError: message })
      return m.issues.selected === id
        ? setIssues(reverted, { assignError: message })
        : reverted
    },

    AcceptedAssign: ($) => $.model,

    // -- rename -------------------------------------------------------------
    ClickedRename: ($) => {
      const m = $.model
      const i = m.issues
      const title = i.titleInput.trim()
      if (i.selected === null || i.detail === null || i.detailPhase !== "loaded" || title === "") {
        return m
      }
      const id = i.selected
      const prevTitle = i.detail.title
      return $.set(setIssues(setTitle(m, id, title), { renameError: "" })).run(
        RenameIssue.make({ id, title, prevTitle })
      )
    },

    DeclinedRename: ($, { id, prevTitle, message }) => {
      const m = $.model
      const reverted = setTitle(m, id, prevTitle)
      return setIssues(reverted, {
        renameError: m.issues.selected === id ? message : m.issues.renameError
      })
    },

    AcceptedRename: ($) => $.model,

    // -- close --------------------------------------------------------------
    ClickedClose: ($) => {
      const m = $.model
      if (m.issues.selected === null) return m
      const id = m.issues.selected
      const taken = takeOutOfOpenList(m, id)
      return $.set(setIssues(taken.model, { closeError: "" })).run(
        CloseIssue.make({ id, index: taken.index, row: taken.row, fromRow: false })
      )
    },

    ClickedRowClose: ($, { id }) => {
      const m = $.model
      const taken = takeOutOfOpenList(m, id)
      return $.set(setIssues(taken.model, { rowError: "" })).run(
        CloseIssue.make({ id, index: taken.index, row: taken.row, fromRow: true })
      )
    },

    DeclinedClose: ($, { id, index, row, fromRow, message }) => {
      const m = $.model
      let next = m
      if (row !== null) {
        // The row was taken out, so the count goes back up.
        next = { ...m, openCount: m.openCount === null ? null : m.openCount + 1 }
        const list = next.issues.list
        if (list.phase === "loaded" && next.issues.filter === "open" && !list.rows.some((r) => r.id === row.id)) {
          const rows = [...list.rows]
          rows.splice(Math.min(index, rows.length), 0, row)
          next = setIssues(next, { list: { ...list, rows } })
        }
      }
      if (fromRow) return setIssues(next, { rowError: message })
      return setIssues(next, {
        closeError: m.issues.selected === id ? message : m.issues.closeError
      })
    },

    AcceptedClose: ($) => $.model,

    // -- comments -----------------------------------------------------------
    LoadedComments: ($, { id, rows }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      // A post may still be on its way: keep its pending row after the list.
      const pending = m.issues.comments.rows.filter((c) => c.pending)
      return setIssues(m, {
        comments: {
          phase: "loaded",
          rows: [...rows.map((c) => ({ ...c, pending: false })), ...pending],
          error: ""
        }
      })
    },

    FailedComments: ($, { id, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { comments: { phase: "failed", rows: [], error: message } })
    },

    UpdatedCommentInput: ($, { text }) => setIssues($.model, { commentInput: text }),

    ClickedPost: ($) => {
      const m = $.model
      const i = m.issues
      const text = i.commentInput.trim()
      if (i.selected === null || text === "") return m
      const id = i.selected
      const rows = [...i.comments.rows, { author: i.user, text, pending: true }]
      return $.set(setIssues(m, {
        comments: { ...i.comments, rows },
        commentInput: "",
        postError: ""
      })).run(PostComment.make({ id, author: i.user, text }))
    },

    AcceptedPost: ($, { id, author, text }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      const at = m.issues.comments.rows.findIndex((c) => c.pending && c.author === author && c.text === text)
      if (at === -1) return m
      const rows = m.issues.comments.rows.map((c, k) => k === at ? { ...c, pending: false } : c)
      return setIssues(m, { comments: { ...m.issues.comments, rows } })
    },

    DeclinedPost: ($, { id, author, text, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      const at = m.issues.comments.rows.findIndex((c) => c.pending && c.author === author && c.text === text)
      const rows = m.issues.comments.rows.filter((_, k) => k !== at)
      return setIssues(m, { comments: { ...m.issues.comments, rows }, postError: message })
    },

    // -- labels -------------------------------------------------------------
    LoadedLabels: ($, { id, rows }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { labels: { phase: "loaded", rows, error: "" } })
    },

    FailedLabels: ($, { id, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { labels: { phase: "failed", rows: [], error: message } })
    },

    UpdatedLabelInput: ($, { label }) => setIssues($.model, { labelInput: label }),

    ClickedAddLabel: ($) => {
      const m = $.model
      const i = m.issues
      const label = i.labelInput.trim()
      if (
        i.selected === null ||
        i.labels.phase !== "loaded" ||
        label === "" ||
        i.labels.rows.includes(label)
      ) {
        return m
      }
      const id = i.selected
      return $.set(setIssues(m, {
        labels: { ...i.labels, rows: [...i.labels.rows, label] },
        labelInput: "",
        labelError: ""
      })).run(AddLabel.make({ id, label }))
    },

    AcceptedAddLabel: ($, { id, labels }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { labels: { ...m.issues.labels, rows: labels } })
    },

    DeclinedAddLabel: ($, { id, label, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, {
        labels: { ...m.issues.labels, rows: m.issues.labels.rows.filter((l) => l !== label) },
        labelError: message
      })
    },

    ClickedRemoveLabel: ($, { label }) => {
      const m = $.model
      const i = m.issues
      const index = i.labels.rows.indexOf(label)
      if (i.selected === null || i.labels.phase !== "loaded" || index === -1) return m
      const id = i.selected
      return $.set(setIssues(m, {
        labels: { ...i.labels, rows: i.labels.rows.filter((l) => l !== label) },
        labelError: ""
      })).run(RemoveLabel.make({ id, label, index }))
    },

    AcceptedRemoveLabel: ($, { id, labels }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      return setIssues(m, { labels: { ...m.issues.labels, rows: labels } })
    },

    DeclinedRemoveLabel: ($, { id, label, index, message }) => {
      const m = $.model
      if (m.issues.selected !== id) return m
      const rows = [...m.issues.labels.rows]
      if (!rows.includes(label)) rows.splice(Math.min(index, rows.length), 0, label)
      return setIssues(m, { labels: { ...m.issues.labels, rows }, labelError: message })
    },

    // -- related help ------------------------------------------------------
    LoadedRelated: ($, { title, hits }) => {
      const m = $.model
      if (m.issues.detailPhase !== "loaded" || title !== m.issues.loadedTitle) return m
      return setIssues(m, { related: { phase: "loaded", hits, error: "" } })
    },

    FailedRelated: ($, { title, message }) => {
      const m = $.model
      if (m.issues.detailPhase !== "loaded" || title !== m.issues.loadedTitle) return m
      return setIssues(m, { related: { phase: "failed", hits: [], error: message } })
    },

    ClickedRelatedHit: ($, { id, title }) => ({
      ...$.model,
      page: "help" as const,
      help: {
        ...freshHelp(),
        query: title,
        searchPhase: title.length >= 2 ? "loading" as const : "idle" as const,
        selected: id,
        itemSeq: 1,
        itemPhase: "loading" as const
      }
    }),

    // -- help ---------------------------------------------------------------
    UpdatedQuery: ($, { query }) => {
      const m = $.model
      if (query.length < 2) {
        return setHelp(m, { query, searchPhase: "idle", searchedQuery: "", hits: [], searchError: "" })
      }
      // Results already on screen stay until the new ones replace them.
      return setHelp(m, { query, searchPhase: "loading", searchError: "" })
    },

    LoadedSearch: ($, { query, hits }) => {
      const m = $.model
      if (query !== m.help.query) return m
      return setHelp(m, { searchPhase: "loaded", searchedQuery: query, hits, searchError: "" })
    },

    FailedSearch: ($, { query, message }) => {
      const m = $.model
      if (query !== m.help.query) return m
      return setHelp(m, { searchPhase: "failed", searchedQuery: query, hits: [], searchError: message })
    },

    ClickedHit: ($, { id }) => {
      const m = $.model
      return setHelp(m, {
        selected: id,
        itemSeq: m.help.itemSeq + 1,
        itemPhase: "loading",
        item: null,
        itemError: ""
      })
    },

    LoadedItem: ($, { id, name, blurb }) => {
      const m = $.model
      if (m.help.selected !== id) return m
      return setHelp(m, { itemPhase: "loaded", item: { id, name, blurb }, itemError: "" })
    },

    NotFoundItem: ($, { id }) => {
      const m = $.model
      if (m.help.selected !== id) return m
      return setHelp(m, { itemPhase: "notFound", item: null })
    },

    FailedItem: ($, { id, message }) => {
      const m = $.model
      if (m.help.selected !== id) return m
      return setHelp(m, { itemPhase: "failed", item: null, itemError: message })
    },

    ClickedRetryItem: ($) => {
      const m = $.model
      if (m.help.selected === null) return m
      return setHelp(m, {
        itemSeq: m.help.itemSeq + 1,
        itemPhase: "loading",
        item: null,
        itemError: ""
      })
    },

    // -- settings -----------------------------------------------------------
    UpdatedName: ($, { name }) => {
      const m = $.model
      if (m.settings.draft === null) return m
      return setSettings(m, { draft: { ...m.settings.draft, name } })
    },

    ClickedTheme: ($, { theme }) => {
      const m = $.model
      if (m.settings.draft === null) return m
      return setSettings(m, { draft: { ...m.settings.draft, theme } })
    },

    ClickedDensity: ($) => {
      const m = $.model
      const draft = m.settings.draft
      if (draft === null) return m
      const density = draft.density === "compact" ? "comfortable" : "compact"
      return setSettings(m, { draft: { ...draft, density } })
    },

    ClickedSave: ($) => {
      const m = $.model
      const draft = m.settings.draft
      if (draft === null || !validName(draft.name)) return m
      return $.set(setSettings(m, { saving: draft, saveError: "" })).run(
        SaveSettings.make({ settings: draft })
      )
    },

    LoadedSettings: ($, { settings }) =>
      setSettings($.model, {
        loadPhase: "loaded",
        loadError: "",
        saved: settings,
        draft: settings,
        saving: null,
        saveError: ""
      }),

    FailedSettings: ($, { message }) =>
      setSettings($.model, { loadPhase: "failed", loadError: message }),

    ClickedRetryLoad: ($) =>
      setSettings($.model, {
        seq: $.model.settings.seq + 1,
        loadPhase: "loading",
        loadError: ""
      }),

    SavedSettings: ($, { settings }) => {
      const m = $.model
      if (m.settings.saving === null) return m
      return setSettings(m, { saved: settings, saving: null, saveError: "" })
    },

    FailedSave: ($, { message }) => {
      const m = $.model
      if (m.settings.saving === null) return m
      return setSettings(m, { saving: null, saveError: message })
    }
  },

  // Reads run while the page or selection asks for them. A read stops when
  // its key changes or the page is left, so a stale answer never lands.
  subscriptions: ({ model }) => {
    const i = model.issues
    const h = model.help
    const s = model.settings
    const sel = i.selected
    const onIssues = model.page === "issues"
    return [
      onIssues && Subscription.make("issues.list", i.filter, (filter) =>
        Stream.fromEffect(settle(
          () => fetchIssues(filter),
          (rows) => AppMessage.LoadedList({ filter, rows }),
          (message) => AppMessage.FailedList({ filter, message })
        ))),

      onIssues && sel !== null && Subscription.make("issues.detail", [sel, i.seq, i.detailSeq], ([id]) =>
        Stream.fromEffect(settle(
          () => fetchIssue(id),
          (issue) => issue === null
            ? AppMessage.NotFoundDetail({ id })
            : AppMessage.LoadedDetail({ id, title: issue.title, body: issue.body }),
          (message) => AppMessage.FailedDetail({ id, message })
        ))),

      onIssues && sel !== null && Subscription.make("issues.comments", [sel, i.seq], ([id]) =>
        Stream.fromEffect(settle(
          () => fetchComments(id),
          (rows) => AppMessage.LoadedComments({ id, rows }),
          (message) => AppMessage.FailedComments({ id, message })
        ))),

      onIssues && sel !== null && Subscription.make("issues.labels", [sel, i.seq], ([id]) =>
        Stream.fromEffect(settle(
          () => fetchLabels(id),
          (rows) => AppMessage.LoadedLabels({ id, rows }),
          (message) => AppMessage.FailedLabels({ id, message })
        ))),

      onIssues && sel !== null && i.detailPhase === "loaded" &&
        Subscription.make("issues.related", [i.loadedTitle, sel, i.seq, i.detailSeq], ([title]) =>
          Stream.fromEffect(settle(
            () => search(title),
            (hits) => AppMessage.LoadedRelated({ title, hits }),
            (message) => AppMessage.FailedRelated({ title, message })
          ))),

      model.page === "help" && h.query.length >= 2 &&
        Subscription.make("help.search", h.query, (query) =>
          Stream.fromEffect(settle(
            () => search(query),
            (hits) => AppMessage.LoadedSearch({ query, hits }),
            (message) => AppMessage.FailedSearch({ query, message })
          ))),

      model.page === "help" && h.selected !== null &&
        Subscription.make("help.item", [h.selected, h.itemSeq], ([id]) =>
          Stream.fromEffect(settle(
            () => fetchItem(id),
            (item) => item === null
              ? AppMessage.NotFoundItem({ id })
              : AppMessage.LoadedItem({ id, name: item.name, blurb: item.blurb }),
            (message) => AppMessage.FailedItem({ id, message })
          ))),

      model.page === "settings" &&
        Subscription.make("settings.load", s.seq, () =>
          Stream.fromEffect(settle(
            () => loadSettings(),
            (settings) => AppMessage.LoadedSettings({ settings }),
            (message) => AppMessage.FailedSettings({ message })
          )))
    ]
  },

  view: (h, m) => {
    const i = m.issues
    const hp = m.help
    const s = m.settings

    const tab = (page: typeof Page.Type, testid: string, label: string) =>
      h.button
        .attr("data-testid", testid)
        .attr("aria-pressed", `${m.page === page}`)
        .on("click", AppMessage.ClickedTab({ page }))
        .children(label)

    // -- issues -------------------------------------------------------------
    const listBody = i.list.phase === "loading"
      ? h.p(`loading ${i.filter} issues`)
      : i.list.phase === "failed"
      ? h.p(`list error: ${i.list.error}`)
      : h.ul(i.list.rows.map((row) =>
        h.li.key(`${row.id}`).children(
          h.button
            .attr("data-testid", "issue")
            .on("click", AppMessage.ClickedIssue({ id: row.id }))
            .children(`#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`),
          h.button
            .attr("data-testid", "row-assign")
            .on("click", AppMessage.ClickedRowAssign({ id: row.id }))
            .children(`assign to ${i.user}`),
          i.filter === "open"
            ? h.button
              .attr("data-testid", "row-close")
              .on("click", AppMessage.ClickedRowClose({ id: row.id }))
              .children("close")
            : null
        )
      ))

    const commentsBody = h.div(
      i.comments.phase === "loading"
        ? h.p("loading comments")
        : i.comments.phase === "failed"
        ? h.p.attr("role", "alert").children(`comments error: ${i.comments.error}`)
        : null,
      h.ul(i.comments.rows.map((c, k) =>
        h.li.key(`${k}`).attr("data-testid", "comment").children(
          `${c.author}: ${c.text}${c.pending ? " (sending…)" : ""}`
        )
      ))
    )

    const labelsBody = i.labels.phase === "loading"
      ? "loading labels"
      : i.labels.phase === "failed"
      ? `labels error: ${i.labels.error}`
      : h.ul(i.labels.rows.map((label) =>
        h.li.key(label).children(
          h.span.attr("data-testid", "label").children(label),
          h.button
            .attr("data-testid", "remove-label")
            .on("click", AppMessage.ClickedRemoveLabel({ label }))
            .children(`remove ${label}`)
        )
      ))

    const relatedBody = i.related.phase === "loading"
      ? "finding related help"
      : i.related.phase === "failed"
      ? `related help failed: ${i.related.error}`
      : i.related.hits.length === 0
      ? "no related help"
      : h.div(i.related.hits.slice(0, 3).map((hit) =>
        h.button
          .key(`${hit.id}`)
          .attr("data-testid", "related-hit")
          .on("click", AppMessage.ClickedRelatedHit({ id: hit.id, title: i.loadedTitle }))
          .children(hit.name)
      ))

    const detailView = (id: number) => {
      const heading = i.detailPhase === "loading"
        ? h.p(`loading #${id}`)
        : i.detailPhase === "loaded" && i.detail !== null
        ? h.div(h.h2(`#${i.detail.id} ${i.detail.title}`), h.p(i.detail.body))
        : h.p.attr("role", "alert").children(`detail error: ${i.detailError}`)
      return h.div(
        heading,
        h.button.attr("data-testid", "retry").on("click", AppMessage.ClickedRetryDetail()).children("retry"),
        h.div(
          h.button
            .attr("data-testid", "assign")
            .on("click", AppMessage.ClickedAssign())
            .children(`assign to ${i.user}`),
          i.assignError === "" ? null : h.p.attr("role", "alert").children(`assign error: ${i.assignError}`)
        ),
        h.div(
          h.input
            .attr("data-testid", "title-input")
            .attr("aria-label", "New title")
            .value(i.titleInput)
            .on("input", ({ value }) => AppMessage.UpdatedTitleInput({ title: value })),
          h.button.attr("data-testid", "rename").on("click", AppMessage.ClickedRename()).children("rename"),
          i.renameError === "" ? null : h.p.attr("role", "alert").children(`rename error: ${i.renameError}`)
        ),
        h.div(
          h.button.attr("data-testid", "close").on("click", AppMessage.ClickedClose()).children("close"),
          i.closeError === "" ? null : h.p.attr("role", "alert").children(`close error: ${i.closeError}`)
        ),
        h.section.attr("data-testid", "comments").children(commentsBody),
        h.div(
          h.input
            .attr("data-testid", "comment-input")
            .attr("aria-label", "Comment")
            .value(i.commentInput)
            .on("input", ({ value }) => AppMessage.UpdatedCommentInput({ text: value })),
          h.button.attr("data-testid", "post").on("click", AppMessage.ClickedPost()).children("post"),
          i.postError === "" ? null : h.p.attr("role", "alert").children(`post error: ${i.postError}`)
        ),
        h.section.attr("data-testid", "labels").children(labelsBody),
        h.div(
          h.input
            .attr("data-testid", "label-input")
            .attr("aria-label", "Label")
            .value(i.labelInput)
            .on("input", ({ value }) => AppMessage.UpdatedLabelInput({ label: value })),
          h.button.attr("data-testid", "add-label").on("click", AppMessage.ClickedAddLabel()).children("add label"),
          i.labelError === "" ? null : h.p.attr("role", "alert").children(`label error: ${i.labelError}`)
        ),
        i.detailPhase === "loaded" && i.detail !== null
          ? h.section.attr("data-testid", "related").children(relatedBody)
          : null
      )
    }

    const issuesPage = h.div(
      h.div(
        h.input
          .attr("data-testid", "user")
          .attr("aria-label", "Current user")
          .value(i.user)
          .on("input", ({ value }) => AppMessage.UpdatedUser({ name: value })),
        h.button
          .attr("data-testid", "filter-open")
          .attr("aria-pressed", `${i.filter === "open"}`)
          .on("click", AppMessage.ClickedFilter({ filter: "open" }))
          .children("Open"),
        h.button
          .attr("data-testid", "filter-closed")
          .attr("aria-pressed", `${i.filter === "closed"}`)
          .on("click", AppMessage.ClickedFilter({ filter: "closed" }))
          .children("Closed")
      ),
      h.div.attr("data-testid", "list").children(listBody),
      h.div.attr("data-testid", "row-error").children(i.rowError === "" ? "" : `row error: ${i.rowError}`),
      h.section.attr("data-testid", "detail").children(
        i.selected === null ? h.p("select an issue") : detailView(i.selected)
      )
    )

    // -- help ---------------------------------------------------------------
    const resultsStatus = hp.query.length === 0
      ? ""
      : hp.query.length < 2
      ? `too short: ${hp.query}`
      : hp.searchPhase === "failed"
      ? `search failed: ${hp.searchError}`
      : hp.searchPhase === "loading"
      ? "searching…"
      : `${hp.hits.length} results for ${hp.searchedQuery}`

    const helpPage = h.div(
      h.input
        .attr("data-testid", "query")
        .attr("aria-label", "Search help")
        .value(hp.query)
        .on("input", ({ value }) => AppMessage.UpdatedQuery({ query: value })),
      h.div.attr("data-testid", "results").children(
        h.p(resultsStatus),
        hp.query.length >= 2 && hp.searchPhase !== "failed"
          ? h.ul(hp.hits.map((hit) =>
            h.li.key(`${hit.id}`).children(
              h.button
                .attr("data-testid", "hit")
                .on("click", AppMessage.ClickedHit({ id: hit.id }))
                .children(`${hp.selected === hit.id ? "> " : ""}${hit.name}`)
            )
          ))
          : null
      ),
      h.div.attr("data-testid", "item").children(
        hp.selected === null
          ? h.p("pick a result")
          : hp.itemPhase === "loading"
          ? h.p("loading…")
          : hp.itemPhase === "notFound"
          ? h.p(`item ${hp.selected} not found`)
          : hp.itemPhase === "failed"
          ? h.div(
            h.p.attr("role", "alert").children(`failed: ${hp.itemError}`),
            h.button.attr("data-testid", "retry-item").on("click", AppMessage.ClickedRetryItem()).children("retry")
          )
          : hp.item === null
          ? null
          : h.div(h.h2(hp.item.name), h.p(hp.item.blurb))
      )
    )

    // -- settings -----------------------------------------------------------
    const d = s.draft
    const savedText = d === null || s.saved === null
      ? ""
      : s.saving !== null
      ? `Saved: ${formatSettings(s.saving)} (saving…)`
      : `Saved: ${formatSettings(s.saved)}`

    const settingsPage = h.div(
      h.p.attr("data-testid", "load").children(
        s.loadPhase === "loading"
          ? "Loading settings…"
          : s.loadPhase === "failed"
          ? `Could not load settings: ${s.loadError}`
          : ""
      ),
      s.loadPhase === "failed"
        ? h.button.attr("data-testid", "retry-load").on("click", AppMessage.ClickedRetryLoad()).children("retry")
        : null,
      h.p.attr("data-testid", "saved").children(savedText),
      d === null
        ? null
        : h.div(
          h.input
            .attr("data-testid", "name")
            .attr("aria-label", "Display name")
            .value(d.name)
            .on("input", ({ value }) => AppMessage.UpdatedName({ name: value })),
          h.span.attr("data-testid", "name-count").children(`${d.name.length}/20`),
          h.p.attr("data-testid", "name-error").attr("role", "alert").children(nameError(d.name)),
          h.button
            .attr("data-testid", "theme-light")
            .on("click", AppMessage.ClickedTheme({ theme: "light" }))
            .children("Light"),
          h.button
            .attr("data-testid", "theme-dark")
            .on("click", AppMessage.ClickedTheme({ theme: "dark" }))
            .children("Dark"),
          h.button
            .attr("data-testid", "density-toggle")
            .on("click", AppMessage.ClickedDensity())
            .children("Density"),
          h.p.attr("data-testid", "preview").children(`Preview: ${d.theme} / ${d.density}`),
          h.button.attr("data-testid", "save").on("click", AppMessage.ClickedSave()).children("Save"),
          h.p.attr("data-testid", "save-error").attr("role", "alert").children(
            s.saveError === "" ? "" : `Save failed: ${s.saveError}`
          )
        )
    )

    const page = m.page === "issues" ? issuesPage : m.page === "help" ? helpPage : settingsPage

    return h.div(
      h.nav(
        tab("issues", "tab-issues", m.openCount === null ? "Issues" : `Issues (${m.openCount})`),
        tab("help", "tab-help", "Help"),
        tab("settings", "tab-settings", "Settings")
      ),
      h.main(page)
    )
  }
})
