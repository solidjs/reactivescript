import { assign, fromPromise, raise, setup } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, Issue, IssueDetail } from "../api.js";
import { messageOf } from "./util.js";

export type Filter = "open" | "closed";
export type Draft = "title" | "comment" | "label";
export type ErrorKey =
  | "list"
  | "detail"
  | "comments"
  | "labels"
  | "related"
  | "assign"
  | "rename"
  | "close"
  | "post"
  | "label"
  | "row";
export type Errors = Record<ErrorKey, string | null>;

/** A server write, as sent to the backend. */
export type Call =
  | { type: "assign"; id: number; user: string }
  | { type: "rename"; id: number; title: string }
  | { type: "close"; id: number }
  | { type: "post"; id: number; author: string; text: string }
  | { type: "addLabel"; id: number; label: string }
  | { type: "removeLabel"; id: number; label: string };

type Via = "detail" | "row";

/** What a write needs to put things back if the server declines it. */
export type Undo =
  | { kind: "assign"; id: number; prev: string | null; via: Via }
  | { kind: "rename"; id: number; prev: string; via: Via }
  | { kind: "close"; id: number; index: number; item: Issue | null; via: Via }
  | { kind: "post"; id: number; key: string }
  | { kind: "addLabel"; id: number; label: string }
  | { kind: "removeLabel"; id: number; label: string; index: number };

export interface IssuesNav {
  onOpenCount: (count: number) => void;
  openHelp: (query: string, id: number) => void;
}

export interface Post {
  key: string;
  author: string;
  text: string;
  sent: boolean;
}

export interface IssuesContext {
  nav: IssuesNav;
  user: string;
  filter: Filter;
  /** the list as the page shows it, with optimistic changes applied */
  items: Issue[];
  itemsLoaded: boolean;
  selectedId: number | null;
  issue: IssueDetail | null;
  comments: Comment[];
  posts: Post[];
  labels: string[];
  hits: Hit[];
  drafts: Record<Draft, string>;
  errors: Errors;
  /** writes in the air, keyed by their spawned actor id */
  ops: Record<string, Undo>;
  seq: number;
}

export type IssuesEvent =
  | { type: "user.set"; value: string }
  | { type: "draft.set"; field: Draft; value: string }
  | { type: "filter.set"; filter: Filter }
  | { type: "select"; id: number }
  | { type: "detail.retry" }
  | { type: "detail.loaded" }
  | { type: "assign" }
  | { type: "rename" }
  | { type: "close" }
  | { type: "hit.open"; id: number }
  | { type: "post" }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | { type: "row.assign"; id: number }
  | { type: "row.close"; id: number };

const NO_ERRORS: Errors = {
  list: null,
  detail: null,
  comments: null,
  labels: null,
  related: null,
  assign: null,
  rename: null,
  close: null,
  post: null,
  label: null,
  row: null,
};

/** errors that belong to the selected issue and are cleared when the selection changes */
const DETAIL_ERRORS: ErrorKey[] = [
  "detail",
  "comments",
  "labels",
  "related",
  "assign",
  "rename",
  "close",
  "post",
  "label",
];

type SpawnWrite = (opId: string, call: Call) => void;

function withErr(errors: Errors, key: ErrorKey, message: string | null): Errors {
  return { ...errors, [key]: message };
}

function clearErrors(errors: Errors, keys: ErrorKey[]): Errors {
  const next = { ...errors };
  for (const key of keys) next[key] = null;
  return next;
}

function errorOf(event: unknown): string {
  return messageOf((event as { error: unknown }).error);
}

function actorIdOf(event: unknown): string {
  return (event as { actorId: string }).actorId;
}

function nextOpId(ctx: IssuesContext): string {
  return `op${ctx.seq + 1}`;
}

function mapItems(items: Issue[], id: number, f: (item: Issue) => Issue): Issue[] {
  return items.map((item) => (item.id === id ? f(item) : item));
}

/** the open list drops the issue at once; the closed list is not changed by a close */
function withoutOpenRow(ctx: IssuesContext, id: number): IssuesContext {
  return ctx.filter === "open" ? { ...ctx, items: ctx.items.filter((i) => i.id !== id) } : ctx;
}

