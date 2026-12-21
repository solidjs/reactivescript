import { assign, enqueueActions, fromPromise, raise, sendParent, setup } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { errorMessage, mutationId, mutationLogic, type MutationResultEvent } from "./mutation";

export type Filter = "open" | "closed";
type Origin = "detail" | "row";

/** An issue change sent to the server and not yet answered. */
type ListOp =
  | { seq: number; kind: "assign"; id: number; user: string; origin: Origin; token: number }
  | { seq: number; kind: "rename"; id: number; title: string; origin: Origin; token: number }
  | { seq: number; kind: "close"; id: number; origin: Origin; token: number };

/** A comment posted from this page: `sending` until the server accepts it. */
type Post = { seq: number; author: string; text: string; sending: boolean };

/** A label change sent to the server and not yet answered. */
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

export type IssuesContext = {
  user: string;
  filter: Filter;
  /** the list as the server last answered it, for `listFilter` */
  issues: Issue[];
  listFilter: Filter;
  listReady: boolean;
  listError: string | null;
  listOps: ListOp[];
  /** per `${kind}:${id}`, the sequence number of the newest accepted change applied to `issues` */
  confirmedSeq: Record<string, number>;
  rowError: string | null;

  selectedId: number | null;
  /** bumps on every selection, so answers meant for an earlier selection are told apart */
  token: number;
  detail: IssueDetail | null;
  detailError: string | null;
  titleInput: string;
  commentInput: string;
  labelInput: string;
  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  postError: string | null;
  labelError: string | null;

  comments: Comment[];
  commentsError: string | null;
  posts: Post[];

  labels: string[];
  labelsReady: boolean;
  labelsSeq: number;
  labelOps: LabelOp[];
  labelsError: string | null;

  relatedTitle: string | null;
  relatedHits: Hit[];
  relatedError: string | null;

  seq: number;
};

