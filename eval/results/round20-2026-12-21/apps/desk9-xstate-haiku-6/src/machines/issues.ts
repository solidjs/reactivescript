import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { errorMessage, requestMachine } from "./request";
import type { openCountMachine } from "./openCount";

export type Filter = "open" | "closed";
export type ShownComment = { key: string; author: string; text: string; pending: boolean };
type ErrorKey =
  | "assign"
  | "rename"
  | "close"
  | "post"
  | "label"
  | "detail"
  | "commentsLoad"
  | "labelsLoad"
  | "related";
export type Errors = Partial<Record<ErrorKey, string>>;

/** What a server write was for, so its answer can be applied when it lands. */
type Op =
  | { kind: "assign"; scope: "row" | "detail"; issueId: number; prev: string | null }
  | { kind: "rename"; issueId: number; prev: string }
  | { kind: "close"; scope: "row" | "detail"; issueId: number; counted: boolean }
  | { kind: "post"; issueId: number; key: string }
  | { kind: "addLabel"; issueId: number; label: string }
  | { kind: "removeLabel"; issueId: number; label: string; index: number };

type Settled = {
  type: "SETTLED";
  opId: string;
  meta: Op;
  result: { ok: true; output: unknown } | { ok: false; message: string };
};

export type IssuesCtx = {
  counter: ActorRefFrom<typeof openCountMachine>;
  user: string;
  filter: Filter;
  issues: Issue[];
  listError: string | null;
  /** the open-issue count as the open list shows it; null until it has loaded */
  openCount: number | null;
  /** issues closed on screen (in flight or accepted) and not yet off the open list */
  closedIds: number[];
  rowError: string | null;
  /** 0 when nothing is selected */
  selectedId: number;
  issue: IssueDetail | null;
  comments: ShownComment[];
  labels: string[];
  related: Hit[];
  errors: Errors;
  nextOp: number;
};

type Ev =
  | { type: "SET_USER"; user: string }
  | { type: "FILTER"; filter: Filter }
  | { type: "SELECT"; id: number }
  | { type: "RETRY" }
  | { type: "ROW_ASSIGN"; id: number }
  | { type: "ROW_CLOSE"; id: number }
  | { type: "ASSIGN" }
  | { type: "CLOSE" }
  | { type: "RENAME"; title: string }
  | { type: "POST"; text: string }
  | { type: "ADD_LABEL"; label: string }
  | { type: "REMOVE_LABEL"; label: string }
  | Settled;

export type IssuesEvent = Ev;

const opIdOf = (ctx: IssuesCtx) => `op${ctx.nextOp}`;

/** the rows the open list shows: closed-on-screen issues are off it */
export function visibleIssues(ctx: Pick<IssuesCtx, "filter" | "issues" | "closedIds">): Issue[] {
  return ctx.filter === "open" ? ctx.issues.filter((i) => !ctx.closedIds.includes(i.id)) : ctx.issues;
}

function mapIssue(issues: Issue[], id: number, change: Partial<Issue>): Issue[] {
  return issues.map((i) => (i.id === id ? { ...i, ...change } : i));
}

function removeFirst(list: string[], value: string): string[] {
  const i = list.indexOf(value);
  return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
}

function insertAt(list: string[], index: number, value: string): string[] {
  return [...list.slice(0, index), value, ...list.slice(index)];
}

/** a close takes one off the open count only while the issue is on the open list */
function isCounted(ctx: IssuesCtx, id: number): boolean {
  return ctx.filter === "open" && ctx.openCount !== null && !ctx.closedIds.includes(id);
}

function syncCount(ctx: IssuesCtx) {
  if (ctx.openCount !== null) ctx.counter.send({ type: "SET", count: ctx.openCount });
}

