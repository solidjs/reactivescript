import { assign, enqueueActions, fromPromise, sendParent, setup } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { createMutationMachine, errorMessage as errorText, type MutationEvent } from "./mutation";

export type Filter = "open" | "closed";
type Origin = "detail" | "row";

/** An optimistic change, from the moment it is shown until the server answers. */
export type Op =
  | { kind: "assign"; seq: number; id: number; user: string; origin: Origin; selToken: number }
  | { kind: "rename"; seq: number; id: number; title: string; selToken: number }
  | { kind: "close"; seq: number; id: number; origin: Origin; selToken: number }
  | { kind: "post"; seq: number; id: number; author: string; text: string; selToken: number }
  | { kind: "addLabel"; seq: number; id: number; label: string; selToken: number }
  | { kind: "removeLabel"; seq: number; id: number; label: string; selToken: number };

export type OpResult =
  | { kind: "assign"; assignee: string }
  | { kind: "rename"; title: string }
  | { kind: "close" }
  | { kind: "post"; comment: Comment }
  | { kind: "labels"; labels: string[] };

type ListOp = Extract<Op, { kind: "assign" | "rename" | "close" }>;

/** A list change the server accepted, stamped with a clock so answers asked before it can be corrected. */
type Commit = { clock: number; op: ListOp; result: OpResult };

export type PendingPost = { seq: number; author: string; text: string; sending: boolean };

export type IssuesContext = {
  user: string;
  filter: Filter;
  /** the issues as the server last answered them, with accepted changes applied; null while loading or failed */
  issues: Issue[] | null;
  listFilter: Filter;
  listClock: number;
  listError: string | null;

  seq: number;
  clock: number;
  pending: Op[];
  commits: Commit[];

  selected: number | null;
  selToken: number;
  detail: IssueDetail | null;
  detailClock: number;
  detailError: string | null;

  titleInput: string;
  commentInput: string;
  labelInput: string;

  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  postError: string | null;
  labelError: string | null;
  rowError: string | null;

  comments: Comment[];
  commentsError: string | null;
  posts: PendingPost[];

  labels: string[];
  labelsSeq: number;
  labelsError: string | null;

  relatedQuery: string;
  related: Hit[];
  relatedError: string | null;
};

