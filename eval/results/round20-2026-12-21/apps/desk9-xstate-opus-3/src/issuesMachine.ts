import { assign, enqueueActions, fromPromise, raise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import { errorMessage, fromRequest, requestActorId, type RequestSettled } from "./request";
import type { HelpInput } from "./helpMachine";

export type Filter = "open" | "closed";

/** A change the user asked of the server, shown optimistically until the server answers. */
export type OpAction =
  | { kind: "assign"; issueId: number; user: string }
  | { kind: "rename"; issueId: number; title: string }
  | { kind: "close"; issueId: number }
  | { kind: "post"; issueId: number; author: string; text: string }
  | { kind: "addLabel"; issueId: number; label: string }
  | { kind: "removeLabel"; issueId: number; label: string };

export type OpResult =
  | { kind: "assign"; value: { id: number; assignee: string } }
  | { kind: "rename"; value: { id: number; title: string } }
  | { kind: "close"; value: { id: number } }
  | { kind: "post"; value: Comment }
  | { kind: "addLabel" | "removeLabel"; value: string[] };

export type Op = {
  requestId: number;
  /** where the user started it: a list row, or the detail of the selection `token` */
  origin: "row" | "detail";
  token: number;
  action: OpAction;
};

export type DetailErrors = {
  assign: string | null;
  rename: string | null;
  close: string | null;
  post: string | null;
  label: string | null;
};

const NO_ERRORS: DetailErrors = { assign: null, rename: null, close: null, post: null, label: null };

export interface IssuesContext {
  user: string;
  filter: Filter;
  /** the server's lists as last loaded (and as confirmed changes left them) */
  lists: { open: Issue[] | null; closed: Issue[] | null };
  listError: string | null;
  /** changes in flight, oldest first */
  ops: Op[];
  nextRequestId: number;
  /** per `<issue>:<field>`, the newest request whose answer has been applied */
  confirmed: Record<string, number>;
  rowError: string | null;

  selection: { id: number; token: number } | null;
  nextToken: number;
  detail: IssueDetail | null;
  detailError: string | null;
  comments: Comment[];
  commentsError: string | null;
  /** posts the server accepted since the comments loaded */
  sent: { requestId: number; comment: Comment }[];
  labels: string[];
  labelsRequestId: number;
  labelsError: string | null;
  related: Hit[];
  relatedFor: string | null;
  relatedError: string | null;
  errors: DetailErrors;
  titleInput: string;
  commentInput: string;
  labelInput: string;
}

export type IssuesEvent =
  | { type: "user.change"; value: string }
  | { type: "filter.set"; filter: Filter }
  | { type: "issue.select"; id: number }
  | { type: "detail.retry" }
  | { type: "titleInput.change"; value: string }
  | { type: "commentInput.change"; value: string }
  | { type: "labelInput.change"; value: string }
  | { type: "detail.assign" }
  | { type: "detail.rename" }
  | { type: "detail.close" }
  | { type: "comment.post" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | { type: "row.assign"; id: number }
  | { type: "row.close"; id: number }
  | { type: "related.open"; hitId: number }
  | { type: "detail.loaded" }
  | RequestSettled<OpResult>;

// ---------------------------------------------------------------------------------------------------------------
// Derived views: the server's state with the changes still in flight laid over it.

function overlayIssues(issues: Issue[], ops: Op[], filter: Filter): Issue[] {
  let rows = issues;
  for (const { action: a } of ops) {
    if (a.kind === "assign") rows = rows.map(i => (i.id === a.issueId ? { ...i, assignee: a.user } : i));
    else if (a.kind === "rename") rows = rows.map(i => (i.id === a.issueId ? { ...i, title: a.title } : i));
    else if (a.kind === "close" && filter === "open") rows = rows.filter(i => i.id !== a.issueId);
  }
  return rows;
}

/** The rows of the list as shown, or null while it has nothing to show. */
export function visibleIssues(c: IssuesContext): Issue[] | null {
  const base = c.lists[c.filter];
  return base ? overlayIssues(base, c.ops, c.filter) : null;
}

/** The number of open issues as the open list shows them, or null before they first load. */
export function openCount(c: IssuesContext): number | null {
  return c.lists.open ? overlayIssues(c.lists.open, c.ops, "open").length : null;
}

const selectionOps = (c: IssuesContext) =>
  c.selection ? c.ops.filter(op => op.origin === "detail" && op.token === c.selection?.token) : [];

/** The detail heading's title, with a rename in flight shown. */
export function detailTitle(c: IssuesContext): string | null {
  if (!c.detail) return null;
  let title = c.detail.title;
  for (const { action: a } of c.ops) if (a.kind === "rename" && a.issueId === c.detail.id) title = a.title;
  return title;
}

export function visibleLabels(c: IssuesContext): string[] {
  let labels = c.labels;
  for (const { action: a } of selectionOps(c)) {
    if (a.kind === "addLabel" && !labels.includes(a.label)) labels = [...labels, a.label];
    else if (a.kind === "removeLabel") labels = labels.filter(l => l !== a.label);
  }
  return labels;
}

export type CommentRow = { key: string; author: string; text: string; sending: boolean };

export function visibleComments(c: IssuesContext): CommentRow[] {
  const loaded = c.comments.map((cm, i) => ({ key: `c${i}`, author: cm.author, text: cm.text, sending: false }));
  const posts: (CommentRow & { order: number })[] = c.sent.map(s => ({
    key: `p${s.requestId}`,
    order: s.requestId,
    author: s.comment.author,
    text: s.comment.text,
    sending: false,
  }));
  for (const op of selectionOps(c)) {
    const a = op.action;
    if (a.kind === "post")
      posts.push({ key: `p${op.requestId}`, order: op.requestId, author: a.author, text: a.text, sending: true });
  }
  posts.sort((x, y) => x.order - y.order);
  return [...loaded, ...posts.map(({ key, author, text, sending }) => ({ key, author, text, sending }))];
}

// ---------------------------------------------------------------------------------------------------------------

const errorKey = (a: OpAction): keyof DetailErrors =>
  a.kind === "addLabel" || a.kind === "removeLabel" ? "label" : a.kind;

function newOp(c: IssuesContext, origin: Op["origin"], action: OpAction): Op {
  return { requestId: c.nextRequestId, origin, token: c.selection?.token ?? 0, action };
}

function runOp(op: Op): Promise<OpResult> {
  const a = op.action;
  switch (a.kind) {
    case "assign":
      return api.assign(a.issueId, a.user).then(value => ({ kind: "assign", value }));
    case "rename":
      return api.renameIssue(a.issueId, a.title).then(value => ({ kind: "rename", value }));
    case "close":
      return api.closeIssue(a.issueId).then(value => ({ kind: "close", value }));
    case "post":
      return api.addComment(a.issueId, a.author, a.text).then(value => ({ kind: "post", value }));
    case "addLabel":
      return api.addLabel(a.issueId, a.label).then(value => ({ kind: "addLabel", value }));
    case "removeLabel":
      return api.removeLabel(a.issueId, a.label).then(value => ({ kind: "removeLabel", value }));
  }
}

const selectedId = (c: IssuesContext) => c.selection?.id ?? 0;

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
    search: fromPromise<Hit[], string>(({ input }) => api.search(input)),
    change: fromRequest<Op, OpResult>(runOp),
  },
  actions: {
    reportCount: sendParent(({ context }: { context: IssuesContext }) => ({
      type: "issues.count",
      count: openCount(context),
    })),
    startOp: enqueueActions(({ context, enqueue }, op: Op) => {
      enqueue.assign({
        ops: [...context.ops, op],
        nextRequestId: op.requestId + 1,
        ...(op.origin === "row"
          ? { rowError: null }
          : { errors: { ...context.errors, [errorKey(op.action)]: null } }),
      });
      enqueue.spawnChild("change", { id: requestActorId(op.requestId), input: op });
    }),
  },
  guards: {
    relatedStale: ({ context }) => context.detail?.title !== context.relatedFor || context.relatedError !== null,
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    lists: { open: null, closed: null },
    listError: null,
    ops: [],
    nextRequestId: 1,
    confirmed: {},
    rowError: null,
    selection: null,
    nextToken: 1,
    detail: null,
    detailError: null,
    comments: [],
    commentsError: null,
    sent: [],
    labels: [],
    labelsRequestId: 0,
    labelsError: null,
    related: [],
    relatedFor: null,
    relatedError: null,
    errors: NO_ERRORS,
    titleInput: "",
    commentInput: "",
    labelInput: "",
  },
  on: {
    "user.change": { actions: assign({ user: ({ event }) => event.value }) },
    "row.assign": {
      actions: {
        type: "startOp",
        params: ({ context, event }) => newOp(context, "row", { kind: "assign", issueId: event.id, user: context.user }),
      },
    },
    "row.close": {
      guard: ({ context }) => context.filter === "open",
      actions: [
        { type: "startOp", params: ({ context, event }) => newOp(context, "row", { kind: "close", issueId: event.id }) },
        "reportCount",
      ],
    },
    "request.ok": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const op = context.ops.find(o => o.requestId === event.requestId);
          enqueue.stopChild(requestActorId(event.requestId));
          if (!op) return;
          const ops = context.ops.filter(o => o !== op);
          const current = op.origin === "detail" && op.token === context.selection?.token;
          const r = event.result;
          const fresher = (field: string) => op.requestId > (context.confirmed[`${op.action.issueId}:${field}`] ?? 0);
          const confirm = (field: string) => ({ ...context.confirmed, [`${op.action.issueId}:${field}`]: op.requestId });
          const patchLists = (f: (i: Issue) => Issue) => ({
            open: context.lists.open?.map(f) ?? null,
            closed: context.lists.closed?.map(f) ?? null,
          });

          if (r.kind === "assign") {
            if (!fresher("assignee")) return enqueue.assign({ ops });
            const { id, assignee } = r.value;
            enqueue.assign({
              ops,
              confirmed: confirm("assignee"),
              lists: patchLists(i => (i.id === id ? { ...i, assignee } : i)),
            });
          } else if (r.kind === "rename") {
            if (!fresher("title")) return enqueue.assign({ ops });
            const { id, title } = r.value;
            enqueue.assign({
              ops,
              confirmed: confirm("title"),
              lists: patchLists(i => (i.id === id ? { ...i, title } : i)),
              detail: context.detail && context.detail.id === id ? { ...context.detail, title } : context.detail,
            });
          } else if (r.kind === "close") {
            const id = op.action.issueId;
            enqueue.assign({
              ops,
              lists: { ...context.lists, open: context.lists.open?.filter(i => i.id !== id) ?? null },
            });
          } else if (r.kind === "post") {
            enqueue.assign({
              ops,
              sent: current ? [...context.sent, { requestId: op.requestId, comment: r.value }] : context.sent,
            });
          } else if (current && op.requestId > context.labelsRequestId) {
            enqueue.assign({ ops, labels: r.value, labelsRequestId: op.requestId });
          } else {
            enqueue.assign({ ops });
          }
        }),
        "reportCount",
      ],
    },
    "request.fail": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const op = context.ops.find(o => o.requestId === event.requestId);
          enqueue.stopChild(requestActorId(event.requestId));
          if (!op) return;
          const ops = context.ops.filter(o => o !== op);
          if (op.origin === "row") enqueue.assign({ ops, rowError: event.message });
          else if (op.token === context.selection?.token)
            enqueue.assign({ ops, errors: { ...context.errors, [errorKey(op.action)]: event.message } });
          else enqueue.assign({ ops });
        }),
        "reportCount",
      ],
    },
  },
  states: {
    list: {
      initial: "loading",
      on: {
        "filter.set": {
          guard: ({ context, event }) => event.filter !== context.filter,
          target: ".loading",
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        loading: {
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => context.filter,
            onDone: {
              target: "ready",
              actions: [
                assign(({ context, event }) => ({
                  lists: { ...context.lists, [context.filter]: event.output },
                  listError: null,
                })),
                "reportCount",
              ],
            },
            onError: {
              target: "failed",
              actions: assign({ listError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        ready: {},
        failed: {
          on: {
            // choosing a filter again after a failure tries again
            "filter.set": { target: "loading", actions: assign({ filter: ({ event }) => event.filter }) },
          },
        },
      },
    },
    selection: {
      initial: "none",
      on: {
        "issue.select": {
          guard: ({ context, event }) => context.selection?.id !== event.id,
          target: ".selected",
          actions: assign(({ context, event }) => ({
            selection: { id: event.id, token: context.nextToken },
            nextToken: context.nextToken + 1,
            detail: null,
            detailError: null,
            comments: [],
            commentsError: null,
            sent: [],
            labels: [],
            labelsRequestId: 0,
            labelsError: null,
            related: [],
            relatedFor: null,
            relatedError: null,
            errors: NO_ERRORS,
            titleInput: "",
            commentInput: "",
            labelInput: "",
          })),
        },
      },
      states: {
        none: {},
        selected: {
          type: "parallel",
          on: {
            "titleInput.change": { actions: assign({ titleInput: ({ event }) => event.value }) },
            "commentInput.change": { actions: assign({ commentInput: ({ event }) => event.value }) },
            "labelInput.change": { actions: assign({ labelInput: ({ event }) => event.value }) },
            "detail.assign": {
              actions: {
                type: "startOp",
                params: ({ context }) =>
                  newOp(context, "detail", { kind: "assign", issueId: selectedId(context), user: context.user }),
              },
            },
            "detail.rename": {
              guard: ({ context }) => context.titleInput.trim() !== "",
              actions: [
                {
                  type: "startOp",
                  params: ({ context }) =>
                    newOp(context, "detail", {
                      kind: "rename",
                      issueId: selectedId(context),
                      title: context.titleInput.trim(),
                    }),
                },
                assign({ titleInput: "" }),
              ],
            },
            "detail.close": {
              actions: [
                {
                  type: "startOp",
                  params: ({ context }) => newOp(context, "detail", { kind: "close", issueId: selectedId(context) }),
                },
                "reportCount",
              ],
            },
            "comment.post": {
              guard: ({ context }) => context.commentInput.trim() !== "",
              actions: [
                {
                  type: "startOp",
                  params: ({ context }) =>
                    newOp(context, "detail", {
                      kind: "post",
                      issueId: selectedId(context),
                      author: context.user,
                      text: context.commentInput.trim(),
                    }),
                },
                assign({ commentInput: "" }),
              ],
            },
            "related.open": {
              actions: sendParent(({ context, event }) => ({
                type: "help.related",
                input: {
                  query: context.relatedFor ?? "",
                  hits: context.related,
                  selectedId: event.hitId,
                } satisfies HelpInput,
              })),
            },
          },
          states: {
            detail: {
              initial: "loading",
              on: { "detail.retry": { target: ".loading", } },
              states: {
                loading: {
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => selectedId(context),
                    onDone: [
                      { guard: ({ event }) => event.output === null, target: "notFound" },
                      {
                        target: "loaded",
                        actions: [
                          assign({ detail: ({ event }) => event.output, detailError: null }),
                          raise({ type: "detail.loaded" }),
                        ],
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign({ detailError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                loaded: {},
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
                    input: ({ context }) => selectedId(context),
                    onDone: {
                      target: "loaded",
                      actions: assign({
                        comments: ({ event }) => event.output,
                        // what the answer already holds is not shown twice
                        sent: ({ context, event }) =>
                          context.sent.filter(
                            s => !event.output.some(c => c.author === s.comment.author && c.text === s.comment.text),
                          ),
                      }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ commentsError: ({ event }) => errorMessage(event.error) }),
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
                    input: ({ context }) => selectedId(context),
                    onDone: { target: "loaded", actions: assign({ labels: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ labelsError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                loaded: {
                  on: {
                    "label.add": {
                      guard: ({ context }) => {
                        const label = context.labelInput.trim();
                        return label !== "" && !visibleLabels(context).includes(label);
                      },
                      actions: [
                        {
                          type: "startOp",
                          params: ({ context }) =>
                            newOp(context, "detail", {
                              kind: "addLabel",
                              issueId: selectedId(context),
                              label: context.labelInput.trim(),
                            }),
                        },
                        assign({ labelInput: "" }),
                      ],
                    },
                    "label.remove": {
                      guard: ({ context, event }) => visibleLabels(context).includes(event.label),
                      actions: {
                        type: "startOp",
                        params: ({ context, event }) =>
                          newOp(context, "detail", {
                            kind: "removeLabel",
                            issueId: selectedId(context),
                            label: event.label,
                          }),
                      },
                    },
                  },
                },
                failed: {},
              },
            },
            related: {
              initial: "idle",
              on: {
                "detail.loaded": {
                  guard: "relatedStale",
                  target: ".searching",
                  actions: assign({
                    relatedFor: ({ context }) => context.detail?.title ?? "",
                    relatedError: null,
                  }),
                },
              },
              states: {
                idle: {},
                searching: {
                  invoke: {
                    src: "search",
                    input: ({ context }) => context.relatedFor ?? "",
                    onDone: { target: "done", actions: assign({ related: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ relatedError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                done: {},
                failed: {},
              },
            },
          },
        },
      },
    },
  },
});
