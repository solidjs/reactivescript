import { assign, fromPromise, raise, setup, spawnChild } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { messageOf } from "../errors.js";
import { newId } from "../ids.js";
import { mutation, type Op, type OpSettled } from "./mutation.js";

export type Filter = "open" | "closed";

export type CommentRow = { author: string; text: string; key?: string };

export type IssuesCtx = {
  user: string;
  filter: Filter;
  items: Issue[];
  listError: string | null;
  selectedId: number | null;
  issue: IssueDetail | null;
  issueError: string | null;
  comments: CommentRow[];
  commentsError: string | null;
  labels: string[];
  labelsError: string | null;
  related: Hit[];
  relatedError: string | null;
  renameDraft: string;
  commentDraft: string;
  labelDraft: string;
  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  postError: string | null;
  labelError: string | null;
  rowError: string | null;
};

export type IssuesEvent =
  | { type: "SET_USER"; value: string }
  | { type: "FILTER"; filter: Filter }
  | { type: "SELECT"; id: number }
  | { type: "RETRY" }
  | { type: "SET_RENAME"; value: string }
  | { type: "SET_COMMENT"; value: string }
  | { type: "SET_LABEL"; value: string }
  | { type: "ASSIGN" }
  | { type: "RENAME" }
  | { type: "CLOSE" }
  | { type: "POST"; key: string }
  | { type: "ADD_LABEL" }
  | { type: "REMOVE_LABEL"; label: string }
  | { type: "ROW_ASSIGN"; id: number }
  | { type: "ROW_CLOSE"; id: number }
  | { type: "ISSUE_LOADED" }
  | OpSettled;

/**
 * The event a transition was taken for. spawnChild inputs are not narrowed by
 * the machine's types, so they name the event type here.
 */
const narrow = <T extends IssuesEvent["type"]>(event: IssuesEvent, type: T) => {
  if (event.type !== type) throw new Error(`expected ${type}, got ${event.type}`);
  return event as Extract<IssuesEvent, { type: T }>;
};

/** The selected issue's id; only read while an issue is selected. */
const sel = (ctx: IssuesCtx): number => ctx.selectedId ?? -1;
const userName = (ctx: IssuesCtx): string => ctx.user.trim();

const patch = (items: Issue[], id: number, change: (issue: Issue) => Issue): Issue[] =>
  items.map((issue) => (issue.id === id ? change(issue) : issue));
const removeAt = <T>(list: T[], index: number): T[] => [...list.slice(0, index), ...list.slice(index + 1)];
const insertAt = <T>(list: T[], index: number, value: T): T[] => [
  ...list.slice(0, index),
  value,
  ...list.slice(index),
];
/** A row leaves the open list when it is closed; the closed list keeps its rows. */
const withoutOpen = (ctx: IssuesCtx, id: number): Issue[] =>
  ctx.filter === "open" ? ctx.items.filter((issue) => issue.id !== id) : ctx.items;

// Each server write: the op to remember for rollback, and the call to make.

function assignOp(ctx: IssuesCtx, from: "row" | "detail", id: number) {
  const user = userName(ctx);
  const row = ctx.items.find((issue) => issue.id === id);
  const op: Op = { kind: "assign", from, id, user, prev: row ? row.assignee : undefined };
  return { op, run: () => api.assign(id, user) };
}

function renameOp(ctx: IssuesCtx) {
  const id = sel(ctx);
  const title = ctx.renameDraft.trim();
  const op: Op = { kind: "rename", id, prev: ctx.issue?.title ?? "" };
  return { op, run: () => api.renameIssue(id, title) };
}

function closeOp(ctx: IssuesCtx, from: "row" | "detail", id: number) {
  const index = ctx.items.findIndex((issue) => issue.id === id);
  const op: Op = { kind: "close", from, id, index, issue: index >= 0 ? ctx.items[index] : undefined };
  return { op, run: () => api.closeIssue(id) };
}

function commentOp(ctx: IssuesCtx, key: string) {
  const id = sel(ctx);
  const author = userName(ctx);
  const text = ctx.commentDraft.trim();
  const op: Op = { kind: "comment", id, key };
  return { op, run: () => api.addComment(id, author, text) };
}