type Event =
  | { type: "user.change"; value: string }
  | { type: "filter.set"; value: Filter }
  | { type: "select"; id: number }
  | { type: "retry" }
  | { type: "titleInput.change"; value: string }
  | { type: "commentInput.change"; value: string }
  | { type: "labelInput.change"; value: string }
  | { type: "assign" }
  | { type: "rename" }
  | { type: "close" }
  | { type: "row.assign"; id: number }
  | { type: "row.close"; id: number }
  | { type: "post" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | { type: "related.check" }
  | { type: "related.open"; hitId: number }
  | MutationResultEvent;

export type IssuesParentEvent =
  | { type: "openCount"; n: number }
  | { type: "help.openRelated"; query: string; hitId: number };

// ---- derived views ----------------------------------------------------------------------------

/** The list as the page shows it: the server's answer with the changes still in flight applied. */
export function visibleIssues(c: IssuesContext): Issue[] {
  let rows = c.issues;
  for (const op of c.listOps) {
    if (op.kind === "close") {
      if (c.listFilter === "open") rows = rows.filter(i => i.id !== op.id);
    } else if (op.kind === "assign") {
      rows = rows.map(i => (i.id === op.id ? { ...i, assignee: op.user } : i));
    } else {
      rows = rows.map(i => (i.id === op.id ? { ...i, title: op.title } : i));
    }
  }
  return rows;
}

/** The selected issue's title as the detail heading shows it. */
export function detailTitle(c: IssuesContext): string | null {
  if (!c.detail) return null;
  const id = c.detail.id;
  let title = c.detail.title;
  for (const op of c.listOps) if (op.kind === "rename" && op.id === id) title = op.title;
  return title;
}

export function visibleLabels(c: IssuesContext): string[] {
  let labels = c.labels;
  for (const op of c.labelOps) {
    if (op.kind === "add") {
      if (!labels.includes(op.label)) labels = [...labels, op.label];
    } else {
      labels = labels.filter(l => l !== op.label);
    }
  }
  return labels;
}

const openCountOf = (c: IssuesContext) =>
  c.listReady && c.filter === "open" && c.listFilter === "open" ? visibleIssues(c).length : null;

const selectionReset = {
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
  labelsReady: false,
  labelsSeq: -1,
  labelOps: [],
  labelsError: null,
  relatedTitle: null,
  relatedHits: [],
  relatedError: null,
} satisfies Partial<IssuesContext>;

export const issuesMachine = setup({
  types: { context: {} as IssuesContext, events: {} as Event },
  actors: {
    fetchIssues: fromPromise<Issue[], { filter: Filter }>(({ input }) => api.fetchIssues(input.filter)),
    fetchIssue: fromPromise<IssueDetail | null, { id: number }>(({ input }) => api.fetchIssue(input.id)),
    fetchComments: fromPromise<Comment[], { id: number }>(({ input }) => api.fetchComments(input.id)),
    fetchLabels: fromPromise<string[], { id: number }>(({ input }) => api.fetchLabels(input.id)),
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    mutation: mutationLogic,
  },
  actions: {
    reportCount: enqueueActions(({ context, enqueue }) => {
      const n = openCountOf(context);
      if (n !== null) enqueue.sendParent({ type: "openCount", n } satisfies IssuesParentEvent);
    }),
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    issues: [],
    listFilter: "open",
    listReady: false,
    listError: null,
    listOps: [],
    confirmedSeq: {},
    rowError: null,
    selectedId: null,
    token: 0,
    ...selectionReset,
    seq: 0,
  },
  on: {
    "user.change": { actions: assign(({ event }) => ({ user: event.value })) },
    "titleInput.change": { actions: assign(({ event }) => ({ titleInput: event.value })) },
    "commentInput.change": { actions: assign(({ event }) => ({ commentInput: event.value })) },
    "labelInput.change": { actions: assign(({ event }) => ({ labelInput: event.value })) },

    assign: {
      guard: ({ context }) => context.selectedId !== null && context.user.trim() !== "",
      actions: enqueueActions(({ context, enqueue }) => {
        const seq = context.seq;
        const id = context.selectedId!;
        const user = context.user.trim();
        enqueue.assign({
          seq: seq + 1,
          assignError: null,
          listOps: [...context.listOps, { seq, kind: "assign", id, user, origin: "detail", token: context.token }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.assign(id, user) } });
      }),
    },
    "row.assign": {
      guard: ({ context }) => context.user.trim() !== "",
      actions: enqueueActions(({ context, event, enqueue }) => {
        const seq = context.seq;
        const id = event.id;
        const user = context.user.trim();
        enqueue.assign({
          seq: seq + 1,
          rowError: null,
          listOps: [...context.listOps, { seq, kind: "assign", id, user, origin: "row", token: context.token }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.assign(id, user) } });
      }),
    },
    rename: {
      guard: ({ context }) => context.selectedId !== null && context.titleInput.trim() !== "",
      actions: enqueueActions(({ context, enqueue }) => {
        const seq = context.seq;
        const id = context.selectedId!;
        const title = context.titleInput.trim();
        enqueue.assign({
          seq: seq + 1,
          renameError: null,
          listOps: [...context.listOps, { seq, kind: "rename", id, title, origin: "detail", token: context.token }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.renameIssue(id, title) } });
      }),
    },
    close: {
      guard: ({ context }) => context.selectedId !== null,
      actions: [
        enqueueActions(({ context, enqueue }) => {
          const seq = context.seq;
          const id = context.selectedId!;
          enqueue.assign({
            seq: seq + 1,
            closeError: null,
            listOps: [...context.listOps, { seq, kind: "close", id, origin: "detail", token: context.token }],
          });
          enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.closeIssue(id) } });
        }),
        "reportCount",
      ],
    },
    "row.close": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const seq = context.seq;
          const id = event.id;
          enqueue.assign({
            seq: seq + 1,
            rowError: null,
            listOps: [...context.listOps, { seq, kind: "close", id, origin: "row", token: context.token }],
          });
          enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.closeIssue(id) } });
        }),
        "reportCount",
      ],
    },
    post: {
      guard: ({ context }) =>
        context.selectedId !== null && context.commentInput.trim() !== "" && context.user.trim() !== "",
      actions: enqueueActions(({ context, enqueue }) => {
        const seq = context.seq;
        const id = context.selectedId!;
        const author = context.user.trim();
        const text = context.commentInput.trim();
        enqueue.assign({
          seq: seq + 1,
          postError: null,
          commentInput: "",
          posts: [...context.posts, { seq, author, text, sending: true }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.addComment(id, author, text) } });
      }),
    },
    "label.add": {
      guard: ({ context }) => {
        const label = context.labelInput.trim();
        return context.selectedId !== null && context.labelsReady && label !== "" && !visibleLabels(context).includes(label);
      },
      actions: enqueueActions(({ context, enqueue }) => {
        const seq = context.seq;
        const id = context.selectedId!;
        const label = context.labelInput.trim();
        enqueue.assign({
          seq: seq + 1,
          labelError: null,
          labelInput: "",
          labelOps: [...context.labelOps, { seq, kind: "add", label }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.addLabel(id, label) } });
      }),
    },
    "label.remove": {
      guard: ({ context, event }) => context.selectedId !== null && visibleLabels(context).includes(event.label),
      actions: enqueueActions(({ context, event, enqueue }) => {
        const seq = context.seq;
        const id = context.selectedId!;
        const label = event.label;
        enqueue.assign({
          seq: seq + 1,
          labelError: null,
          labelOps: [...context.labelOps, { seq, kind: "remove", label }],
        });
        enqueue.spawnChild("mutation", { id: mutationId(seq), input: { seq, run: () => api.removeLabel(id, label) } });
      }),
    },

    "mutation.done": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          enqueue.stopChild(mutationId(event.seq));
          const op = context.listOps.find(o => o.seq === event.seq);
          if (op) {
            const listOps = context.listOps.filter(o => o !== op);
            const key = `${op.kind}:${op.id}`;
            const newer = event.seq > (context.confirmedSeq[key] ?? -1);
            const confirmedSeq = newer ? { ...context.confirmedSeq, [key]: event.seq } : context.confirmedSeq;
            if (op.kind === "close") {
              const issues = context.listFilter === "open" ? context.issues.filter(i => i.id !== op.id) : context.issues;
              enqueue.assign({ listOps, issues });
            } else if (op.kind === "assign") {
              const out = event.output as { id: number; assignee: string } | null;
              const assignee = out?.assignee ?? op.user;
              const issues = newer ? context.issues.map(i => (i.id === op.id ? { ...i, assignee } : i)) : context.issues;
              enqueue.assign({ listOps, issues, confirmedSeq });
            } else {
              const out = event.output as { id: number; title: string } | null;
              const title = out?.title ?? op.title;
              const issues = newer ? context.issues.map(i => (i.id === op.id ? { ...i, title } : i)) : context.issues;
              const detail = newer && context.detail?.id === op.id ? { ...context.detail, title } : context.detail;
              enqueue.assign({ listOps, issues, detail, confirmedSeq });
            }
            return;
          }
          const post = context.posts.find(p => p.seq === event.seq);
          if (post) {
            const out = event.output as Comment | null;
            enqueue.assign({
              posts: context.posts.map(p =>
                p === post ? { ...p, author: out?.author ?? p.author, text: out?.text ?? p.text, sending: false } : p,
              ),
            });
            return;
          }
          const labelOp = context.labelOps.find(o => o.seq === event.seq);
          if (labelOp) {
            const newer = event.seq > context.labelsSeq;
            const out = event.output;
            const valid = Array.isArray(out);
            enqueue.assign({
              labelOps: context.labelOps.filter(o => o !== labelOp),
              labels: newer && valid ? (out as string[]) : context.labels,
              labelsSeq: newer && valid ? event.seq : context.labelsSeq,
            });
          }
        }),
        "reportCount",
      ],
    },
    "mutation.failed": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          enqueue.stopChild(mutationId(event.seq));
          const op = context.listOps.find(o => o.seq === event.seq);
          if (op) {
            const listOps = context.listOps.filter(o => o !== op);
            if (op.origin === "row") {
              enqueue.assign({ listOps, rowError: event.message });
            } else if (op.token !== context.token) {
              enqueue.assign({ listOps });
            } else if (op.kind === "assign") {
              enqueue.assign({ listOps, assignError: event.message });
            } else if (op.kind === "rename") {
              enqueue.assign({ listOps, renameError: event.message });
            } else {
              enqueue.assign({ listOps, closeError: event.message });
            }
            return;
          }
          if (context.posts.some(p => p.seq === event.seq)) {
            enqueue.assign({ posts: context.posts.filter(p => p.seq !== event.seq), postError: event.message });
            return;
          }
          if (context.labelOps.some(o => o.seq === event.seq)) {
            enqueue.assign({ labelOps: context.labelOps.filter(o => o.seq !== event.seq), labelError: event.message });
          }
        }),
        "reportCount",
      ],
    },
    "related.open": {
      guard: ({ context }) => context.relatedTitle !== null,
      actions: sendParent(({ context, event }) => ({
        type: "help.openRelated",
        query: context.relatedTitle ?? "",
        hitId: event.hitId,
      }) satisfies IssuesParentEvent),
    },
  },
  states: {
    list: {
      initial: "loading",
      on: {
        "filter.set": {
          guard: ({ context, event }) => event.value !== context.filter,
          target: ".loading",
          actions: assign(({ event }) => ({ filter: event.value })),
        },
      },
      states: {
        loading: {
          entry: assign({ listReady: false, listError: null }),
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => ({ filter: context.filter }),
            onDone: {
              target: "loaded",
              actions: [
                assign(({ context, event }) => ({ issues: event.output, listFilter: context.filter, listReady: true })),
                "reportCount",
              ],
            },
            onError: {
              target: "failed",
              actions: assign(({ event }) => ({ listError: errorMessage(event.error) })),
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
        select: {
          guard: ({ context, event }) => event.id !== context.selectedId,
          target: ".selected",
          actions: assign(({ context, event }) => ({
            ...selectionReset,
            selectedId: event.id,
            token: context.token + 1,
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
              on: { retry: { target: ".loading" } },
              states: {
                loading: {
                  entry: assign({ detailError: null }),
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => ({ id: context.selectedId ?? -1 }),
                    onDone: [
                      {
                        guard: ({ event }) => event.output === null,
                        target: "notFound",
                        actions: assign({ detail: null }),
                      },
                      {
                        target: "loaded",
                        actions: [assign(({ event }) => ({ detail: event.output })), raise({ type: "related.check" })],
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign(({ event }) => ({ detail: null, detailError: errorMessage(event.error) })),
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
                    input: ({ context }) => ({ id: context.selectedId ?? -1 }),
                    onDone: { target: "loaded", actions: assign(({ event }) => ({ comments: event.output })) },
                    onError: {
                      target: "failed",
                      actions: assign(({ event }) => ({ commentsError: errorMessage(event.error) })),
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
                    input: ({ context }) => ({ id: context.selectedId ?? -1 }),
                    onDone: {
                      target: "loaded",
                      actions: assign(({ context, event }) => ({
                        // a change answered while this was loading is newer than this answer
                        labels: context.labelsSeq >= 0 ? context.labels : event.output,
                        labelsReady: true,
                      })),
                    },
                    onError: {
                      target: "failed",
                      actions: assign(({ event }) => ({ labelsError: errorMessage(event.error) })),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
            related: {
              initial: "idle",
              on: {
                "related.check": {
                  guard: ({ context }) => context.detail !== null && context.detail.title !== context.relatedTitle,
                  target: ".searching",
                  actions: assign(({ context }) => ({ relatedTitle: context.detail?.title ?? null })),
                },
              },
              states: {
                idle: {},
                searching: {
                  entry: assign({ relatedHits: [], relatedError: null }),
                  invoke: {
                    src: "search",
                    input: ({ context }) => ({ q: context.relatedTitle ?? "" }),
                    onDone: { target: "done", actions: assign(({ event }) => ({ relatedHits: event.output })) },
                    onError: {
                      target: "failed",
                      actions: assign(({ event }) => ({ relatedError: errorMessage(event.error) })),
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
