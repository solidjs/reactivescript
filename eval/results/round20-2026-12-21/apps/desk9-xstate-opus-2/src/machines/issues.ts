import { assign, enqueueActions, fromCallback, fromPromise, sendParent, setup } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { errorMessage } from "./util";

export type Filter = "open" | "closed";
export type Source = "detail" | "row";

/** An optimistic change to the issue list, waiting for the server. */
export type ListOp =
  | { opId: number; source: Source; kind: "assign"; id: number; assignee: string }
  | { opId: number; source: Source; kind: "rename"; id: number; title: string }
  | { opId: number; source: Source; kind: "close"; id: number };

export type CommentOp = { opId: number; issueId: number; author: string; text: string };
export type LabelOp = { opId: number; issueId: number; kind: "add" | "remove"; label: string };

type Request =
  | { kind: "assign"; id: number; user: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "close"; id: number }
  | { kind: "comment"; id: number; author: string; text: string }
  | { kind: "addLabel"; id: number; label: string }
  | { kind: "removeLabel"; id: number; label: string };

type Result =
  | { kind: "assign"; id: number; assignee: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "close"; id: number }
  | { kind: "comment"; comment: Comment }
  | { kind: "labels"; labels: string[] };

async function perform(request: Request): Promise<Result> {
  switch (request.kind) {
    case "assign": {
      const r = await api.assign(request.id, request.user);
      return { kind: "assign", id: r.id, assignee: r.assignee };
    }
    case "rename": {
      const r = await api.renameIssue(request.id, request.title);
      return { kind: "rename", id: r.id, title: r.title };
    }
    case "close": {
      const r = await api.closeIssue(request.id);
      return { kind: "close", id: r.id };
    }
    case "comment":
      return { kind: "comment", comment: await api.addComment(request.id, request.author, request.text) };
    case "addLabel":
      return { kind: "labels", labels: await api.addLabel(request.id, request.label) };
    case "removeLabel":
      return { kind: "labels", labels: await api.removeLabel(request.id, request.label) };
  }
}

type MutationEvent =
  | { type: "op.done"; opId: number; result: Result }
  | { type: "op.failed"; opId: number; message: string };

/** Runs one server mutation and reports its outcome back to the page. */
const mutation = fromCallback<{ type: "noop" }, { opId: number; request: Request }>(({ input, sendBack }) => {
  let live = true;
  perform(input.request).then(
    (result) => {
      if (live) sendBack({ type: "op.done", opId: input.opId, result } satisfies MutationEvent);
    },
    (error: unknown) => {
      if (live) sendBack({ type: "op.failed", opId: input.opId, message: errorMessage(error) } satisfies MutationEvent);
    },
  );
  return () => {
    live = false;
  };
});

export type IssuesContext = {
  user: string;
  filter: Filter;
  issues: Issue[];
  listReady: boolean;
  listError: string | null;
  listOps: ListOp[];
  commentOps: CommentOp[];
  labelOps: LabelOp[];
  nextOpId: number;
  selectedId: number | null;
  detail: IssueDetail | null;
  detailError: string | null;
  comments: Comment[];
  commentsError: string | null;
  labels: string[];
  labelsError: string | null;
  related: Hit[];
  relatedQuery: string;
  relatedError: string | null;
  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  postError: string | null;
  labelError: string | null;
  rowError: string | null;
  titleInput: string;
  commentInput: string;
  labelInput: string;
};