function addLabelOp(ctx: IssuesCtx) {
  const id = sel(ctx);
  const label = ctx.labelDraft.trim();
  const op: Op = { kind: "addLabel", id, label, index: ctx.labels.length };
  return { op, run: () => api.addLabel(id, label) };
}

function removeLabelOp(ctx: IssuesCtx, label: string) {
  const id = sel(ctx);
  const op: Op = { kind: "removeLabel", id, label, index: ctx.labels.indexOf(label) };
  return { op, run: () => api.removeLabel(id, label) };
}

/**
 * Applies a server answer. A declined change is rolled back; an accepted one
 * stands, and a label answer replaces the list with the server's.
 * Detail-level errors are shown only while the issue they belong to is selected.
 */
function settle(ctx: IssuesCtx, e: OpSettled): Partial<IssuesCtx> {
  const { op } = e;
  const selected = ctx.selectedId === op.id;

  switch (op.kind) {
    case "assign": {
      if (e.ok) return {};
      const prev = op.prev;
      const items = prev === undefined ? ctx.items : patch(ctx.items, op.id, (i) => ({ ...i, assignee: prev }));
      return op.from === "row"
        ? { items, rowError: e.message }
        : { items, assignError: selected ? e.message : ctx.assignError };
    }
    case "rename": {
      if (e.ok) return {};
      const prev = op.prev;
      return {
        items: patch(ctx.items, op.id, (i) => ({ ...i, title: prev })),
        issue: ctx.issue && ctx.issue.id === op.id ? { ...ctx.issue, title: prev } : ctx.issue,
        renameError: selected ? e.message : ctx.renameError,
      };
    }
    case "close": {
      if (e.ok) return {};
      const issue = op.issue;
      const back = issue !== undefined && ctx.filter === "open" && !ctx.items.some((i) => i.id === op.id);
      const items = back ? insertAt(ctx.items, Math.min(op.index, ctx.items.length), issue) : ctx.items;
      return op.from === "row"
        ? { items, rowError: e.message }
        : { items, closeError: selected ? e.message : ctx.closeError };
    }
    case "comment": {
      if (e.ok) {
        return { comments: ctx.comments.map((c) => (c.key === op.key ? { author: c.author, text: c.text } : c)) };
      }
      return {
        comments: ctx.comments.filter((c) => c.key !== op.key),
        postError: selected ? e.message : ctx.postError,
      };
    }
    case "addLabel": {
      if (!selected) return {};
      if (e.ok) return { labels: e.output as string[] };
      const at = ctx.labels[op.index] === op.label ? op.index : ctx.labels.lastIndexOf(op.label);
      return {
        labels: at < 0 ? ctx.labels : removeAt(ctx.labels, at),
        labelError: e.message,
      };
    }
    case "removeLabel": {
      if (!selected) return {};
      if (e.ok) return { labels: e.output as string[] };
      return {
        labels: insertAt(ctx.labels, Math.min(op.index, ctx.labels.length), op.label),
        labelError: e.message,
      };
    }
  }
}

/** What a new selection starts from: the detail, comments, labels and drafts are all loaded or typed again. */
const selectReset = (id: number): Partial<IssuesCtx> => ({
  selectedId: id,
  issue: null,
  issueError: null,
  comments: [],
  commentsError: null,
  labels: [],
  labelsError: null,
  related: [],
  relatedError: null,
  renameDraft: "",
  commentDraft: "",
  labelDraft: "",
  assignError: null,
  renameError: null,
  closeError: null,
  postError: null,
  labelError: null,
});