/** registers the write as an op and starts it as a spawned promise actor */
function startOp(
  ctx: IssuesContext,
  call: Call,
  undo: Undo,
  clear: ErrorKey[],
  spawnWrite: SpawnWrite,
): IssuesContext {
  const opId = nextOpId(ctx);
  spawnWrite(opId, call);
  return {
    ...ctx,
    seq: ctx.seq + 1,
    ops: { ...ctx.ops, [opId]: undo },
    errors: clearErrors(ctx.errors, clear),
  };
}

/** a decline is shown on the row when the action came from a row, else on the detail */
function report(ctx: IssuesContext, via: Via, key: ErrorKey, id: number, message: string): IssuesContext {
  if (via === "row") return { ...ctx, errors: withErr(ctx.errors, "row", message) };
  return ctx.selectedId === id ? { ...ctx, errors: withErr(ctx.errors, key, message) } : ctx;
}

function rollback(ctx: IssuesContext, undo: Undo, message: string): IssuesContext {
  switch (undo.kind) {
    case "assign": {
      const next = { ...ctx, items: mapItems(ctx.items, undo.id, (i) => ({ ...i, assignee: undo.prev })) };
      return report(next, undo.via, "assign", undo.id, message);
    }
    case "rename": {
      const next: IssuesContext = {
        ...ctx,
        items: mapItems(ctx.items, undo.id, (i) => ({ ...i, title: undo.prev })),
        issue: ctx.issue && ctx.issue.id === undo.id ? { ...ctx.issue, title: undo.prev } : ctx.issue,
      };
      return report(next, undo.via, "rename", undo.id, message);
    }
    case "close": {
      let next = ctx;
      if (ctx.filter === "open" && undo.item && !ctx.items.some((i) => i.id === undo.id)) {
        const items = [...ctx.items];
        items.splice(undo.index, 0, undo.item);
        next = { ...ctx, items };
      }
      return report(next, undo.via, "close", undo.id, message);
    }
    case "post": {
      const next = { ...ctx, posts: ctx.posts.filter((p) => p.key !== undo.key) };
      return report(next, "detail", "post", undo.id, message);
    }
    case "addLabel": {
      let next = ctx;
      if (ctx.selectedId === undo.id) {
        const index = ctx.labels.indexOf(undo.label);
        if (index >= 0) next = { ...ctx, labels: ctx.labels.filter((_, j) => j !== index) };
      }
      return report(next, "detail", "label", undo.id, message);
    }
    case "removeLabel": {
      let next = ctx;
      if (ctx.selectedId === undo.id && !ctx.labels.includes(undo.label)) {
        const labels = [...ctx.labels];
        labels.splice(undo.index, 0, undo.label);
        next = { ...ctx, labels };
      }
      return report(next, "detail", "label", undo.id, message);
    }
  }
}

/** settles one write: a success keeps the optimistic change, a decline undoes it */
function finishOp(ctx: IssuesContext, opId: string, error: string | null): IssuesContext {
  const undo = ctx.ops[opId];
  if (!undo) return ctx;
  const ops = { ...ctx.ops };
  delete ops[opId];
  const base: IssuesContext = { ...ctx, ops };
  if (error === null) {
    if (undo.kind === "post") {
      return { ...base, posts: base.posts.map((p) => (p.key === undo.key ? { ...p, sent: true } : p)) };
    }
    return base;
  }
  return rollback(base, undo, error);
}

const listLogic = fromPromise<Issue[], Filter>(({ input }) => api.fetchIssues(input));
const detailLogic = fromPromise<IssueDetail | null, number>(({ input }) => api.fetchIssue(input));
const commentsLogic = fromPromise<Comment[], number>(({ input }) => api.fetchComments(input));
const labelsLogic = fromPromise<string[], number>(({ input }) => api.fetchLabels(input));
const searchLogic = fromPromise<Hit[], string>(({ input }) => api.search(input));

