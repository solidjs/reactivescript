import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import type { Filter } from "../Api.ts"
import {
  AssignIssue,
  ChangeLabel,
  CloseIssue,
  FindRelated,
  IssuesCommandsLayer,
  LoadComments,
  LoadIssue,
  LoadIssues,
  LoadLabels,
  PostComment,
  RenameIssue
} from "./commands.ts"
import {
  CommentsState,
  DetailState,
  IssueOp,
  IssuesPageEvents,
  IssuesPageMessage as M,
  IssuesPageModel,
  LabelsState,
  ListState,
  newSelection,
  RelatedState,
  type Selection,
  shownIssues,
  shownLabels,
  shownTitle
} from "./model.ts"

type Model = IssuesPageModel
type Step = Component.Step<Model, M, IssuesPageEvents, any>

const testId = "data-testid"
const maxRelated = 3

/** Changes the selection, but only while it is still selection `seq`. */
const patchSelection = (seq: number, f: (selection: Selection) => Selection) => (selection: Selection | null) =>
  selection !== null && selection.seq === seq ? f(selection) : selection

const dropOp = (op: number) => (ops: ReadonlyArray<IssueOp>) => ops.filter((o) => o.op !== op)

const isCurrent = (model: Model, seq: number) => model.selection !== null && model.selection.seq === seq

/** Reports the open count to the parent whenever the open list's row count changes. */
const reportCount = <S extends Step>(step: S): S => {
  const model = step.model
  if (model.filter !== "open") return step
  const rows = shownIssues(model)
  if (rows === null || rows.length === model.reportedCount) return step
  return step.evolve({ reportedCount: rows.length }).emit(
    IssuesPageEvents.CountedOpenIssues({ count: rows.length })
  ) as S
}

const loadFilter = <S extends Step>(step: S, filter: Filter) =>
  step.model.filter === filter && step.model.list._tag !== "Failed"
    ? step
    : step.evolve({ filter, list: ListState.Loading() }).run(LoadIssues.make({ filter }))