/** applies a server answer to the state it was optimistically written into */
function settle(ctx: IssuesCtx, ev: Settled): Partial<IssuesCtx> {
  const op = ev.meta;
  const { result } = ev;
  const message = result.ok ? "" : result.message;
  const shown = op.issueId === ctx.selectedId;

  switch (op.kind) {
    case "assign":
      if (result.ok) return {};
      return {
        issues: mapIssue(ctx.issues, op.issueId, { assignee: op.prev }),
        ...(op.scope === "row"
          ? { rowError: message }
          : { errors: shown ? { ...ctx.errors, assign: message } : ctx.errors }),
      };
    case "rename":
      if (result.ok) return {};
      return {
        issues: mapIssue(ctx.issues, op.issueId, { title: op.prev }),
        issue: shown && ctx.issue ? { ...ctx.issue, title: op.prev } : ctx.issue,
        errors: shown ? { ...ctx.errors, rename: message } : ctx.errors,
      };
    case "close":
      if (result.ok) return {};
      return {
        closedIds: ctx.closedIds.filter((id) => id !== op.issueId),
        openCount: op.counted && ctx.openCount !== null ? ctx.openCount + 1 : ctx.openCount,
        ...(op.scope === "row"
          ? { rowError: message }
          : { errors: shown ? { ...ctx.errors, close: message } : ctx.errors }),
      };
    case "post":
      if (result.ok) {
        const saved = result.output as Comment;
        return {
          comments: ctx.comments.map((c) =>
            c.key === op.key ? { key: c.key, author: saved.author, text: saved.text, pending: false } : c,
          ),
        };
      }
      return {
        comments: ctx.comments.filter((c) => c.key !== op.key),
        errors: shown ? { ...ctx.errors, post: message } : ctx.errors,
      };
    case "addLabel":
      if (result.ok) return shown ? { labels: result.output as string[] } : {};
      return {
        labels: shown ? removeFirst(ctx.labels, op.label) : ctx.labels,
        errors: shown ? { ...ctx.errors, label: message } : ctx.errors,
      };
    case "removeLabel":
      if (result.ok) return shown ? { labels: result.output as string[] } : {};
      return {
        labels: shown ? insertAt(ctx.labels, op.index, op.label) : ctx.labels,
        errors: shown ? { ...ctx.errors, label: message } : ctx.errors,
      };
  }
}

/**
 * The issues page. Its regions run side by side: the open/closed list, and the
 * selected issue (its detail, comments, labels and related help). Each server
 * write is a `request` child actor, so writes can overlap.
 */