export type IssuesEvent =
  | { type: "user.change"; value: string }
  | { type: "filter.change"; filter: Filter }
  | { type: "issue.select"; id: number }
  | { type: "detail.retry" }
  | { type: "detail.assign" }
  | { type: "detail.rename" }
  | { type: "detail.close" }
  | { type: "row.assign"; id: number }
  | { type: "row.close"; id: number }
  | { type: "titleInput.change"; value: string }
  | { type: "commentInput.change"; value: string }
  | { type: "labelInput.change"; value: string }
  | { type: "comment.post" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | MutationEvent<Op, OpResult>;

async function runOp(op: Op): Promise<OpResult> {
  switch (op.kind) {
    case "assign": {
      const r = await api.assign(op.id, op.user);
      return { kind: "assign", assignee: r.assignee };
    }
    case "rename": {
      const r = await api.renameIssue(op.id, op.title);
      return { kind: "rename", title: r.title };
    }
    case "close":
      await api.closeIssue(op.id);
      return { kind: "close" };
    case "post":
      return { kind: "post", comment: await api.addComment(op.id, op.author, op.text) };
    case "addLabel":
      return { kind: "labels", labels: await api.addLabel(op.id, op.label) };
    case "removeLabel":
      return { kind: "labels", labels: await api.removeLabel(op.id, op.label) };
  }
}

const isListOp = (op: Op): op is ListOp => op.kind === "assign" || op.kind === "rename" || op.kind === "close";

function applyToList(list: Issue[], op: ListOp, filter: Filter, value?: string): Issue[] {
  switch (op.kind) {
    case "assign": {
      const assignee = value ?? op.user;
      return list.map(i => (i.id === op.id ? { ...i, assignee } : i));
    }
    case "rename": {
      const title = value ?? op.title;
      return list.map(i => (i.id === op.id ? { ...i, title } : i));
    }
    case "close":
      return filter === "open" ? list.filter(i => i.id !== op.id) : list;
  }
}

function resultValue(result: OpResult): string | undefined {
  if (result.kind === "assign") return result.assignee;
  if (result.kind === "rename") return result.title;
  return undefined;
}

/** Re-applies changes the server accepted after `since`, to an answer that may predate them. */
function withCommitsSince(list: Issue[], commits: Commit[], since: number, filter: Filter): Issue[] {
  return commits
    .filter(c => c.clock > since)
    .reduce((acc, c) => applyToList(acc, c.op, filter, resultValue(c.result)), list);
}

/** The rows as the list shows them: the server's answer with every change still in flight on top. */
export function visibleIssues(ctx: IssuesContext): Issue[] | null {
  if (ctx.issues === null) return null;
  return ctx.pending.filter(isListOp).reduce((acc, op) => applyToList(acc, op, ctx.listFilter), ctx.issues);
}

export function openCount(ctx: IssuesContext): number | null {
  if (ctx.listFilter !== "open") return null;
  return visibleIssues(ctx)?.length ?? null;
}

export function displayTitle(ctx: IssuesContext, detail: IssueDetail): string {
  let title = detail.title;
  for (const op of ctx.pending) if (op.kind === "rename" && op.id === detail.id) title = op.title;
  return title;
}

export function displayLabels(ctx: IssuesContext): string[] {
  let labels = ctx.labels;
  for (const op of ctx.pending) {
    if (op.id !== ctx.selected) continue;
    if (op.kind === "addLabel" && !labels.includes(op.label)) labels = [...labels, op.label];
    if (op.kind === "removeLabel") labels = labels.filter(l => l !== op.label);
  }
  return labels;
}

const freshSelection = {
  detail: null,
  detailError: null,
  titleInput: "",
  commentInput: "",
  labelInput: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null,
  comments: [],
  commentsError: null,
  posts: [],
  labels: [],
  labelsSeq: -1,
  labelsError: null,
  relatedQuery: "",
  related: [],
  relatedError: null,
} satisfies Partial<IssuesContext>;

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
  },
  actors: {
    fetchIssues: fromPromise<Issue[], Filter>(({ input }) => api.fetchIssues(input)),
    fetchIssue: fromPromise<IssueDetail | null, number>(({ input }) => api.fetchIssue(input)),
    fetchComments: fromPromise<Comment[], number>(({ input }) => api.fetchComments(input)),
    fetchLabels: fromPromise<string[], number>(({ input }) => api.fetchLabels(input)),
    searchRelated: fromPromise<Hit[], string>(({ input }) => api.search(input)),
    mutation: createMutationMachine<Op, OpResult>(runOp),
  },
  actions: {
    reportCount: enqueueActions(({ context, enqueue }) => {
      const count = openCount(context);
      if (count !== null) enqueue(sendParent({ type: "issues.openCount", count }));
    }),
    /** shows a change at once and asks the server for it */
    start: enqueueActions(({ context, enqueue }, op: Op) => {
      const clear: Partial<IssuesContext> = {};
      if (op.kind === "assign" || op.kind === "close") {
        if (op.origin === "row") clear.rowError = null;
        else if (op.kind === "assign") clear.assignError = null;
        else clear.closeError = null;
      }
      if (op.kind === "rename") clear.renameError = null;
      if (op.kind === "post") {
        clear.postError = null;
        clear.commentInput = "";
        clear.posts = [...context.posts, { seq: op.seq, author: op.author, text: op.text, sending: true }];
      }
      if (op.kind === "addLabel" || op.kind === "removeLabel") clear.labelError = null;
      if (op.kind === "addLabel") clear.labelInput = "";
      const update = { ...clear, seq: op.seq + 1, pending: [...context.pending, op] };
      enqueue.assign(update);
      enqueue.spawnChild("mutation", { input: op });
      const count = openCount({ ...context, ...update });
      if (op.kind === "close" && count !== null) enqueue(sendParent({ type: "issues.openCount", count }));
    }),
  },
  guards: {
    hasSelection: ({ context }) => context.selected !== null,
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    issues: null,
    listFilter: "open",
    listClock: 0,
    listError: null,
    seq: 0,
    clock: 0,
    pending: [],
    commits: [],
    selected: null,
    selToken: 0,
    detailClock: 0,
    rowError: null,
    ...freshSelection,
  },
  on: {
    "user.change": { actions: assign({ user: ({ event }) => event.value }) },
    "titleInput.change": { actions: assign({ titleInput: ({ event }) => event.value }) },
    "commentInput.change": { actions: assign({ commentInput: ({ event }) => event.value }) },
    "labelInput.change": { actions: assign({ labelInput: ({ event }) => event.value }) },

    "row.assign": {
      actions: {
        type: "start",
        params: ({ context, event }) => ({
          kind: "assign",
          seq: context.seq,
          id: event.id,
          user: context.user,
          origin: "row",
          selToken: context.selToken,
        }),
      },
    },
    "row.close": {
      actions: {
        type: "start",
        params: ({ context, event }) => ({
          kind: "close",
          seq: context.seq,
          id: event.id,
          origin: "row",
          selToken: context.selToken,
        }),
      },
    },
    "detail.assign": {
      guard: "hasSelection",
      actions: {
        type: "start",
        params: ({ context }) => ({
          kind: "assign",
          seq: context.seq,
          id: context.selected ?? -1,
          user: context.user,
          origin: "detail",
          selToken: context.selToken,
        }),
      },
    },
    "detail.close": {
      guard: "hasSelection",
      actions: {
        type: "start",
        params: ({ context }) => ({
          kind: "close",
          seq: context.seq,
          id: context.selected ?? -1,
          origin: "detail",
          selToken: context.selToken,
        }),
      },
    },
    "detail.rename": {
      guard: ({ context }) => context.selected !== null && context.titleInput.trim() !== "",
      actions: {
        type: "start",
        params: ({ context }) => ({
          kind: "rename",
          seq: context.seq,
          id: context.selected ?? -1,
          title: context.titleInput,
          selToken: context.selToken,
        }),
      },
    },
    "comment.post": {
      guard: ({ context }) => context.selected !== null && context.commentInput.trim() !== "",
      actions: {
        type: "start",
        params: ({ context }) => ({
          kind: "post",
          seq: context.seq,
          id: context.selected ?? -1,
          author: context.user,
          text: context.commentInput,
          selToken: context.selToken,
        }),
      },
    },
    "label.add": {
      guard: ({ context }) =>
        context.selected !== null &&
        context.labelInput.trim() !== "" &&
        !displayLabels(context).includes(context.labelInput),
      actions: {
        type: "start",
        params: ({ context }) => ({
          kind: "addLabel",
          seq: context.seq,
          id: context.selected ?? -1,
          label: context.labelInput,
          selToken: context.selToken,
        }),
      },
    },
    "label.remove": {
      guard: "hasSelection",
      actions: {
        type: "start",
        params: ({ context, event }) => ({
          kind: "removeLabel",
          seq: context.seq,
          id: context.selected ?? -1,
          label: event.label,
          selToken: context.selToken,
        }),
      },
    },

    "mutation.done": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const op = event.request;
        const result = event.output;
        const pending = context.pending.filter(p => p.seq !== op.seq);
        if (isListOp(op)) {
          const clock = context.clock + 1;
          const value = resultValue(result);
          enqueue.assign({
            pending,
            clock,
            commits: [...context.commits, { clock, op, result }],
            issues: context.issues && applyToList(context.issues, op, context.listFilter, value),
            detail:
              op.kind === "rename" && value !== undefined && context.detail?.id === op.id
                ? { ...context.detail, title: value }
                : context.detail,
          });
          enqueue({ type: "reportCount" });
        } else if (op.kind === "post" && result.kind === "post") {
          enqueue.assign({
            pending,
            posts:
              op.selToken === context.selToken
                ? context.posts.map(p => (p.seq === op.seq ? { ...result.comment, seq: p.seq, sending: false } : p))
                : context.posts,
          });
        } else if (result.kind === "labels") {
          const update: Partial<IssuesContext> = { pending };
          if (op.id === context.selected) {
            if (op.seq > context.labelsSeq) {
              update.labels = result.labels;
              update.labelsSeq = op.seq;
            } else if (op.kind === "addLabel" && !context.labels.includes(op.label)) {
              update.labels = [...context.labels, op.label];
            } else if (op.kind === "removeLabel") {
              update.labels = context.labels.filter(l => l !== op.label);
            }
          }
          enqueue.assign(update);
        } else {
          enqueue.assign({ pending });
        }
      }),
    },
    "mutation.failed": {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const op = event.request;
        const update: Partial<IssuesContext> = { pending: context.pending.filter(p => p.seq !== op.seq) };
        const here = op.selToken === context.selToken;
        switch (op.kind) {
          case "assign":
          case "close":
            if (op.origin === "row") update.rowError = `row error: ${event.message}`;
            else if (here && op.kind === "assign") update.assignError = `assign error: ${event.message}`;
            else if (here) update.closeError = `close error: ${event.message}`;
            break;
          case "rename":
            if (here) update.renameError = `rename error: ${event.message}`;
            break;
          case "post":
            if (here) {
              update.posts = context.posts.filter(p => p.seq !== op.seq);
              update.postError = `post error: ${event.message}`;
            }
            break;
          case "addLabel":
          case "removeLabel":
            if (here) update.labelError = `label error: ${event.message}`;
            break;
        }
        enqueue.assign(update);
        if (op.kind === "close") enqueue({ type: "reportCount" });
      }),
    },
  },
  states: {
    list: {
      initial: "loading",
      on: {
        "filter.change": {
          guard: ({ context, event }) => context.filter !== event.filter,
          target: ".loading",
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        loading: {
          entry: assign({
            issues: null,
            listError: null,
            listClock: ({ context }) => context.clock,
          }),
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => context.filter,
            onDone: {
              target: "loaded",
              actions: [
                assign({
                  listFilter: ({ context }) => context.filter,
                  issues: ({ context, event }) =>
                    withCommitsSince(event.output, context.commits, context.listClock, context.filter),
                }),
                "reportCount",
              ],
            },
            onError: {
              target: "failed",
              actions: assign({ listError: ({ event }) => errorText(event.error) }),
            },
          },
        },
        loaded: {},
        failed: {},
      },
    },
    detail: {
      initial: "none",
      on: {
        "issue.select": {
          guard: ({ context, event }) => context.selected !== event.id,
          target: ".selected",
          actions: assign(({ context, event }) => ({
            ...freshSelection,
            selected: event.id,
            selToken: context.selToken + 1,
          })),
        },
      },
      states: {
        none: {},
        selected: {
          type: "parallel",
          states: {
            issue: {
              initial: "loading",
              on: { "detail.retry": { target: ".loading" } },
              states: {
                loading: {
                  entry: assign({ detailError: null, detailClock: ({ context }) => context.clock }),
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => context.selected ?? -1,
                    onDone: [
                      { guard: ({ event }) => event.output === null, target: "notFound" },
                      {
                        target: "loaded",
                        actions: assign({
                          detail: ({ context, event }) => {
                            const d = event.output;
                            if (d === null) return null;
                            let title = d.title;
                            for (const c of context.commits) {
                              if (c.clock > context.detailClock && c.op.id === d.id && c.result.kind === "rename") {
                                title = c.result.title;
                              }
                            }
                            return { ...d, title };
                          },
                        }),
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign({ detailError: ({ event }) => errorText(event.error) }),
                    },
                  },
                },
                loaded: {
                  initial: "searching",
                  states: {
                    searching: {
                      entry: assign({
                        related: [],
                        relatedError: null,
                        relatedQuery: ({ context }) => context.detail?.title ?? "",
                      }),
                      invoke: {
                        src: "searchRelated",
                        input: ({ context }) => context.relatedQuery,
                        onDone: { target: "found", actions: assign({ related: ({ event }) => event.output }) },
                        onError: {
                          target: "failed",
                          actions: assign({ relatedError: ({ event }) => errorText(event.error) }),
                        },
                      },
                    },
                    found: {},
                    failed: {},
                  },
                },
                notFound: {},
                failed: {},
              },
            },
            comments: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "fetchComments",
                    input: ({ context }) => context.selected ?? -1,
                    onDone: { target: "loaded", actions: assign({ comments: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ commentsError: ({ event }) => errorText(event.error) }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
            labels: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "fetchLabels",
                    input: ({ context }) => context.selected ?? -1,
                    onDone: { target: "loaded", actions: assign({ labels: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ labelsError: ({ event }) => errorText(event.error) }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
          },
        },
      },
    },
  },
});

