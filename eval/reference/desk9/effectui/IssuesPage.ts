import { Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Related } from "./Related.ts"
import { type Comment, Filter, GetComments, GetIssue, GetIssues, GetLabels } from "./server.ts"
import { shown, valueOf } from "./shown.ts"
import { AddLabel, AssignIssue, CloseIssue, PostComment, RemoveLabel, RenameIssue, RetryIssue } from "./writes.ts"

// A detail error belongs to one selection (`visit`), and of the writes of one kind only the newest reports its failure
// (`seq`). A row error belongs to the newest row action.
const Failure = { seq: Schema.Number, visit: Schema.Number, reason: Schema.String }
const VisitError = Schema.NullOr(Schema.Struct({ visit: Schema.Number, message: Schema.String }))

const Msg = UiSchema.TaggedEnum({
  UpdatedUser: { value: Schema.String },
  ClickedFilter: { filter: Filter },
  ClickedIssue: { id: Schema.Number },
  ClickedRetry: {},
  ClickedAssign: {},
  UpdatedTitle: { value: Schema.String },
  ClickedRename: {},
  ClickedClose: {},
  UpdatedComment: { value: Schema.String },
  ClickedPost: {},
  UpdatedLabel: { value: Schema.String },
  ClickedAddLabel: {},
  ClickedRemoveLabel: { label: Schema.String },
  ClickedRowAssign: { id: Schema.Number },
  ClickedRowClose: { id: Schema.Number },
  OpenedRelated: { query: Schema.String, id: Schema.Number },
  ShowedList: { n: Schema.Number },
  SettledDetail: {},
  Settled: {},
  FailedAssign: Failure,
  FailedRename: Failure,
  FailedClose: Failure,
  FailedPost: Failure,
  FailedLabel: Failure,
  FailedRow: { seq: Schema.Number, reason: Schema.String }
})
type Msg = typeof Msg.Type

export const IssuesEvents = UiSchema.TaggedEnum({
  // the open issues as the list shows them, settled
  ShowedOpen: { n: Schema.Number },
  OpenedHelp: { query: Schema.String, id: Schema.Number }
})

const outcome = (failed: (reason: string) => Msg) =>
  Command.match({ onSuccess: () => Msg.Settled(), onFailure: (reason: string) => failed(reason) })