export const issuesMachine = setup({
  types: {
    context: {} as IssuesCtx,
    events: {} as Ev,
    input: {} as { counter: ActorRefFrom<typeof openCountMachine> },
  },
  actors: {
    fetchIssues: fromPromise(({ input }: { input: Filter }) => api.fetchIssues(input)),
    fetchIssue: fromPromise(({ input }: { input: number }) => api.fetchIssue(input)),
    fetchComments: fromPromise(({ input }: { input: number }) => api.fetchComments(input)),
    fetchLabels: fromPromise(({ input }: { input: number }) => api.fetchLabels(input)),
    search: fromPromise(({ input }: { input: string }) => api.search(input)),
    request: requestMachine,
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: ({ input }) => ({
    counter: input.counter,
    user: "guest",
    filter: "open",
    issues: [],
    listError: null,
    openCount: null,
    closedIds: [],
    rowError: null,
    selectedId: 0,
    issue: null,
    comments: [],
    labels: [],
    related: [],
    errors: {},
    nextOp: 1,
  }),
  on: {
    SET_USER: { actions: assign({ user: ({ event }) => event.user }) },

    ROW_ASSIGN: {
      actions: assign(({ context, event, spawn }) => {
        const id = event.id;
        const user = context.user;
        const opId = opIdOf(context);
        const prev = context.issues.find((i) => i.id === id)?.assignee ?? null;
        const meta: Op = { kind: "assign", scope: "row", issueId: id, prev };
        spawn("request", { id: opId, input: { opId, meta, run: () => api.assign(id, user) } });
        return {
          nextOp: context.nextOp + 1,
          rowError: null,
          issues: mapIssue(context.issues, id, { assignee: user }),
        };
      }),
    },

    ROW_CLOSE: {
      actions: [
        assign(({ context, event, spawn }) => {
          const id = event.id;
          const counted = isCounted(context, id);
          const opId = opIdOf(context);
          const meta: Op = { kind: "close", scope: "row", issueId: id, counted };
          spawn("request", { id: opId, input: { opId, meta, run: () => api.closeIssue(id) } });
          return {
            nextOp: context.nextOp + 1,
            rowError: null,
            closedIds: context.closedIds.includes(id) ? context.closedIds : [...context.closedIds, id],
            openCount: counted && context.openCount !== null ? context.openCount - 1 : context.openCount,
          };
        }),
        ({ context }) => syncCount(context),
      ],
    },

    SETTLED: {
      actions: [
        assign(({ context, event }) => settle(context, event)),
        ({ context }) => syncCount(context),
      ],
    },
  },
  states: {
    // Each region with its own reenter transitions sits inside one compound child,
    // so a reenter restarts only that region and not the whole parallel root.
    list: {
      initial: "session",
      states: {
        session: {
          initial: "loading",
          on: {
            FILTER: {
              guard: ({ context, event }) => context.filter !== event.filter,
              target: ".loading",
              reenter: true,
              actions: assign({ filter: ({ event }) => event.filter }),
            },
          },
          states: {
            loading: {
              invoke: {
                src: "fetchIssues",
                input: ({ context }) => context.filter,
                onDone: {
                  target: "loaded",
                  actions: [
                    assign({
                      issues: ({ event }) => event.output,
                      listError: () => null,
                      openCount: ({ context, event }) =>
                        context.filter === "open"
                          ? visibleIssues({ filter: "open", issues: event.output, closedIds: context.closedIds })
                              .length
                          : context.openCount,
                    }),
                    ({ context }) => syncCount(context),
                  ],
                },
                onError: {
                  target: "failed",
                  actions: assign({ listError: ({ event }) => errorMessage(event.error) }),
                },
              },
            },
            loaded: {},
            failed: {},
          },
        },
      },
    },

    selection: {
      initial: "box",
      states: {
        box: {
          initial: "none",
          on: {
            SELECT: {
              target: ".selected",
              reenter: true,
              actions: assign({
                selectedId: ({ event }) => event.id,
                issue: () => null,
                comments: () => [],
                labels: () => [],
                related: () => [],
                errors: () => ({}),
              }),
            },
          },
          states: {
            none: {},
            selected: {
              type: "parallel",
              on: {
                ASSIGN: {
                  actions: assign(({ context, spawn }) => {
                    const id = context.selectedId;
                    const user = context.user;
                    const opId = opIdOf(context);
                    const prev = context.issues.find((i) => i.id === id)?.assignee ?? null;
                    const meta: Op = { kind: "assign", scope: "detail", issueId: id, prev };
                    spawn("request", { id: opId, input: { opId, meta, run: () => api.assign(id, user) } });
                    return {
                      nextOp: context.nextOp + 1,
                      issues: mapIssue(context.issues, id, { assignee: user }),
                      errors: { ...context.errors, assign: undefined },
                    };
                  }),
                },

                CLOSE: {
                  actions: [
                    assign(({ context, spawn }) => {
                      const id = context.selectedId;
                      const counted = isCounted(context, id);
                      const opId = opIdOf(context);
                      const meta: Op = { kind: "close", scope: "detail", issueId: id, counted };
                      spawn("request", { id: opId, input: { opId, meta, run: () => api.closeIssue(id) } });
                      return {
                        nextOp: context.nextOp + 1,
                        closedIds: context.closedIds.includes(id) ? context.closedIds : [...context.closedIds, id],
                        openCount:
                          counted && context.openCount !== null ? context.openCount - 1 : context.openCount,
                        errors: { ...context.errors, close: undefined },
                      };
                    }),
                    ({ context }) => syncCount(context),
                  ],
                },

                RENAME: {
                  guard: ({ context, event }) => context.issue !== null && event.title.trim() !== "",
                  actions: assign(({ context, event, spawn }) => {
                    const id = context.selectedId;
                    const title = event.title.trim();
                    const opId = opIdOf(context);
                    const prev = context.issue?.title ?? "";
                    const meta: Op = { kind: "rename", issueId: id, prev };
                    spawn("request", { id: opId, input: { opId, meta, run: () => api.renameIssue(id, title) } });
                    return {
                      nextOp: context.nextOp + 1,
                      issue: context.issue && { ...context.issue, title },
                      issues: mapIssue(context.issues, id, { title }),
                      errors: { ...context.errors, rename: undefined },
                    };
                  }),
                },

                POST: {
                  guard: ({ event }) => event.text.trim() !== "",
                  actions: assign(({ context, event, spawn }) => {
                    const id = context.selectedId;
                    const user = context.user;
                    const text = event.text.trim();
                    const opId = opIdOf(context);
                    const meta: Op = { kind: "post", issueId: id, key: opId };
                    spawn("request", {
                      id: opId,
                      input: { opId, meta, run: () => api.addComment(id, user, text) },
                    });
                    return {
                      nextOp: context.nextOp + 1,
                      comments: [...context.comments, { key: opId, author: user, text, pending: true }],
                      errors: { ...context.errors, post: undefined },
                    };
                  }),
                },

                ADD_LABEL: {
                  guard: ({ context, event }) => {
                    const label = event.label.trim();
                    return label !== "" && !context.labels.includes(label);
                  },
                  actions: assign(({ context, event, spawn }) => {
                    const id = context.selectedId;
                    const label = event.label.trim();
                    const opId = opIdOf(context);
                    const meta: Op = { kind: "addLabel", issueId: id, label };
                    spawn("request", {
                      id: opId,
                      input: { opId, meta, run: () => api.addLabel(id, label) },
                    });
                    return {
                      nextOp: context.nextOp + 1,
                      labels: [...context.labels, label],
                      errors: { ...context.errors, label: undefined },
                    };
                  }),
                },

                REMOVE_LABEL: {
                  guard: ({ context, event }) => context.labels.includes(event.label),
                  actions: assign(({ context, event, spawn }) => {
                    const id = context.selectedId;
                    const label = event.label;
                    const opId = opIdOf(context);
                    const index = context.labels.indexOf(label);
                    const meta: Op = { kind: "removeLabel", issueId: id, label, index };
                    spawn("request", {
                      id: opId,
                      input: { opId, meta, run: () => api.removeLabel(id, label) },
                    });
                    return {
                      nextOp: context.nextOp + 1,
                      labels: removeFirst(context.labels, label),
                      errors: { ...context.errors, label: undefined },
                    };
                  }),
                },
              },
              states: {
                detail: {
                  initial: "session",
                  states: {
                    session: {
                      initial: "loading",
                      on: {
                        RETRY: {
                          target: ".loading",
                          reenter: true,
                          actions: assign({
                            errors: ({ context }) => ({ ...context.errors, detail: undefined }),
                          }),
                        },
                      },
                      states: {
                        loading: {
                          invoke: {
                            src: "fetchIssue",
                            input: ({ context }) => context.selectedId,
                            onDone: [
                              { guard: ({ event }) => event.output === null, target: "notFound" },
                              {
                                target: "shown",
                                actions: assign({ issue: ({ event }) => event.output }),
                              },
                            ],
                            onError: {
                              target: "failed",
                              actions: assign({
                                errors: ({ context, event }) => ({
                                  ...context.errors,
                                  detail: errorMessage(event.error),
                                }),
                              }),
                            },
                          },
                        },
                        shown: {},
                        notFound: {},
                        failed: {},
                      },
                    },
                  },
                },

                comments: {
                  initial: "loading",
                  states: {
                    loading: {
                      invoke: {
                        src: "fetchComments",
                        input: ({ context }) => context.selectedId,
                        onDone: {
                          target: "loaded",
                          actions: assign({
                            comments: ({ context, event }) => [
                              ...event.output.map((c, i) => ({
                                key: `s${i}`,
                                author: c.author,
                                text: c.text,
                                pending: false,
                              })),
                              ...context.comments.filter((c) => c.pending),
                            ],
                          }),
                        },
                        onError: {
                          target: "failed",
                          actions: assign({
                            errors: ({ context, event }) => ({
                              ...context.errors,
                              commentsLoad: errorMessage(event.error),
                            }),
                          }),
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
                        input: ({ context }) => context.selectedId,
                        onDone: {
                          target: "loaded",
                          actions: assign({ labels: ({ event }) => event.output }),
                        },
                        onError: {
                          target: "failed",
                          actions: assign({
                            errors: ({ context, event }) => ({
                              ...context.errors,
                              labelsLoad: errorMessage(event.error),
                            }),
                          }),
                        },
                      },
                    },
                    loaded: {},
                    failed: {},
                  },
                },

                related: {
                  initial: "idle",
                  states: {
                    idle: {
                      always: { guard: ({ context }) => context.issue !== null, target: "searching" },
                    },
                    searching: {
                      invoke: {
                        src: "search",
                        input: ({ context }) => context.issue?.title ?? "",
                        onDone: {
                          target: "loaded",
                          actions: assign({ related: ({ event }) => event.output.slice(0, 3) }),
                        },
                        onError: {
                          target: "failed",
                          actions: assign({
                            errors: ({ context, event }) => ({
                              ...context.errors,
                              related: errorMessage(event.error),
                            }),
                          }),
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
    },
  },
});

export type IssuesSnapshot = SnapshotFrom<typeof issuesMachine>;
