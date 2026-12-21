import { assign, enqueueActions, raise, sendParent, setup } from "xstate";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import {
  errorMessage,
  fetchCommentsLogic,
  fetchIssueLogic,
  fetchIssuesLogic,
  fetchLabelsLogic,
  mutationMachine,
  searchLogic,
  type Mutation,
  type MutationEvent,
} from "./requests";

export type Filter = "open" | "closed";

/** An issue-level change in the air: it shows in the list (and heading) until the server answers. */
export type IssueOp = { opId: number; source: "row" | "detail"; selSeq: number } & (
  | { kind: "assign"; id: number; user: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "close"; id: number }
);
export type PostOp = { opId: number; author: string; text: string; status: "sending" | "sent" };
export type LabelOp = { opId: number; kind: "add" | "remove"; label: string };

type DetailErrors = {
  assign: string | null;
  rename: string | null;
  close: string | null;
  post: string | null;
  label: string | null;
};
const noErrors: DetailErrors = { assign: null, rename: null, close: null, post: null, label: null };

export type IssuesContext = {
  user: string;
  filter: Filter;
  listStatus: "loading" | "loaded" | "failed";
  issues: Issue[];
  listError: string;
  ops: IssueOp[];
  rowError: string | null;
  nextOpId: number;

  /** the selected issue's id, and a number that changes on every selection */
  selected: number | null;
  selSeq: number;
  detail: IssueDetail | null;
  detailError: string;
  errors: DetailErrors;
  titleDraft: string;
  commentDraft: string;
  labelDraft: string;

  comments: Comment[];
  commentsError: string;
  posts: PostOp[];

  labels: string[];
  /** the op id whose answer `labels` reflects (0: the fetch) */
  labelsAnswer: number;
  labelsError: string;
  labelOps: LabelOp[];

  relatedQuery: string | null;
  related: Hit[];
  relatedError: string;
};