const IssuesPageNoDeps = Html.component({
  name: "IssuesPage",
  model: Schema.Struct({
    user: Schema.String,
    filter: Filter,
    selected: Schema.NullOr(Schema.Number),
    visit: Schema.Number,
    seq: Schema.Number,
    retrying: Schema.Boolean,
    titleInput: Schema.String,
    commentInput: Schema.String,
    labelInput: Schema.String,
    // the seq of the newest write of each kind
    lastAssign: Schema.Number,
    lastRename: Schema.Number,
    lastClose: Schema.Number,
    lastPost: Schema.Number,
    lastLabel: Schema.Number,
    lastRow: Schema.Number,
    assignError: VisitError,
    renameError: VisitError,
    closeError: VisitError,
    postError: VisitError,
    labelError: VisitError,
    rowError: Schema.NullOr(Schema.String)
  }),
  message: Msg,
  events: IssuesEvents,
  queries: {
    list: {
      query: GetIssues,
      args: ({ model }) => ({ filter: model.filter }),
      // the open issues would mislead while the closed ones load
      dropPrevious: true,
      onChange: (r) => (AsyncResult.isSuccess(r) ? Msg.ShowedList({ n: r.value.length }) : undefined)
    },
    detail: {
      query: GetIssue,
      args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }),
      dropPrevious: true,
      onChange: (r) => (r.waiting ? undefined : Msg.SettledDetail())
    },
    comments: { query: GetComments, args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }), dropPrevious: true },
    labels: { query: GetLabels, args: ({ model }) => (model.selected === null ? undefined : { id: model.selected }), dropPrevious: true }
  }
}).make({
  init: () => ({
    user: "guest", filter: "open" as const, selected: null, visit: 0, seq: 0, retrying: false,
    titleInput: "", commentInput: "", labelInput: "",
    lastAssign: 0, lastRename: 0, lastClose: 0, lastPost: 0, lastLabel: 0, lastRow: 0,
    assignError: null, renameError: null, closeError: null, postError: null, labelError: null, rowError: null
  }),
  update: {
    UpdatedUser: ($, { value }) => $.evolve({ user: value }),
    ClickedFilter: ($, { filter }) => $.evolve({ filter }),
    ClickedIssue: ($, { id }) =>
      $.evolve({ selected: id, visit: (v) => v + 1, retrying: false, titleInput: "", commentInput: "", labelInput: "" }),
    ClickedRetry: ($) => ($.model.selected === null ? $.model : $.evolve({ retrying: true }).run(RetryIssue.make({ id: $.model.selected }))),
    SettledDetail: ($) => ($.model.retrying ? $.evolve({ retrying: false }) : $.model),
    ClickedAssign: ($) => {
      const { selected: id, visit, user } = $.model, seq = $.model.seq + 1
      return id === null ? $.model : $.evolve({ seq, lastAssign: seq, assignError: null })
        .run(AssignIssue.make({ id, user }).pipe(outcome((reason) => Msg.FailedAssign({ seq, visit, reason }))))
    },
    UpdatedTitle: ($, { value }) => $.evolve({ titleInput: value }),
    ClickedRename: ($) => {
      const { selected: id, visit, titleInput: title } = $.model, seq = $.model.seq + 1
      return id === null || title === "" ? $.model : $.evolve({ seq, lastRename: seq, renameError: null })
        .run(RenameIssue.make({ id, title }).pipe(outcome((reason) => Msg.FailedRename({ seq, visit, reason }))))
    },
    ClickedClose: ($) => {
      const { selected: id, visit } = $.model, seq = $.model.seq + 1
      return id === null ? $.model : $.evolve({ seq, lastClose: seq, closeError: null })
        .run(CloseIssue.make({ id }).pipe(outcome((reason) => Msg.FailedClose({ seq, visit, reason }))))
    },
    UpdatedComment: ($, { value }) => $.evolve({ commentInput: value }),
    ClickedPost: ($) => {
      const { selected: id, visit, user, commentInput: text } = $.model, seq = $.model.seq + 1
      return id === null || text === "" ? $.model : $.evolve({ seq, lastPost: seq, postError: null, commentInput: "" })
        .run(PostComment.make({ id, author: user, text, stand: seq }).pipe(outcome((reason) => Msg.FailedPost({ seq, visit, reason }))))
    },
    UpdatedLabel: ($, { value }) => $.evolve({ labelInput: value }),
    ClickedAddLabel: ($) => {
      const { selected: id, visit, labelInput: label } = $.model, seq = $.model.seq + 1
      const labels = valueOf($.queries.labels)
      return id === null || label === "" || labels === undefined || labels.includes(label) ? $.model
        : $.evolve({ seq, lastLabel: seq, labelError: null, labelInput: "" })
          .run(AddLabel.make({ id, label }).pipe(outcome((reason) => Msg.FailedLabel({ seq, visit, reason }))))
    },
    ClickedRemoveLabel: ($, { label }) => {
      const { selected: id, visit } = $.model, seq = $.model.seq + 1
      return id === null ? $.model : $.evolve({ seq, lastLabel: seq, labelError: null })
        .run(RemoveLabel.make({ id, label }).pipe(outcome((reason) => Msg.FailedLabel({ seq, visit, reason }))))
    },
    ClickedRowAssign: ($, { id }) => {
      const seq = $.model.seq + 1
      return $.evolve({ seq, lastRow: seq, rowError: null })
        .run(AssignIssue.make({ id, user: $.model.user }).pipe(outcome((reason) => Msg.FailedRow({ seq, reason }))))
    },
    ClickedRowClose: ($, { id }) => {
      const seq = $.model.seq + 1
      return $.evolve({ seq, lastRow: seq, rowError: null })
        .run(CloseIssue.make({ id }).pipe(outcome((reason) => Msg.FailedRow({ seq, reason }))))
    },
    OpenedRelated: ($, { query, id }) => $.emit(IssuesEvents.OpenedHelp({ query, id })),
    ShowedList: ($, { n }) => ($.model.filter === "open" ? $.emit(IssuesEvents.ShowedOpen({ n })) : $.model),
    Settled: ($) => $.model,
    FailedAssign: ($, { seq, visit, reason }) => (seq === $.model.lastAssign ? $.evolve({ assignError: { visit, message: reason } }) : $.model),
    FailedRename: ($, { seq, visit, reason }) => (seq === $.model.lastRename ? $.evolve({ renameError: { visit, message: reason } }) : $.model),
    FailedClose: ($, { seq, visit, reason }) => (seq === $.model.lastClose ? $.evolve({ closeError: { visit, message: reason } }) : $.model),
    FailedPost: ($, { seq, visit, reason }) => (seq === $.model.lastPost ? $.evolve({ postError: { visit, message: reason } }) : $.model),
    FailedLabel: ($, { seq, visit, reason }) => (seq === $.model.lastLabel ? $.evolve({ labelError: { visit, message: reason } }) : $.model),
    FailedRow: ($, { seq, reason }) => (seq === $.model.lastRow ? $.evolve({ rowError: reason }) : $.model)
  },
  view: (h, model) => {
    const errorIn = (e: { visit: number; message: string } | null) => (e !== null && e.visit === model.visit ? e.message : null)
    const list = h.queries.list
    const rows = valueOf(list)
    const listView = rows === undefined
      ? AsyncResult.isFailure(list) && !list.waiting
        ? h.p(`list error: ${(shown(list) as { error: string }).error}`)
        : h.p(`loading ${model.filter} issues`)
      : h.ul(rows.map((i) =>
        h.li.key(String(i.id)).children(
          h.button.attr("data-testid", "issue").attr("aria-pressed", i.id === model.selected ? "true" : "false")
            .on("click", Msg.ClickedIssue({ id: i.id })).children(`#${i.id} ${i.title} (${i.assignee ?? "unassigned"})`),
          h.button.attr("data-testid", "row-assign").on("click", Msg.ClickedRowAssign({ id: i.id })).children(`assign to ${model.user}`),
          model.filter === "open" && h.button.attr("data-testid", "row-close").on("click", Msg.ClickedRowClose({ id: i.id })).children("close")
        )
      ))

    const detail = () => {
      const id = model.selected
      if (id === null) return [h.p("select an issue")]
      const d = h.queries.detail
      const value = valueOf(d)
      const head = value !== undefined && !(d.waiting && model.retrying)
        ? [
          h.h2(`#${value.id} ${value.title}`),
          h.p(value.body),
          Related(h, { key: `${id}`, props: { title: value.title }, onEmit: { Opened: ({ id: hit }) => Msg.OpenedRelated({ query: value.title, id: hit }) } })
        ]
        : AsyncResult.isFailure(d) && !d.waiting
        ? [h.p(`detail error: ${(shown(d) as { error: string }).error}`)]
        : [h.p(`loading #${id}`)]
      const comments = shown(h.queries.comments)
      const labels = shown(h.queries.labels)
      const assignError = errorIn(model.assignError), renameError = errorIn(model.renameError), closeError = errorIn(model.closeError)
      const postError = errorIn(model.postError), labelError = errorIn(model.labelError)
      return [
        ...head,
        h.button.attr("data-testid", "retry").on("click", Msg.ClickedRetry()).children("retry"),
        h.button.attr("data-testid", "assign").on("click", Msg.ClickedAssign()).children(`assign to ${model.user}`),
        assignError !== null && h.p.attr("data-testid", "assign-error").children(assignError),
        h.div(
          h.input.attr("data-testid", "title-input").value(model.titleInput).on("input", ({ value }) => Msg.UpdatedTitle({ value })),
          // a rename lays its guess over the title shown, so it waits until there is one
          h.button.attr("data-testid", "rename").disabled(!AsyncResult.isSuccess(d)).on("click", Msg.ClickedRename()).children("rename"),
          renameError !== null && h.p(`rename error: ${renameError}`)
        ),
        h.button.attr("data-testid", "close").on("click", Msg.ClickedClose()).children("close"),
        closeError !== null && h.p(`close error: ${closeError}`),
        h.div(
          h.div.attr("data-testid", "labels").children(
            labels === "loading" ? h.p("loading labels")
              : "error" in labels ? h.p(`labels error: ${labels.error}`)
              : h.ul(labels.value.map((l) =>
                h.li.key(l).children(
                  h.span.attr("data-testid", "label").children(l),
                  h.button.attr("data-testid", "remove-label").on("click", Msg.ClickedRemoveLabel({ label: l })).children(`remove ${l}`)
                )
              ))
          ),
          h.input.attr("data-testid", "label-input").value(model.labelInput).on("input", ({ value }) => Msg.UpdatedLabel({ value })),
          h.button.attr("data-testid", "add-label").on("click", Msg.ClickedAddLabel()).children("add label"),
          labelError !== null && h.p(`label error: ${labelError}`)
        ),
        h.div.attr("data-testid", "comments").children(
          comments === "loading" ? h.p("loading comments")
            : "error" in comments ? h.p(`comments error: ${comments.error}`)
            : h.ul(comments.value.map((c: Comment, i) =>
              c.sending === undefined
                ? h.li.key(`c${i}`).attr("data-testid", "comment").children(`${c.author}: ${c.text}`)
                : h.li.key(`s${c.sending}`).attr("data-testid", "comment").children(`${c.author}: ${c.text} (sending…)`)
            ))
        ),
        h.input.attr("data-testid", "comment-input").value(model.commentInput).on("input", ({ value }) => Msg.UpdatedComment({ value })),
        h.button.attr("data-testid", "post").on("click", Msg.ClickedPost()).children("post"),
        postError !== null && h.p(`post error: ${postError}`)
      ]
    }

    return h.div.attr("style", "display: flex; gap: 2rem").children(
      h.section(
        h.label("user ", h.input.attr("data-testid", "user").value(model.user).on("input", ({ value }) => Msg.UpdatedUser({ value }))),
        h.div(
          h.button.attr("data-testid", "filter-open").attr("aria-pressed", model.filter === "open" ? "true" : "false")
            .on("click", Msg.ClickedFilter({ filter: "open" })).children("open"),
          h.button.attr("data-testid", "filter-closed").attr("aria-pressed", model.filter === "closed" ? "true" : "false")
            .on("click", Msg.ClickedFilter({ filter: "closed" })).children("closed")
        ),
        h.div.attr("data-testid", "list").children(listView),
        model.rowError !== null && h.p.attr("data-testid", "row-error").children(`row error: ${model.rowError}`)
      ),
      h.section.attr("data-testid", "detail").children(...detail())
    )
  }
})

export const IssuesPage = IssuesPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(
    GetIssues.layer, GetIssue.layer, GetComments.layer, GetLabels.layer,
    AssignIssue.layer, RenameIssue.layer, CloseIssue.layer, PostComment.layer, AddLabel.layer, RemoveLabel.layer, RetryIssue.layer,
    Query.layer()
  ))
)