export const IssuesPage = Html.component({
  name: "IssuesPage",
  model: IssuesPageModel,
  message: M,
  events: IssuesPageEvents
}).make({
  init: ($) =>
    $.set({
      user: "guest",
      filter: "open",
      list: ListState.Loading(),
      ops: [],
      rowError: null,
      selection: null,
      next: 1,
      reportedCount: null
    }).run(LoadIssues.make({ filter: "open" })),
  update: ($, message) => {
    const model = $.model
    const sel = model.selection
    const step = M.match(message, {
      UpdatedUser: ({ user }) => $.evolve({ user }),
      ClickedFilterOpen: () => loadFilter($, "open"),
      ClickedFilterClosed: () => loadFilter($, "closed"),
      SucceededLoadIssues: ({ filter, issues }) =>
        filter === model.filter ? $.evolve({ list: ListState.Loaded({ issues }) }) : $,
      FailedLoadIssues: ({ filter, reason }) =>
        filter === model.filter ? $.evolve({ list: ListState.Failed({ reason }) }) : $,

      ClickedIssue: ({ id }) => {
        if (sel !== null && sel.id === id) return $
        const seq = model.next
        return $.evolve({ next: seq + 1, selection: newSelection(seq, id) }).run(
          LoadIssue.make({ seq, id }),
          LoadComments.make({ seq, id }),
          LoadLabels.make({ seq, id })
        )
      },
      ClickedRetry: () =>
        sel === null
          ? $
          : $.evolve({ selection: { ...sel, detail: DetailState.Loading() } })
            .run(LoadIssue.make({ seq: sel.seq, id: sel.id })),
      SucceededLoadIssue: ({ issue, seq }) => {
        if (sel === null || sel.seq !== seq) return $
        if (issue === null) return $.evolve({ selection: { ...sel, detail: DetailState.Missing() } })
        const findRelated = sel.related._tag === "Idle" || sel.related._tag === "Failed"
        const next = $.evolve({
          selection: {
            ...sel,
            detail: DetailState.Loaded({ issue }),
            related: findRelated ? RelatedState.Loading({ title: issue.title }) : sel.related
          }
        })
        return findRelated ? next.run(FindRelated.make({ seq, title: issue.title })) : next
      },
      FailedLoadIssue: ({ reason, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, detail: DetailState.Failed({ reason }) })) }),

      SucceededLoadComments: ({ comments, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, comments: CommentsState.Loaded({ comments }) })) }),
      FailedLoadComments: ({ reason, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, comments: CommentsState.Failed({ reason }) })) }),
      SucceededLoadLabels: ({ labels, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, labels: LabelsState.Loaded({ labels }) })) }),
      FailedLoadLabels: ({ reason, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, labels: LabelsState.Failed({ reason }) })) }),
      SucceededFindRelated: ({ hits, seq }) =>
        $.evolve({
          selection: patchSelection(seq, (s) =>
            s.related._tag === "Loading"
              ? { ...s, related: RelatedState.Loaded({ title: s.related.title, hits }) }
              : s)
        }),
      FailedFindRelated: ({ reason, seq }) =>
        $.evolve({ selection: patchSelection(seq, (s) => ({ ...s, related: RelatedState.Failed({ reason }) })) }),
      ClickedRelatedHit: ({ id }) =>
        sel !== null && sel.related._tag === "Loaded"
          ? $.emit(IssuesPageEvents.RequestedHelp({ query: sel.related.title, hits: sel.related.hits, id }))
          : $,

      ClickedAssign: () => {
        if (sel === null || model.user === "") return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          ops: (ops) => [...ops, IssueOp.Assign({ op, id: sel.id, user: model.user })],
          selection: { ...sel, assignError: null }
        }).run(AssignIssue.make({ op, id: sel.id, user: model.user, source: "detail", seq: sel.seq }))
      },
      ClickedRowAssign: ({ id }) => {
        if (model.user === "") return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          ops: (ops) => [...ops, IssueOp.Assign({ op, id, user: model.user })],
          rowError: null
        }).run(AssignIssue.make({ op, id, user: model.user, source: "row", seq: -1 }))
      },
      SucceededAssignIssue: ({ assignee, id, op }) =>
        $.evolve({
          ops: dropOp(op),
          list: (list) =>
            list._tag === "Loaded"
              ? ListState.Loaded({ issues: list.issues.map((i) => i.id === id ? { ...i, assignee } : i) })
              : list
        }),
      FailedAssignIssue: ({ op, reason, seq, source }) =>
        source === "row"
          ? $.evolve({ ops: dropOp(op), rowError: `row error: ${reason}` })
          : $.evolve({
            ops: dropOp(op),
            selection: patchSelection(seq, (s) => ({ ...s, assignError: reason }))
          }),

      UpdatedTitleInput: ({ title }) => sel === null ? $ : $.evolve({ selection: { ...sel, titleInput: title } }),
      ClickedRename: () => {
        if (sel === null) return $
        const title = sel.titleInput.trim()
        if (title === "") return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          ops: (ops) => [...ops, IssueOp.Rename({ op, id: sel.id, title })],
          selection: { ...sel, renameError: null }
        }).run(RenameIssue.make({ op, id: sel.id, title, seq: sel.seq }))
      },
      SucceededRenameIssue: ({ id, op, title }) =>
        $.evolve({
          ops: dropOp(op),
          list: (list) =>
            list._tag === "Loaded"
              ? ListState.Loaded({ issues: list.issues.map((i) => i.id === id ? { ...i, title } : i) })
              : list,
          selection: (s) =>
            s !== null && s.id === id && s.detail._tag === "Loaded"
              ? { ...s, detail: DetailState.Loaded({ issue: { ...s.detail.issue, title } }) }
              : s
        }),
      FailedRenameIssue: ({ op, reason, seq }) =>
        $.evolve({
          ops: dropOp(op),
          selection: patchSelection(seq, (s) => ({ ...s, renameError: `rename error: ${reason}` }))
        }),

      ClickedClose: () => {
        if (sel === null) return $
        if (model.ops.some((o) => o._tag === "Close" && o.id === sel.id)) return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          ops: (ops) => [...ops, IssueOp.Close({ op, id: sel.id })],
          selection: { ...sel, closeError: null }
        }).run(CloseIssue.make({ op, id: sel.id, source: "detail", seq: sel.seq }))
      },
      ClickedRowClose: ({ id }) => {
        if (model.ops.some((o) => o._tag === "Close" && o.id === id)) return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          ops: (ops) => [...ops, IssueOp.Close({ op, id })],
          rowError: null
        }).run(CloseIssue.make({ op, id, source: "row", seq: -1 }))
      },
      SucceededCloseIssue: ({ id, op }) =>
        $.evolve({
          ops: dropOp(op),
          list: (list) =>
            list._tag === "Loaded" && model.filter === "open"
              ? ListState.Loaded({ issues: list.issues.filter((i) => i.id !== id) })
              : list
        }),
      FailedCloseIssue: ({ op, reason, seq, source }) =>
        source === "row"
          ? $.evolve({ ops: dropOp(op), rowError: `row error: ${reason}` })
          : $.evolve({
            ops: dropOp(op),
            selection: patchSelection(seq, (s) => ({ ...s, closeError: `close error: ${reason}` }))
          }),

      UpdatedCommentInput: ({ text }) => sel === null ? $ : $.evolve({ selection: { ...sel, commentInput: text } }),
      ClickedPost: () => {
        if (sel === null) return $
        const text = sel.commentInput.trim()
        if (text === "" || model.user === "") return $
        const op = model.next
        const author = model.user
        return $.evolve({
          next: op + 1,
          selection: {
            ...sel,
            commentInput: "",
            postError: null,
            pendingPosts: [...sel.pendingPosts, { op, author, text }]
          }
        }).run(PostComment.make({ op, seq: sel.seq, id: sel.id, author, text }))
      },
      SucceededPostComment: ({ comment, op, seq }) =>
        $.evolve({
          selection: patchSelection(seq, (s) => ({
            ...s,
            pendingPosts: s.pendingPosts.filter((p) => p.op !== op),
            comments: s.comments._tag === "Loaded"
              ? CommentsState.Loaded({ comments: [...s.comments.comments, comment] })
              : s.comments
          }))
        }),
      FailedPostComment: ({ op, reason, seq }) =>
        $.evolve({
          selection: patchSelection(seq, (s) => ({
            ...s,
            pendingPosts: s.pendingPosts.filter((p) => p.op !== op),
            postError: `post error: ${reason}`
          }))
        }),

      UpdatedLabelInput: ({ label }) => sel === null ? $ : $.evolve({ selection: { ...sel, labelInput: label } }),
      ClickedAddLabel: () => {
        if (sel === null || sel.labels._tag !== "Loaded") return $
        const label = sel.labelInput.trim()
        if (label === "" || shownLabels(sel.labels.labels, sel.labelOps).includes(label)) return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          selection: {
            ...sel,
            labelInput: "",
            labelError: null,
            labelOps: [...sel.labelOps, { op, kind: "add", label }]
          }
        }).run(ChangeLabel.make({ op, seq: sel.seq, id: sel.id, kind: "add", label }))
      },
      ClickedRemoveLabel: ({ label }) => {
        if (sel === null || sel.labels._tag !== "Loaded") return $
        if (!shownLabels(sel.labels.labels, sel.labelOps).includes(label)) return $
        const op = model.next
        return $.evolve({
          next: op + 1,
          selection: {
            ...sel,
            labelError: null,
            labelOps: [...sel.labelOps, { op, kind: "remove", label }]
          }
        }).run(ChangeLabel.make({ op, seq: sel.seq, id: sel.id, kind: "remove", label }))
      },
      SucceededChangeLabels: ({ labels, op, seq }) =>
        $.evolve({
          selection: patchSelection(seq, (s) => ({
            ...s,
            labels: LabelsState.Loaded({ labels }),
            labelOps: s.labelOps.filter((o) => o.op !== op)
          }))
        }),
      FailedChangeLabels: ({ op, reason, seq }) =>
        isCurrent(model, seq)
          ? $.evolve({
            selection: patchSelection(seq, (s) => ({
              ...s,
              labelOps: s.labelOps.filter((o) => o.op !== op),
              labelError: `label error: ${reason}`
            }))
          })
          : $
    })
    return reportCount(step)
  },
  view: (h, model) => {
    const rows = shownIssues(model)
    const sel = model.selection
    const user = model.user

    const list = ListState.match(model.list, {
      Loading: () => h.p.attr("role", "status").children(`loading ${model.filter} issues`),
      Failed: ({ reason }) => h.p.attr("role", "alert").children(`list error: ${reason}`),
      Loaded: () =>
        h.ul.class("issue-list").children(
          (rows ?? []).map((issue) =>
            h.li.key(String(issue.id)).children(
              h.button.attr(testId, "issue").attr("type", "button")
                .attr("aria-current", sel !== null && sel.id === issue.id ? "true" : "false")
                .on("click", M.ClickedIssue({ id: issue.id }))
                .children(`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`),
              " ",
              h.button.attr(testId, "row-assign").attr("type", "button")
                .on("click", M.ClickedRowAssign({ id: issue.id }))
                .children(`assign to ${user}`),
              model.filter === "open" && [
                " ",
                h.button.attr(testId, "row-close").attr("type", "button")
                  .on("click", M.ClickedRowClose({ id: issue.id }))
                  .children("close")
              ]
            )
          )
        )
    })

    const detail = sel === null
      ? [h.p("select an issue")]
      : [
        DetailState.match(sel.detail, {
          Loading: () => h.p.attr("role", "status").children(`loading #${sel.id}`),
          Missing: () => h.p.attr("role", "alert").children(`detail error: issue #${sel.id} not found`),
          Failed: ({ reason }) => h.p.attr("role", "alert").children(`detail error: ${reason}`),
          Loaded: ({ issue }) =>
            h.article(
              h.h2(`#${issue.id} ${shownTitle(model.ops, issue.id, issue.title)}`),
              h.p(issue.body)
            )
        }),
        h.button.attr(testId, "retry").attr("type", "button").on("click", M.ClickedRetry()).children("retry"),
        h.div.class("actions").children(
          h.button.attr(testId, "assign").attr("type", "button").on("click", M.ClickedAssign())
            .children(`assign to ${user}`),
          sel.assignError !== null && h.p.attr(testId, "assign-error").attr("role", "alert").children(sel.assignError),
          h.form.on("submit", M.ClickedRename()).children(
            h.input.attrs({ type: "text", "aria-label": "New title" }).attr(testId, "title-input")
              .value(sel.titleInput)
              .on("input", ({ value }) => M.UpdatedTitleInput({ title: value })),
            h.button.attr(testId, "rename").attr("type", "submit").children("rename")
          ),
          sel.renameError !== null && h.p.attr(testId, "rename-error").attr("role", "alert").children(sel.renameError),
          h.button.attr(testId, "close").attr("type", "button").on("click", M.ClickedClose()).children("close"),
          sel.closeError !== null && h.p.attr(testId, "close-error").attr("role", "alert").children(sel.closeError)
        ),
        h.section.attr("aria-label", "Comments").children(
          h.div.attr(testId, "comments").children(
            CommentsState.match(sel.comments, {
              Loading: () => [h.p.attr("role", "status").children("loading comments")],
              Failed: ({ reason }) => [h.p.attr("role", "alert").children(`comments error: ${reason}`)],
              Loaded: ({ comments }) => [
                h.ul(
                  comments.map((c, i) => h.li.key(`c${i}`).attr(testId, "comment").children(`${c.author}: ${c.text}`)),
                  sel.pendingPosts.map((p) =>
                    h.li.key(`p${p.op}`).attr(testId, "comment").attr("aria-busy", "true")
                      .children(`${p.author}: ${p.text} (sending…)`)
                  )
                )
              ]
            })
          ),
          h.form.on("submit", M.ClickedPost()).children(
            h.input.attrs({ type: "text", "aria-label": "Comment" }).attr(testId, "comment-input")
              .value(sel.commentInput)
              .on("input", ({ value }) => M.UpdatedCommentInput({ text: value })),
            h.button.attr(testId, "post").attr("type", "submit").children("post")
          ),
          sel.postError !== null && h.p.attr(testId, "post-error").attr("role", "alert").children(sel.postError)
        ),
        h.section.attr("aria-label", "Labels").children(
          h.div.attr(testId, "labels").children(
            LabelsState.match(sel.labels, {
              Loading: () => [h.p.attr("role", "status").children("loading labels")],
              Failed: ({ reason }) => [h.p.attr("role", "alert").children(`labels error: ${reason}`)],
              Loaded: ({ labels }) => [
                h.ul(
                  shownLabels(labels, sel.labelOps).map((label) =>
                    h.li.key(label).children(
                      h.span.attr(testId, "label").children(label),
                      " ",
                      h.button.attr(testId, "remove-label").attr("type", "button")
                        .on("click", M.ClickedRemoveLabel({ label }))
                        .children(`remove ${label}`)
                    )
                  )
                )
              ]
            })
          ),
          h.form.on("submit", M.ClickedAddLabel()).children(
            h.input.attrs({ type: "text", "aria-label": "Label" }).attr(testId, "label-input")
              .value(sel.labelInput)
              .on("input", ({ value }) => M.UpdatedLabelInput({ label: value })),
            h.button.attr(testId, "add-label").attr("type", "submit").children("add label")
          ),
          sel.labelError !== null && h.p.attr(testId, "label-error").attr("role", "alert").children(sel.labelError)
        ),
        sel.detail._tag === "Loaded" && h.section.attr(testId, "related").attr("aria-label", "Related help").children(
          RelatedState.match(sel.related, {
            Idle: () => [h.p.attr("role", "status").children("finding related help")],
            Loading: () => [h.p.attr("role", "status").children("finding related help")],
            Failed: ({ reason }) => [h.p.attr("role", "alert").children(`related help failed: ${reason}`)],
            Loaded: ({ hits }) =>
              hits.length === 0
                ? [h.p("no related help")]
                : [
                  h.ul(hits.slice(0, maxRelated).map((hit) =>
                    h.li.key(String(hit.id)).children(
                      h.button.attr(testId, "related-hit").attr("type", "button")
                        .on("click", M.ClickedRelatedHit({ id: hit.id }))
                        .children(hit.name)
                    )
                  ))
                ]
          })
        )
      ]

    return h.section.attr(testId, "issues-page").children(
      h.div.class("toolbar").children(
        h.label.attr("for", "issues-user").children("Current user"),
        h.input.attrs({ id: "issues-user", type: "text", autocomplete: "username" }).attr(testId, "user")
          .value(user)
          .on("input", ({ value }) => M.UpdatedUser({ user: value })),
        h.div.attr("role", "group").attr("aria-label", "Filter").children(
          h.button.attr(testId, "filter-open").attr("type", "button")
            .attr("aria-pressed", model.filter === "open" ? "true" : "false")
            .on("click", M.ClickedFilterOpen()).children("open"),
          h.button.attr(testId, "filter-closed").attr("type", "button")
            .attr("aria-pressed", model.filter === "closed" ? "true" : "false")
            .on("click", M.ClickedFilterClosed()).children("closed")
        )
      ),
      model.rowError !== null && h.p.attr(testId, "row-error").attr("role", "alert").children(model.rowError),
      h.div.class("panes").children(
        h.div.attr(testId, "list").attr("aria-label", "Issues").children(list),
        h.div.attr(testId, "detail").children(detail)
      )
    )
  }
}).pipe(Component.provide(IssuesCommandsLayer))