export const issuesMachine = setup({
  types: {
    context: {} as IssuesCtx,
    events: {} as IssuesEvent,
  },
  actors: {
    mutation,
    fetchIssues: fromPromise<Issue[], { filter: Filter }>(({ input }) => api.fetchIssues(input.filter)),
    fetchIssue: fromPromise<IssueDetail | null, { id: number }>(({ input }) => api.fetchIssue(input.id)),
    fetchComments: fromPromise<Comment[], { id: number }>(({ input }) => api.fetchComments(input.id)),
    fetchLabels: fromPromise<string[], { id: number }>(({ input }) => api.fetchLabels(input.id)),
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    items: [],
    listError: null,
    selectedId: null,
    issue: null,
    issueError: null,
    comments: [],
    commentsError: null,
    labels: [],
    labelsError: null,
    related: [],
    relatedError: null,
    renameDraft: "",
    commentDraft: "",
    labelDraft: "",
    assignError: null,
    renameError: null,
    closeError: null,
    postError: null,
    labelError: null,
    rowError: null,
  },
  on: {
    SET_USER: { actions: assign({ user: ({ event }) => event.value }) },
    SET_RENAME: { actions: assign({ renameDraft: ({ event }) => event.value }) },
    SET_COMMENT: { actions: assign({ commentDraft: ({ event }) => event.value }) },
    SET_LABEL: { actions: assign({ labelDraft: ({ event }) => event.value }) },
    ROW_ASSIGN: {
      guard: ({ context }) => userName(context) !== "",
      actions: [
        spawnChild("mutation", {
          id: () => newId(),
          input: ({ context, event }) => assignOp(context, "row", narrow(event, "ROW_ASSIGN").id),
        }),
        assign(({ context, event }) => ({
          rowError: null,
          items: patch(context.items, event.id, (i) => ({ ...i, assignee: userName(context) })),
        })),
      ],
    },
    ROW_CLOSE: {
      actions: [
        spawnChild("mutation", {
          id: () => newId(),
          input: ({ context, event }) => closeOp(context, "row", narrow(event, "ROW_CLOSE").id),
        }),
        assign(({ context, event }) => ({
          rowError: null,
          items: withoutOpen(context, event.id),
        })),
      ],
    },
    OP_SETTLED: {
      actions: assign(({ context, event }) => settle(context, event)),
    },
  },
  states: {
    list: {
      initial: "loading",
      // Reentering transitions restart the parent's whole subtree, so a
      // non-reentering one goes to a child, and only "loading" (which must
      // restart its request) reenters itself.
      on: {
        FILTER: {
          guard: ({ context, event }) => event.filter !== context.filter,
          target: ".loading",
          actions: assign({ filter: ({ event }) => event.filter, items: [], listError: null }),
        },
      },
      states: {
        loading: {
          on: {
            FILTER: {
              guard: ({ context, event }) => event.filter !== context.filter,
              target: "loading",
              reenter: true,
              actions: assign({ filter: ({ event }) => event.filter, items: [], listError: null }),
            },
          },
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => ({ filter: context.filter }),
            onDone: {
              target: "ready",
              actions: assign({ items: ({ event }) => event.output, listError: null }),
            },
            onError: {
              target: "failed",
              actions: assign({ items: [], listError: ({ event }) => messageOf(event.error) }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },

    selection: {
      initial: "none",
      states: {
        // SELECT is handled by the child states, not by this compound: a
        // reentering transition from here would also restart the list region.
        none: {
          on: {
            SELECT: { target: "selected", actions: assign(({ event }) => selectReset(event.id)) },
          },
        },
        selected: {
          type: "parallel",
          on: {
            SELECT: {
              target: "selected",
              reenter: true,
              actions: assign(({ event }) => selectReset(event.id)),
            },
            ASSIGN: {
              guard: ({ context }) => userName(context) !== "",
              actions: [
                spawnChild("mutation", {
                  id: () => newId(),
                  input: ({ context }) => assignOp(context, "detail", sel(context)),
                }),
                assign({
                  assignError: null,
                  items: ({ context }) =>
                    patch(context.items, sel(context), (i) => ({ ...i, assignee: userName(context) })),
                }),
              ],
            },
            RENAME: {
              guard: ({ context }) => context.issue !== null && context.renameDraft.trim() !== "",
              actions: [
                spawnChild("mutation", {
                  id: () => newId(),
                  input: ({ context }) => renameOp(context),
                }),
                assign(({ context }) => {
                  const title = context.renameDraft.trim();
                  return {
                    renameError: null,
                    issue: context.issue ? { ...context.issue, title } : null,
                    items: patch(context.items, sel(context), (i) => ({ ...i, title })),
                  };
                }),
              ],
            },
            CLOSE: {
              actions: [
                spawnChild("mutation", {
                  id: () => newId(),
                  input: ({ context }) => closeOp(context, "detail", sel(context)),
                }),
                assign({
                  closeError: null,
                  items: ({ context }) => withoutOpen(context, sel(context)),
                }),
              ],
            },
          },
          states: {
            issue: {
              initial: "loading",
              on: {
                RETRY: {
                  target: ".loading",
                  actions: assign({ issue: null, issueError: null }),
                },
              },
              states: {
                loading: {
                  invoke: {
                    src: "fetchIssue",
                    input: ({ context }) => ({ id: sel(context) }),
                    onDone: [
                      { guard: ({ event }) => event.output === null, target: "notFound" },
                      {
                        target: "ready",
                        actions: [
                          assign({ issue: ({ event }) => event.output }),
                          raise({ type: "ISSUE_LOADED" }),
                        ],
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign({ issueError: ({ event }) => messageOf(event.error) }),
                    },
                  },
                },
                ready: {},
                notFound: {},
                failed: {},
              },
            },

            comments: {
              initial: "loading",
              // A post is accepted in any state: its row is kept when the list loads.
              on: {
                POST: {
                  guard: ({ context }) => context.commentDraft.trim() !== "",
                  actions: [
                    spawnChild("mutation", {
                      id: () => newId(),
                      input: ({ context, event }) => commentOp(context, narrow(event, "POST").key),
                    }),
                    assign(({ context, event }) => ({
                      postError: null,
                      commentDraft: "",
                      comments: [
                        ...context.comments,
                        { author: userName(context), text: context.commentDraft.trim(), key: event.key },
                      ],
                    })),
                  ],
                },
              },
              states: {
                loading: {
                  invoke: {
                    src: "fetchComments",
                    input: ({ context }) => ({ id: sel(context) }),
                    onDone: {
                      target: "ready",
                      actions: assign({
                        comments: ({ context, event }) => [
                          ...event.output.map((c) => ({ author: c.author, text: c.text })),
                          ...context.comments.filter((c) => c.key !== undefined),
                        ],
                      }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ commentsError: ({ event }) => messageOf(event.error) }),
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
                    input: ({ context }) => ({ id: sel(context) }),
                    onDone: {
                      target: "ready",
                      actions: assign({ labels: ({ event }) => event.output }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ labelsError: ({ event }) => messageOf(event.error) }),
                    },
                  },
                },
                ready: {
                  on: {
                    ADD_LABEL: {
                      guard: ({ context }) => {
                        const label = context.labelDraft.trim();
                        return label !== "" && !context.labels.includes(label);
                      },
                      actions: [
                        spawnChild("mutation", {
                          id: () => newId(),
                          input: ({ context }) => addLabelOp(context),
                        }),
                        assign({
                          labelError: null,
                          labelDraft: "",
                          labels: ({ context }) => [...context.labels, context.labelDraft.trim()],
                        }),
                      ],
                    },
                    REMOVE_LABEL: {
                      guard: ({ context, event }) => context.labels.includes(event.label),
                      actions: [
                        spawnChild("mutation", {
                          id: () => newId(),
                          input: ({ context, event }) => removeLabelOp(context, narrow(event, "REMOVE_LABEL").label),
                        }),
                        assign(({ context, event }) => ({
                          labelError: null,
                          labels: removeAt(context.labels, context.labels.indexOf(event.label)),
                        })),
                      ],
                    },
                  },
                },
                failed: {},
              },
            },

            related: {
              initial: "waiting",
              on: {
                ISSUE_LOADED: { target: ".searching" },
              },
              states: {
                waiting: {},
                searching: {
                  invoke: {
                    src: "search",
                    input: ({ context }) => ({ q: context.issue?.title ?? "" }),
                    onDone: {
                      target: "ready",
                      actions: assign({
                        related: ({ event }) => event.output.slice(0, 3),
                        relatedError: null,
                      }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({ relatedError: ({ event }) => messageOf(event.error) }),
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