export type IssuesEvent =
  | { type: "user.change"; value: string }
  | { type: "filter.set"; filter: Filter }
  | { type: "issue.select"; id: number }
  | { type: "detail.retry" }
  | { type: "detail.loaded"; title: string }
  | { type: "title.change"; value: string }
  | { type: "comment.change"; value: string }
  | { type: "label.change"; value: string }
  | { type: "assign.click" }
  | { type: "rename.click" }
  | { type: "close.click" }
  | { type: "post.click" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | { type: "row.assign"; id: number }
  | { type: "row.close"; id: number }
  | { type: "related.open"; hitId: number }
  | MutationEvent;

/** Events this page sends to the app. */
export type IssuesParentEvent =
  | { type: "issues.count"; count: number }
  | { type: "help.openRelated"; query: string; hits: Hit[]; selectedId: number };

// ---------------------------------------------------------------------------
// What the screen shows: the server's answers with the changes in the air on top.
// ---------------------------------------------------------------------------

export function visibleIssues(ctx: IssuesContext): Issue[] {
  let rows = ctx.issues;
  for (const op of ctx.ops) {
    if (op.kind === "close") {
      if (ctx.filter === "open") rows = rows.filter(i => i.id !== op.id);
    } else if (op.kind === "assign") {
      rows = rows.map(i => (i.id === op.id ? { ...i, assignee: op.user } : i));
    } else {
      rows = rows.map(i => (i.id === op.id ? { ...i, title: op.title } : i));
    }
  }
  return rows;
}

export function visibleTitle(ctx: IssuesContext, detail: IssueDetail): string {
  let title = detail.title;
  for (const op of ctx.ops) if (op.kind === "rename" && op.id === detail.id) title = op.title;
  return title;
}

export function visibleComments(ctx: IssuesContext): { text: string; sending: boolean; key: string }[] {
  return [
    ...ctx.comments.map((c, i) => ({ text: `${c.author}: ${c.text}`, sending: false, key: `c${i}` })),
    ...ctx.posts.map(p => ({ text: `${p.author}: ${p.text}`, sending: p.status === "sending", key: `p${p.opId}` })),
  ];
}

export function visibleLabels(ctx: IssuesContext): string[] {
  let labels = ctx.labels;
  for (const op of ctx.labelOps) {
    if (op.kind === "add") {
      if (!labels.includes(op.label)) labels = [...labels, op.label];
    } else {
      labels = labels.filter(l => l !== op.label);
    }
  }
  return labels;
}

function startMutation(
  ctx: IssuesContext,
  spawn: (src: "mutation", options: { id: string; input: { opId: number; mutation: Mutation } }) => unknown,
  mutation: Mutation,
): number {
  const opId = ctx.nextOpId;
  spawn("mutation", { id: `op-${opId}`, input: { opId, mutation } });
  return opId;
}

const selectionReset = {
  detail: null,
  detailError: "",
  errors: noErrors,
  titleDraft: "",
  commentDraft: "",
  labelDraft: "",
  comments: [],
  commentsError: "",
  posts: [],
  labels: [],
  labelsAnswer: 0,
  labelsError: "",
  labelOps: [],
  relatedQuery: null,
  related: [],
  relatedError: "",
} satisfies Partial<IssuesContext>;

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
  },
  actors: {
    fetchIssues: fetchIssuesLogic,
    fetchIssue: fetchIssueLogic,
    fetchComments: fetchCommentsLogic,
    fetchLabels: fetchLabelsLogic,
    search: searchLogic,
    mutation: mutationMachine,
  },
  guards: {
    hasSelection: ({ context }) => context.selected !== null,
    hasUser: ({ context }) => context.user.trim() !== "",
  },
  actions: {
    /** tells the app how many open issues the list shows, while it shows them */
    reportCount: enqueueActions(({ context, enqueue }) => {
      if (context.listStatus === "loaded" && context.filter === "open") {
        const event: IssuesParentEvent = { type: "issues.count", count: visibleIssues(context).length };
        enqueue.sendParent(event);
      }
    }),
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    listStatus: "loading",
    issues: [],
    listError: "",
    ops: [],
    rowError: null,
    nextOpId: 1,
    selected: null,
    selSeq: 0,
    ...selectionReset,
  },
  on: {
    "user.change": { actions: assign({ user: ({ event }) => event.value }) },
    "title.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
    "comment.change": { actions: assign({ commentDraft: ({ event }) => event.value }) },
    "label.change": { actions: assign({ labelDraft: ({ event }) => event.value }) },

    // --- issue-level changes, from the detail ---
    "assign.click": {
      guard: ({ context }) => context.selected !== null && context.user.trim() !== "",
      actions: [
        assign(({ context, spawn }) => {
          const id = context.selected!;
          const opId = startMutation(context, spawn, { kind: "assign", id, user: context.user });
          return {
            nextOpId: opId + 1,
            errors: { ...context.errors, assign: null },
            ops: [...context.ops, { opId, source: "detail", selSeq: context.selSeq, kind: "assign", id, user: context.user } as const],
          };
        }),
        "reportCount",
      ],
    },
    "rename.click": {
      guard: ({ context }) => context.selected !== null && context.titleDraft.trim() !== "",
      actions: assign(({ context, spawn }) => {
        const id = context.selected!;
        const title = context.titleDraft;
        const opId = startMutation(context, spawn, { kind: "rename", id, title });
        return {
          nextOpId: opId + 1,
          errors: { ...context.errors, rename: null },
          ops: [...context.ops, { opId, source: "detail", selSeq: context.selSeq, kind: "rename", id, title } as const],
        };
      }),
    },
    "close.click": {
      guard: "hasSelection",
      actions: [
        assign(({ context, spawn }) => {
          const id = context.selected!;
          const opId = startMutation(context, spawn, { kind: "close", id });
          return {
            nextOpId: opId + 1,
            errors: { ...context.errors, close: null },
            ops: [...context.ops, { opId, source: "detail", selSeq: context.selSeq, kind: "close", id } as const],
          };
        }),
        "reportCount",
      ],
    },

    // --- issue-level changes, from a row's buttons ---
    "row.assign": {
      guard: "hasUser",
      actions: [
        assign(({ context, event, spawn }) => {
          const opId = startMutation(context, spawn, { kind: "assign", id: event.id, user: context.user });
          return {
            nextOpId: opId + 1,
            rowError: null,
            ops: [...context.ops, { opId, source: "row", selSeq: context.selSeq, kind: "assign", id: event.id, user: context.user } as const],
          };
        }),
        "reportCount",
      ],
    },
    "row.close": {
      actions: [
        assign(({ context, event, spawn }) => {
          const opId = startMutation(context, spawn, { kind: "close", id: event.id });
          return {
            nextOpId: opId + 1,
            rowError: null,
            ops: [...context.ops, { opId, source: "row", selSeq: context.selSeq, kind: "close", id: event.id } as const],
          };
        }),
        "reportCount",
      ],
    },

    // --- comments and labels of the selected issue ---
    "post.click": {
      guard: ({ context }) => context.selected !== null && context.commentDraft.trim() !== "",
      actions: assign(({ context, spawn }) => {
        const text = context.commentDraft;
        const author = context.user;
        const opId = startMutation(context, spawn, { kind: "addComment", id: context.selected!, author, text });
        return {
          nextOpId: opId + 1,
          commentDraft: "",
          errors: { ...context.errors, post: null },
          posts: [...context.posts, { opId, author, text, status: "sending" } as const],
        };
      }),
    },
    "label.add": {
      guard: ({ context }) => {
        const label = context.labelDraft.trim();
        return context.selected !== null && label !== "" && !visibleLabels(context).includes(label);
      },
      actions: assign(({ context, spawn }) => {
        const label = context.labelDraft.trim();
        const opId = startMutation(context, spawn, { kind: "addLabel", id: context.selected!, label });
        return {
          nextOpId: opId + 1,
          labelDraft: "",
          errors: { ...context.errors, label: null },
          labelOps: [...context.labelOps, { opId, kind: "add", label } as const],
        };
      }),
    },
    "label.remove": {
      guard: ({ context, event }) => context.selected !== null && visibleLabels(context).includes(event.label),
      actions: assign(({ context, event, spawn }) => {
        const opId = startMutation(context, spawn, { kind: "removeLabel", id: context.selected!, label: event.label });
        return {
          nextOpId: opId + 1,
          errors: { ...context.errors, label: null },
          labelOps: [...context.labelOps, { opId, kind: "remove", label: event.label } as const],
        };
      }),
    },

    // --- answers to changes ---
    "mutation.done": {
      actions: [
        assign(({ context, event }) => {
          const { opId, result } = event;
          const op = context.ops.find(o => o.opId === opId);
          if (op) {
            const ops = context.ops.filter(o => o !== op);
            if (result.kind === "assign") {
              const { id, assignee } = result.value;
              return { ops, issues: context.issues.map(i => (i.id === id ? { ...i, assignee } : i)) };
            }
            if (result.kind === "rename") {
              const { id, title } = result.value;
              return {
                ops,
                issues: context.issues.map(i => (i.id === id ? { ...i, title } : i)),
                detail: context.detail && context.detail.id === id ? { ...context.detail, title } : context.detail,
              };
            }
            if (result.kind === "close") {
              const id = op.id;
              return { ops, issues: context.filter === "open" ? context.issues.filter(i => i.id !== id) : context.issues };
            }
            return { ops };
          }
          const post = context.posts.find(p => p.opId === opId);
          if (post && result.kind === "addComment") {
            const { author, text } = result.value;
            return { posts: context.posts.map(p => (p === post ? { ...p, author, text, status: "sent" as const } : p)) };
          }
          const labelOp = context.labelOps.find(l => l.opId === opId);
          if (labelOp && (result.kind === "addLabel" || result.kind === "removeLabel")) {
            const labelOps = context.labelOps.filter(l => l !== labelOp);
            // answers can arrive out of order: keep the newest change's answer
            if (opId > context.labelsAnswer) return { labelOps, labels: result.value, labelsAnswer: opId };
            return { labelOps };
          }
          return {};
        }),
        "reportCount",
      ],
    },
    "mutation.failed": {
      actions: [
        assign(({ context, event }) => {
          const { opId, message } = event;
          const op = context.ops.find(o => o.opId === opId);
          if (op) {
            const ops = context.ops.filter(o => o !== op);
            if (op.source === "row") return { ops, rowError: `row error: ${message}` };
            if (op.selSeq !== context.selSeq) return { ops };
            const text = op.kind === "assign" ? message : `${op.kind} error: ${message}`;
            return { ops, errors: { ...context.errors, [op.kind]: text } };
          }
          if (context.posts.some(p => p.opId === opId)) {
            return {
              posts: context.posts.filter(p => p.opId !== opId),
              errors: { ...context.errors, post: `post error: ${message}` },
            };
          }
          if (context.labelOps.some(l => l.opId === opId)) {
            return {
              labelOps: context.labelOps.filter(l => l.opId !== opId),
              errors: { ...context.errors, label: `label error: ${message}` },
            };
          }
          return {};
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
          guard: ({ context, event }) => context.filter !== event.filter || context.listStatus === "failed",
          target: ".loading",
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        loading: {
          on: {
            // a new filter while loading: drop this request and ask again
            "filter.set": {
              guard: ({ context, event }) => context.filter !== event.filter,
              target: "loading",
              reenter: true,
              actions: assign({ filter: ({ event }) => event.filter }),
            },
          },
          entry: assign({ listStatus: "loading", issues: [], listError: "" }),
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => ({ filter: context.filter }),
            onDone: {
              target: "loaded",
              actions: assign({ issues: ({ event }) => event.output, listStatus: "loaded" }),
            },
            onError: {
              target: "failed",
              actions: assign({ listError: ({ event }) => errorMessage(event.error), listStatus: "failed" }),
            },
          },
        },
        loaded: { entry: "reportCount" },
        failed: {},
      },
    },
    selection: {
      initial: "none",
      on: {
        "issue.select": {
          guard: ({ context, event }) => context.selected !== event.id,
          target: ".selected",
          actions: assign(({ context, event }) => ({
            ...selectionReset,
            selected: event.id,
            selSeq: context.selSeq + 1,
          })),
        },
      },
      states: {
        none: {},
        selected: {
          type: "parallel",
          on: {
            // another issue: start the whole detail again
            "issue.select": {
              guard: ({ context, event }) => context.selected !== event.id,
              target: "selected",
              reenter: true,
              actions: assign(({ context, event }) => ({
                ...selectionReset,
                selected: event.id,
                selSeq: context.selSeq + 1,
              })),
            },
            "related.open": {
              actions: sendParent(({ context, event }): IssuesParentEvent => ({
                type: "help.openRelated",
                query: context.relatedQuery ?? "",
                hits: context.related,
                selectedId: event.hitId,
              })),
            },
          },
          states: {
            issue: {
              initial: "loading",
              on: { "detail.retry": ".loading" },
              states: {
                loading: {
                  on: { "detail.retry": { target: "loading", reenter: true } },
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => ({ id: context.selected! }),
                    onDone: {
                      target: "loaded",
                      actions: assign({ detail: ({ event }) => event.output, detailError: "" }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ detail: null, detailError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                loaded: {
                  entry: raise(({ context }) => ({ type: "detail.loaded" as const, title: context.detail?.title ?? "" })),
                },
                failed: {},
              },
            },
            comments: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "fetchComments",
                    input: ({ context }) => ({ id: context.selected! }),
                    onDone: { target: "loaded", actions: assign({ comments: ({ event }) => event.output }) },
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
                    input: ({ context }) => ({ id: context.selected! }),
                    onDone: {
                      target: "loaded",
                      actions: assign({
                        // a label change answered first already holds newer labels
                        labels: ({ context, event }) => (context.labelsAnswer === 0 ? event.output : context.labels),
                      }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ labelsError: ({ event }) => errorMessage(event.error) }),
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
                "detail.loaded": {
                  guard: ({ context, event }) => context.detail !== null && context.relatedQuery !== event.title,
                  target: ".searching",
                  actions: assign({ relatedQuery: ({ event }) => event.title, related: [], relatedError: "" }),
                },
              },
              states: {
                idle: {},
                searching: {
                  on: {
                    "detail.loaded": {
                      guard: ({ context, event }) => context.detail !== null && context.relatedQuery !== event.title,
                      target: "searching",
                      reenter: true,
                      actions: assign({ relatedQuery: ({ event }) => event.title, related: [], relatedError: "" }),
                    },
                  },
                  invoke: {
                    src: "search",
                    input: ({ context }) => ({ q: context.relatedQuery ?? "" }),
                    onDone: { target: "found", actions: assign({ related: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ relatedError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                found: {},
                failed: {},
              },
            },
          },
        },
      },
    },
  },
});