export type IssuesEvent =
  | { type: "user.change"; value: string }
  | { type: "filter.set"; filter: Filter }
  | { type: "issue.select"; id: number }
  | { type: "detail.retry" }
  | { type: "title.change"; value: string }
  | { type: "comment.change"; value: string }
  | { type: "label.change"; value: string }
  | { type: "assign"; id: number; source: Source }
  | { type: "close"; id: number; source: Source }
  | { type: "rename" }
  | { type: "post" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | MutationEvent;

/** The list as the page shows it: the server's list with the pending changes applied. */
export function visibleIssues(ctx: IssuesContext): Issue[] {
  const closing = new Set(ctx.listOps.filter((op) => op.kind === "close").map((op) => op.id));
  return ctx.issues
    .filter((issue) => !(ctx.filter === "open" && closing.has(issue.id)))
    .map((issue) =>
      ctx.listOps.reduce<Issue>((acc, op) => {
        if (op.id !== acc.id) return acc;
        if (op.kind === "assign") return { ...acc, assignee: op.assignee };
        if (op.kind === "rename") return { ...acc, title: op.title };
        return acc;
      }, issue),
    );
}

/** The selected issue's title with any pending rename applied. */
export function detailTitle(ctx: IssuesContext): string | null {
  if (!ctx.detail) return null;
  const detail = ctx.detail;
  return ctx.listOps.reduce(
    (title, op) => (op.kind === "rename" && op.id === detail.id ? op.title : title),
    detail.title,
  );
}

export type ShownComment = { key: string; author: string; text: string; sending: boolean };

export function visibleComments(ctx: IssuesContext): ShownComment[] {
  return [
    ...ctx.comments.map((c, i) => ({ key: `c${i}`, author: c.author, text: c.text, sending: false })),
    ...ctx.commentOps
      .filter((op) => op.issueId === ctx.selectedId)
      .map((op) => ({ key: `p${op.opId}`, author: op.author, text: op.text, sending: true })),
  ];
}

export function visibleLabels(ctx: IssuesContext): string[] {
  return ctx.labelOps
    .filter((op) => op.issueId === ctx.selectedId)
    .reduce(
      (labels, op) =>
        op.kind === "add"
          ? labels.includes(op.label)
            ? labels
            : [...labels, op.label]
          : labels.filter((l) => l !== op.label),
      ctx.labels,
    );
}

function openCount(ctx: IssuesContext): number | null {
  return ctx.filter === "open" && ctx.listReady ? visibleIssues(ctx).length : null;
}

const clearedDetailErrors = {
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null,
} as const;

const switchFilter = { guard: "filterChanged", target: "loading", reenter: true, actions: "setFilter" } as const;
const selectIssue = { guard: "otherIssue", target: "selected", reenter: true, actions: "selectIssue" } as const;
const retryIssue = { target: "loading", reenter: true } as const;

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
  },
  actors: {
    fetchIssues: fromPromise(({ input }: { input: Filter }) => api.fetchIssues(input)),
    fetchIssue: fromPromise(({ input }: { input: number }) => api.fetchIssue(input)),
    fetchComments: fromPromise(({ input }: { input: number }) => api.fetchComments(input)),
    fetchLabels: fromPromise(({ input }: { input: number }) => api.fetchLabels(input)),
    searchRelated: fromPromise(({ input }: { input: string }) => api.search(input)),
    mutation,
  },
  guards: {
    filterChanged: ({ context, event }) => event.type === "filter.set" && event.filter !== context.filter,
    otherIssue: ({ context, event }) => event.type === "issue.select" && event.id !== context.selectedId,
  },
  actions: {
    setFilter: assign({ filter: ({ context, event }) => (event.type === "filter.set" ? event.filter : context.filter) }),
    selectIssue: assign({
      selectedId: ({ context, event }) => (event.type === "issue.select" ? event.id : context.selectedId),

                  detail: null,
      detailError: null,
      comments: [],
      commentsError: null,
      labels: [],
      labelsError: null,
      related: [],
      relatedQuery: "",
      relatedError: null,
      ...clearedDetailErrors,
      titleInput: "",
      commentInput: "",
      labelInput: "",

    }),
    reportCount: enqueueActions(({ context, enqueue }) => {
      const n = openCount(context);
      if (n !== null) enqueue(sendParent({ type: "issues.count", n }));
    }),
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    issues: [],
    listReady: false,
    listError: null,
    listOps: [],
    commentOps: [],
    labelOps: [],
    nextOpId: 1,
    selectedId: null,
    detail: null,
    detailError: null,
    comments: [],
    commentsError: null,
    labels: [],
    labelsError: null,
    related: [],
    relatedQuery: "",
    relatedError: null,
    ...clearedDetailErrors,
    rowError: null,
    titleInput: "",
    commentInput: "",
    labelInput: "",
  },
  on: {
    "user.change": { actions: assign({ user: ({ event }) => event.value }) },
    "title.change": { actions: assign({ titleInput: ({ event }) => event.value }) },
    "comment.change": { actions: assign({ commentInput: ({ event }) => event.value }) },
    "label.change": { actions: assign({ labelInput: ({ event }) => event.value }) },

    assign: {
      guard: ({ context }) => context.user.trim() !== "",
      actions: enqueueActions(({ context, event, enqueue }) => {
        const opId = context.nextOpId;
        const user = context.user;
        enqueue.assign({
          nextOpId: opId + 1,
          listOps: [...context.listOps, { opId, source: event.source, kind: "assign", id: event.id, assignee: user }],
          ...(event.source === "detail" ? { assignError: null } : { rowError: null }),
        });
        enqueue.spawnChild("mutation", {
          id: `op-${opId}`,
          input: { opId, request: { kind: "assign", id: event.id, user } },
        });
      }),
    },

    close: {
      guard: ({ context, event }) => !context.listOps.some((op) => op.kind === "close" && op.id === event.id),
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const opId = context.nextOpId;
          enqueue.assign({
            nextOpId: opId + 1,
            listOps: [...context.listOps, { opId, source: event.source, kind: "close", id: event.id }],
            ...(event.source === "detail" ? { closeError: null } : { rowError: null }),
          });
          enqueue.spawnChild("mutation", { id: `op-${opId}`, input: { opId, request: { kind: "close", id: event.id } } });
        }),
        "reportCount",
      ],
    },

    rename: {
      guard: ({ context }) => context.selectedId !== null && context.titleInput.trim() !== "",
      actions: enqueueActions(({ context, enqueue }) => {
        const opId = context.nextOpId;
        const id = context.selectedId as number;
        const title = context.titleInput.trim();
        enqueue.assign({
          nextOpId: opId + 1,
          listOps: [...context.listOps, { opId, source: "detail", kind: "rename", id, title }],
          renameError: null,
        });
        enqueue.spawnChild("mutation", { id: `op-${opId}`, input: { opId, request: { kind: "rename", id, title } } });
      }),
    },

    post: {
      guard: ({ context }) =>
        context.selectedId !== null && context.commentInput.trim() !== "" && context.user.trim() !== "",
      actions: enqueueActions(({ context, enqueue }) => {
        const opId = context.nextOpId;
        const issueId = context.selectedId as number;
        const author = context.user;
        const text = context.commentInput.trim();
        enqueue.assign({
          nextOpId: opId + 1,
          commentOps: [...context.commentOps, { opId, issueId, author, text }],
          commentInput: "",
          postError: null,
        });
        enqueue.spawnChild("mutation", {
          id: `op-${opId}`,
          input: { opId, request: { kind: "comment", id: issueId, author, text } },
        });
      }),
    },

    "label.add": {
      guard: ({ context }) => {
        const label = context.labelInput.trim();
        return context.selectedId !== null && label !== "" && !visibleLabels(context).includes(label);
      },
      actions: enqueueActions(({ context, enqueue }) => {
        const opId = context.nextOpId;
        const issueId = context.selectedId as number;
        const label = context.labelInput.trim();
        enqueue.assign({
          nextOpId: opId + 1,
          labelOps: [...context.labelOps, { opId, issueId, kind: "add", label }],
          labelInput: "",
          labelError: null,
        });
        enqueue.spawnChild("mutation", {
          id: `op-${opId}`,
          input: { opId, request: { kind: "addLabel", id: issueId, label } },
        });
      }),
    },

    "label.remove": {
      guard: ({ context, event }) => context.selectedId !== null && visibleLabels(context).includes(event.label),
      actions: enqueueActions(({ context, event, enqueue }) => {
        const opId = context.nextOpId;
        const issueId = context.selectedId as number;
        enqueue.assign({
          nextOpId: opId + 1,
          labelOps: [...context.labelOps, { opId, issueId, kind: "remove", label: event.label }],
          labelError: null,
        });
        enqueue.spawnChild("mutation", {
          id: `op-${opId}`,
          input: { opId, request: { kind: "removeLabel", id: issueId, label: event.label } },
        });
      }),
    },

    "op.done": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          enqueue.stopChild(`op-${event.opId}`);
          const { result, opId } = event;
          const listOp = context.listOps.find((op) => op.opId === opId);
          if (listOp) {
            const listOps = context.listOps.filter((op) => op.opId !== opId);
            if (result.kind === "assign") {
              enqueue.assign({
                listOps,
                issues: context.issues.map((i) => (i.id === result.id ? { ...i, assignee: result.assignee } : i)),
              });
            } else if (result.kind === "rename") {
              enqueue.assign({
                listOps,
                issues: context.issues.map((i) => (i.id === result.id ? { ...i, title: result.title } : i)),
                detail:
                  context.detail && context.detail.id === result.id
                    ? { ...context.detail, title: result.title }
                    : context.detail,
              });
            } else if (result.kind === "close") {
              enqueue.assign({
                listOps,
                issues: context.filter === "open" ? context.issues.filter((i) => i.id !== listOp.id) : context.issues,
              });
            } else {
              enqueue.assign({ listOps });
            }
            return;
          }
          const commentOp = context.commentOps.find((op) => op.opId === opId);
          if (commentOp) {
            enqueue.assign({
              commentOps: context.commentOps.filter((op) => op.opId !== opId),
              comments:
                result.kind === "comment" && context.selectedId === commentOp.issueId
                  ? [...context.comments, result.comment]
                  : context.comments,
            });
            return;
          }
          const labelOp = context.labelOps.find((op) => op.opId === opId);
          if (labelOp) {
            enqueue.assign({
              labelOps: context.labelOps.filter((op) => op.opId !== opId),
              labels:
                result.kind === "labels" && context.selectedId === labelOp.issueId ? result.labels : context.labels,
            });
          }
        }),
        "reportCount",
      ],
    },

    "op.failed": {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          enqueue.stopChild(`op-${event.opId}`);
          const { opId, message } = event;
          const listOp = context.listOps.find((op) => op.opId === opId);
          if (listOp) {
            const listOps = context.listOps.filter((op) => op.opId !== opId);
            if (listOp.source === "row") {
              enqueue.assign({ listOps, rowError: `row error: ${message}` });
            } else if (listOp.id !== context.selectedId) {
              enqueue.assign({ listOps });
            } else if (listOp.kind === "assign") {
              enqueue.assign({ listOps, assignError: `assign error: ${message}` });
            } else if (listOp.kind === "rename") {
              enqueue.assign({ listOps, renameError: `rename error: ${message}` });
            } else {
              enqueue.assign({ listOps, closeError: `close error: ${message}` });
            }
            return;
          }
          const commentOp = context.commentOps.find((op) => op.opId === opId);
          if (commentOp) {
            enqueue.assign({
              commentOps: context.commentOps.filter((op) => op.opId !== opId),
              ...(commentOp.issueId === context.selectedId ? { postError: `post error: ${message}` } : {}),
            });
            return;
          }
          const labelOp = context.labelOps.find((op) => op.opId === opId);
          if (labelOp) {
            enqueue.assign({
              labelOps: context.labelOps.filter((op) => op.opId !== opId),
              ...(labelOp.issueId === context.selectedId ? { labelError: `label error: ${message}` } : {}),
            });
          }
        }),
        "reportCount",
      ],
    },
  },
  states: {
    list: {
      initial: "loading",
      states: {
        loading: {
          on: { "filter.set": switchFilter },
          entry: assign({ listReady: false, listError: null }),
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => context.filter,
            onDone: {
              target: "ready",
              actions: [assign({ issues: ({ event }) => event.output, listReady: true }), "reportCount"],
            },
            onError: {
              target: "failed",
              actions: assign({ listError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        ready: { on: { "filter.set": switchFilter } },
        failed: { on: { "filter.set": switchFilter } },
      },
    },
    detail: {
      initial: "none",
      states: {
        none: { on: { "issue.select": selectIssue } },
        selected: {
          on: { "issue.select": selectIssue },
          type: "parallel",
          states: {
            issue: {
              initial: "loading",
              states: {
                loading: {
                  on: { "detail.retry": retryIssue },
                  entry: assign({ detailError: null }),
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => context.selectedId as number,
                    onDone: [
                      {
                        guard: ({ event }) => event.output === null,
                        target: "missing",
                        actions: assign({ detail: null }),
                      },
                      {
                        target: "loaded",
                        actions: assign({ detail: ({ event }) => event.output }),
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign({ detail: null, detailError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                loaded: {
                  on: { "detail.retry": retryIssue },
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
                        onDone: { target: "ready", actions: assign({ related: ({ event }) => event.output }) },
                        onError: {
                          target: "failed",
                          actions: assign({ relatedError: ({ event }) => errorMessage(event.error) }),
                        },
                      },
                    },
                    ready: {},
                    failed: {},
                  },
                },
                missing: { on: { "detail.retry": retryIssue } },
                failed: { on: { "detail.retry": retryIssue } },
              },
            },
            comments: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "fetchComments",
                    input: ({ context }) => context.selectedId as number,
                    onDone: { target: "ready", actions: assign({ comments: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ commentsError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                ready: {},
                failed: {},
              },
            },
            labels: {
              initial: "loading",
              states: {
                loading: {
                  invoke: {
                    src: "fetchLabels",
                    input: ({ context }) => context.selectedId as number,
                    onDone: { target: "ready", actions: assign({ labels: ({ event }) => event.output }) },
                    onError: {
                      target: "failed",
                      actions: assign({ labelsError: ({ event }) => errorMessage(event.error) }),
                    },
                  },
                },
                ready: {},
                failed: {},
              },
            },
          },
        },
      },
    },
  },
});