function runCall(call: Call): Promise<unknown> {
  switch (call.type) {
    case "assign":
      return api.assign(call.id, call.user);
    case "rename":
      return api.renameIssue(call.id, call.title);
    case "close":
      return api.closeIssue(call.id);
    case "post":
      return api.addComment(call.id, call.author, call.text);
    case "addLabel":
      return api.addLabel(call.id, call.label);
    case "removeLabel":
      return api.removeLabel(call.id, call.label);
  }
}

const writeLogic = fromPromise<unknown, Call>(({ input }) => runCall(input));

const isOp = ({ context, event }: { context: IssuesContext; event: unknown }) =>
  Object.hasOwn(context.ops, actorIdOf(event));

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
    input: {} as IssuesNav,
  },
  actors: {
    listLogic,
    detailLogic,
    commentsLogic,
    labelsLogic,
    searchLogic,
    write: writeLogic,
  },
  actions: {
    /** the open count is reported only while the open list is the one shown */
    reportCount: ({ context }) => {
      if (context.filter === "open" && context.itemsLoaded) {
        context.nav.onOpenCount(context.items.length);
      }
    },
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: ({ input }) => ({
    nav: input,
    user: "guest",
    filter: "open",
    items: [],
    itemsLoaded: false,
    selectedId: null,
    issue: null,
    comments: [],
    posts: [],
    labels: [],
    hits: [],
    drafts: { title: "", comment: "", label: "" },
    errors: NO_ERRORS,
    ops: {},
    seq: 0,
  }),
  on: {
    "user.set": {
      actions: assign({ user: ({ event }) => event.value }),
    },
    "draft.set": {
      actions: assign({
        drafts: ({ context, event }) => ({ ...context.drafts, [event.field]: event.value }),
      }),
    },
    "row.assign": {
      actions: assign(({ context, event, spawn }) => {
        const row = context.items.find((i) => i.id === event.id);
        if (!row) return {};
        const optimistic: IssuesContext = {
          ...context,
          items: mapItems(context.items, event.id, (i) => ({ ...i, assignee: context.user })),
        };
        return startOp(
          optimistic,
          { type: "assign", id: event.id, user: context.user },
          { kind: "assign", id: event.id, prev: row.assignee, via: "row" },
          ["row"],
          (opId, call) => spawn("write", { id: opId, input: call }),
        );
      }),
    },
    "row.close": {
      actions: [
        assign(({ context, event, spawn }) => {
          const index = context.items.findIndex((i) => i.id === event.id);
          if (index < 0) return {};
          const item = context.items[index];
          return startOp(
            withoutOpenRow(context, event.id),
            { type: "close", id: event.id },
            { kind: "close", id: event.id, index, item, via: "row" },
            ["row"],
            (opId, call) => spawn("write", { id: opId, input: call }),
          );
        }),
        "reportCount",
      ],
    },
    "xstate.done.actor.*": {
      guard: isOp,
      actions: [
        assign(({ context, event }) => finishOp(context as IssuesContext, actorIdOf(event), null)),
        "reportCount",
      ],
    },
    "xstate.error.actor.*": {
      guard: isOp,
      actions: [
        assign(({ context, event }) => finishOp(context as IssuesContext, actorIdOf(event), errorOf(event))),
        "reportCount",
      ],
    },
  },
  states: {
    list: {
      initial: "loading",
      on: {
        "filter.set": {
          guard: ({ context, event }) => context.filter !== event.filter,
          target: ".loading",
          actions: assign({
            filter: ({ event }) => event.filter,
            itemsLoaded: () => false,
          }),
        },
      },
      states: {
        loading: {
          on: {
            "filter.set": {
              guard: ({ context, event }) => context.filter !== event.filter,
              target: "loading",
              reenter: true,
              actions: assign({
                filter: ({ event }) => event.filter,
                itemsLoaded: () => false,
              }),
            },
          },
          invoke: {
            src: "listLogic",
            input: ({ context }) => context.filter,
            onDone: {
              target: "loaded",
              actions: [
                assign({
                  items: ({ event }) => event.output,
                  itemsLoaded: () => true,
                  errors: ({ context }) => withErr(context.errors, "list", null),
                }),
                "reportCount",
              ],
            },
            onError: {
              target: "failed",
              actions: assign({
                errors: ({ context, event }) => withErr(context.errors, "list", errorOf(event)),
              }),
            },
          },
        },
        loaded: {},
        failed: {},
      },
    },
    selection: {
      initial: "none",
      states: {
        none: {
          on: {
            select: {
          target: "selected",
          actions: assign({
            selectedId: ({ event }) => event.id,
            issue: () => null,
            comments: () => [],
            posts: () => [],
            labels: () => [],
            hits: () => [],
            drafts: () => ({ title: "", comment: "", label: "" }),
            errors: ({ context }) => clearErrors(context.errors, DETAIL_ERRORS),
          }),
        }
          },
        },
        selected: {
          type: "parallel",
          on: {
            select: {
              target: "selected",
              reenter: true,
              actions: assign({
                selectedId: ({ event }) => event.id,
                issue: () => null,
                comments: () => [],
                posts: () => [],
                labels: () => [],
                hits: () => [],
                drafts: () => ({ title: "", comment: "", label: "" }),
                errors: ({ context }) => clearErrors(context.errors, DETAIL_ERRORS),
              }),
            },
            assign: {
              actions: assign(({ context, spawn }) => {
                const id = context.selectedId;
                if (id === null) return {};
                const row = context.items.find((i) => i.id === id);
                const optimistic: IssuesContext = {
                  ...context,
                  items: mapItems(context.items, id, (i) => ({ ...i, assignee: context.user })),
                };
                return startOp(
                  optimistic,
                  { type: "assign", id, user: context.user },
                  { kind: "assign", id, prev: row?.assignee ?? null, via: "detail" },
                  ["assign"],
                  (opId, call) => spawn("write", { id: opId, input: call }),
                );
              }),
            },
            rename: {
              guard: ({ context }) => context.selectedId !== null && context.drafts.title.trim().length > 0,
              actions: [
                assign(({ context, spawn }) => {
                  const id = context.selectedId;
                  if (id === null) return {};
                  const title = context.drafts.title.trim();
                  const row = context.items.find((i) => i.id === id);
                  const prev = context.issue && context.issue.id === id ? context.issue.title : (row?.title ?? "");
                  const optimistic: IssuesContext = {
                    ...context,
                    items: mapItems(context.items, id, (i) => ({ ...i, title })),
                    issue: context.issue && context.issue.id === id ? { ...context.issue, title } : context.issue,
                    drafts: { ...context.drafts, title: "" },
                  };
                  return startOp(
                    optimistic,
                    { type: "rename", id, title },
                    { kind: "rename", id, prev, via: "detail" },
                    ["rename"],
                    (opId, call) => spawn("write", { id: opId, input: call }),
                  );
                }),
                "reportCount",
              ],
            },
            close: {
              actions: [
                assign(({ context, spawn }) => {
                  const id = context.selectedId;
                  if (id === null) return {};
                  const index = context.items.findIndex((i) => i.id === id);
                  const item = index >= 0 ? context.items[index] : null;
                  return startOp(
                    withoutOpenRow(context, id),
                    { type: "close", id },
                    { kind: "close", id, index, item, via: "detail" },
                    ["close"],
                    (opId, call) => spawn("write", { id: opId, input: call }),
                  );
                }),
                "reportCount",
              ],
            },
            post: {
              guard: ({ context }) => context.selectedId !== null && context.drafts.comment.trim().length > 0,
              actions: assign(({ context, spawn }) => {
                const id = context.selectedId;
                if (id === null) return {};
                const text = context.drafts.comment;
                const optimistic: IssuesContext = {
                  ...context,
                  posts: [...context.posts, { key: nextOpId(context), author: context.user, text, sent: false }],
                  drafts: { ...context.drafts, comment: "" },
                };
                return startOp(
                  optimistic,
                  { type: "post", id, author: context.user, text },
                  { kind: "post", id, key: nextOpId(context) },
                  ["post"],
                  (opId, call) => spawn("write", { id: opId, input: call }),
                );
              }),
            },
            "label.add": {
              guard: ({ context }) => {
                const label = context.drafts.label.trim();
                return context.selectedId !== null && label.length > 0 && !context.labels.includes(label);
              },
              actions: assign(({ context, spawn }) => {
                const id = context.selectedId;
                if (id === null) return {};
                const label = context.drafts.label.trim();
                const optimistic: IssuesContext = {
                  ...context,
                  labels: [...context.labels, label],
                  drafts: { ...context.drafts, label: "" },
                };
                return startOp(
                  optimistic,
                  { type: "addLabel", id, label },
                  { kind: "addLabel", id, label },
                  ["label"],
                  (opId, call) => spawn("write", { id: opId, input: call }),
                );
              }),
            },
            "label.remove": {
              guard: ({ context, event }) => context.selectedId !== null && context.labels.includes(event.label),
              actions: assign(({ context, event, spawn }) => {
                const id = context.selectedId;
                if (id === null) return {};
                const index = context.labels.indexOf(event.label);
                const optimistic: IssuesContext = {
                  ...context,
                  labels: context.labels.filter((_, j) => j !== index),
                };
                return startOp(
                  optimistic,
                  { type: "removeLabel", id, label: event.label },
                  { kind: "removeLabel", id, label: event.label, index },
                  ["label"],
                  (opId, call) => spawn("write", { id: opId, input: call }),
                );
              }),
            },
            "hit.open": {
              actions: ({ context, event }) => {
                context.nav.openHelp(context.issue?.title ?? "", event.id);
              },
            },
          },
          states: {
            detail: {
              initial: "loading",
              states: {
                loading: {
                  entry: assign({
                    errors: ({ context }) => withErr(context.errors, "detail", null),
                  }),
                  invoke: {
                    src: "detailLogic",
                    input: ({ context }) => context.selectedId ?? -1,
                    onDone: [
                      { guard: ({ event }) => event.output === null, target: "notFound" },
                      {
                        target: "loaded",
                        actions: [
                          assign({ issue: ({ event }) => event.output }),
                          raise({ type: "detail.loaded" }),
                        ],
                      },
                    ],
                    onError: {
                      target: "failed",
                      actions: assign({
                        errors: ({ context, event }) => withErr(context.errors, "detail", errorOf(event)),
                      }),
                    },
                  },
                },
                loaded: { on: { "detail.retry": { target: "loading" } } },
                notFound: { on: { "detail.retry": { target: "loading" } } },
                failed: { on: { "detail.retry": { target: "loading" } } },
              },
            },
            comments: {
              initial: "loading",
              states: {
                loading: {
                  entry: assign({
                    errors: ({ context }) => withErr(context.errors, "comments", null),
                  }),
                  invoke: {
                    src: "commentsLogic",
                    input: ({ context }) => context.selectedId ?? -1,
                    onDone: {
                      target: "loaded",
                      actions: assign({ comments: ({ event }) => event.output }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({
                        errors: ({ context, event }) => withErr(context.errors, "comments", errorOf(event)),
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
                  entry: assign({
                    errors: ({ context }) => withErr(context.errors, "labels", null),
                  }),
                  invoke: {
                    src: "labelsLogic",
                    input: ({ context }) => context.selectedId ?? -1,
                    onDone: {
                      target: "loaded",
                      actions: assign({ labels: ({ event }) => event.output }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({
                        errors: ({ context, event }) => withErr(context.errors, "labels", errorOf(event)),
                      }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
            related: {
              initial: "waiting",
              states: {
                waiting: { on: { "detail.loaded": { target: "searching" } } },
                searching: {
                  entry: assign({
                    errors: ({ context }) => withErr(context.errors, "related", null),
                  }),
                  invoke: {
                    src: "searchLogic",
                    input: ({ context }) => context.issue?.title ?? "",
                    onDone: {
                      target: "shown",
                      actions: assign({ hits: ({ event }) => event.output }),
                    },
                    onError: {
                      target: "failed",
                      actions: assign({
                        errors: ({ context, event }) => withErr(context.errors, "related", errorOf(event)),
                      }),
                    },
                  },
                },
                shown: { on: { "detail.loaded": { target: "searching" } } },
                failed: { on: { "detail.loaded": { target: "searching" } } },
              },
            },
          },
        },
      },
    },
  },
});
