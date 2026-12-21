import { assign, fromPromise, sendParent, sendTo, setup, spawnChild } from "xstate";
import * as api from "../api.js";
import type { Issue } from "../api.js";
import { detailMachine } from "./detail";
import { errorMessage, requestMachine, type Fail, type Ok } from "./request";

export type Filter = "open" | "closed";
/** Where a mutation was started from: a list row's button or the detail's. */
export type Origin = "row" | "detail";

type AssignArgs = { id: number; user: string; origin: Origin };
type RenameArgs = { id: number; title: string };

export type IssueOp =
  | { opId: number; kind: "assign"; issueId: number; assignee: string }
  | { opId: number; kind: "rename"; issueId: number; title: string };

export type IssueError = { id: number; message: string };

export type IssuesContext = {
  user: string;
  filter: Filter;
  /** the list as the server answered it, with the mutations it accepted since */
  issues: Issue[];
  listError: string | null;
  selectedId: number | null;
  /** assignments and renames still in flight, oldest first */
  ops: IssueOp[];
  seq: number;
  assignError: IssueError | null;
  renameError: IssueError | null;
  closeError: IssueError | null;
  rowError: string | null;
};

export type IssuesEvent =
  | { type: "user.change"; value: string }
  | { type: "filter.set"; filter: Filter }
  | { type: "issue.select"; id: number }
  | { type: "issue.assign"; id: number; origin: Origin }
  | { type: "issue.rename"; id: number; title: string }
  | { type: "issue.close"; id: number; origin: Origin }
  /** from the app: a close (which the app tracks, so the open-issue count can follow it) was accepted */
  | { type: "issue.closed"; id: number }
  /** from the app: a close was declined */
  | { type: "issue.closeDeclined"; id: number; origin: Origin; message: string }
  | Ok<"assign", AssignArgs, { id: number; assignee: string }>
  | Fail<"assign", AssignArgs>
  | RenameOk
  | Fail<"rename", RenameArgs>;

/** Events the issues page sends to the app. */
export type IssuesToApp =
  | { type: "openIssues.loaded"; ids: number[] }
  | { type: "close.request"; id: number; origin: Origin };

/** An issue as the page shows it: the mutations still in flight applied, oldest first. */
export function shownIssue(issue: Issue, ops: IssueOp[]): Issue {
  let shown = issue;
  for (const op of ops) {
    if (op.issueId !== issue.id) continue;
    shown = op.kind === "assign" ? { ...shown, assignee: op.assignee } : { ...shown, title: op.title };
  }
  return shown;
}

/** The title a rename in flight shows for issue `id`, if any (the latest). */
export function pendingTitle(id: number, ops: IssueOp[]): string | null {
  let title: string | null = null;
  for (const op of ops) if (op.issueId === id && op.kind === "rename") title = op.title;
  return title;
}

type RenameOk = Ok<"rename", RenameArgs, { id: number; title: string }>;

/** An accepted rename leaves the ops in flight and becomes the list's title for that issue. */
function acceptRename(context: IssuesContext, event: RenameOk): Partial<IssuesContext> {
  return {
    ops: context.ops.filter(op => op.opId !== event.opId),
    issues: context.issues.map(i => (i.id === event.args.id ? { ...i, title: event.output.title } : i)),
  };
}

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
    children: {} as { detail: "detail" },
  },
  actors: {
    fetchIssues: fromPromise<Issue[], { filter: Filter }>(({ input }) => api.fetchIssues(input.filter)),
    detail: detailMachine,
    assign: requestMachine("assign", (a: AssignArgs) => api.assign(a.id, a.user)),
    rename: requestMachine("rename", (a: RenameArgs) => api.renameIssue(a.id, a.title)),
  },
  guards: {
    isOtherFilter: ({ context, event }) => event.type === "filter.set" && event.filter !== context.filter,
    isOtherIssue: ({ context, event }) => event.type === "issue.select" && event.id !== context.selectedId,
    hasUser: ({ context }) => context.user.trim() !== "",
    renamedIsSelected: ({ context, event }) => event.type === "rename.ok" && event.args.id === context.selectedId,
  },
}).createMachine({
  id: "issues",
  type: "parallel",
  context: {
    user: "guest",
    filter: "open",
    issues: [],
    listError: null,
    selectedId: null,
    ops: [],
    seq: 0,
    assignError: null,
    renameError: null,
    closeError: null,
    rowError: null,
  },
  on: {
    "user.change": { actions: assign({ user: ({ event }) => event.value }) },

    "issue.assign": {
      guard: "hasUser",
      actions: [
        assign(({ context, event }) => ({
          seq: context.seq + 1,
          ops: [
            ...context.ops,
            { opId: context.seq + 1, kind: "assign" as const, issueId: event.id, assignee: context.user.trim() },
          ],
          ...(event.origin === "row" ? { rowError: null } : { assignError: null }),
        })),
        spawnChild("assign", {
          input: ({ context, event }) => ({
            opId: context.seq,
            args: {
              id: (event as { id: number }).id,
              user: context.user.trim(),
              origin: (event as { origin: Origin }).origin,
            },
          }),
        }),
      ],
    },
    "assign.ok": {
      actions: assign(({ context, event }) => ({
        ops: context.ops.filter(op => op.opId !== event.opId),
        issues: context.issues.map(i => (i.id === event.args.id ? { ...i, assignee: event.output.assignee } : i)),
      })),
    },
    "assign.fail": {
      actions: assign(({ context, event }) => ({
        ops: context.ops.filter(op => op.opId !== event.opId),
        ...(event.args.origin === "row"
          ? { rowError: event.message }
          : { assignError: { id: event.args.id, message: event.message } }),
      })),
    },

    "issue.rename": {
      guard: ({ event }) => event.title.trim() !== "",
      actions: [
        assign(({ context, event }) => ({
          seq: context.seq + 1,
          ops: [
            ...context.ops,
            { opId: context.seq + 1, kind: "rename" as const, issueId: event.id, title: event.title.trim() },
          ],
          renameError: null,
        })),
        spawnChild("rename", {
          input: ({ context, event }) => ({
            opId: context.seq,
            args: { id: (event as { id: number }).id, title: (event as { title: string }).title.trim() },
          }),
        }),
      ],
    },
    "rename.ok": [
      {
        guard: "renamedIsSelected",
        actions: [
          assign(({ context, event }) => acceptRename(context, event)),
          sendTo("detail", ({ event }) => ({ type: "issue.renamed" as const, title: event.output.title })),
        ],
      },
      { actions: assign(({ context, event }) => acceptRename(context, event)) },
    ],
    "rename.fail": {
      actions: assign(({ context, event }) => ({
        ops: context.ops.filter(op => op.opId !== event.opId),
        renameError: { id: event.args.id, message: event.message },
      })),
    },

    "issue.close": {
      actions: [
        assign(({ event }) => (event.origin === "row" ? { rowError: null } : { closeError: null })),
        sendParent(({ event }): IssuesToApp => ({ type: "close.request", id: event.id, origin: event.origin })),
      ],
    },
    "issue.closed": {
      guard: ({ context }) => context.filter === "open",
      actions: assign({ issues: ({ context, event }) => context.issues.filter(i => i.id !== event.id) }),
    },
    "issue.closeDeclined": {
      actions: assign(({ event }) =>
        event.origin === "row"
          ? { rowError: event.message }
          : { closeError: { id: event.id, message: event.message } },
      ),
    },
  },
  states: {
    list: {
      initial: "loading",
      on: {
        "filter.set": {
          guard: "isOtherFilter",
          target: ".loading",
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        loading: {
          entry: assign({ issues: [], listError: null }),
          invoke: {
            src: "fetchIssues",
            input: ({ context }) => ({ filter: context.filter }),
            onDone: [
              {
                guard: ({ context }) => context.filter === "open",
                target: "loaded",
                actions: [
                  assign({ issues: ({ event }) => event.output }),
                  sendParent(({ event }): IssuesToApp => ({
                    type: "openIssues.loaded",
                    ids: event.output.map(i => i.id),
                  })),
                ],
              },
              { target: "loaded", actions: assign({ issues: ({ event }) => event.output }) },
            ],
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
    selection: {
      initial: "none",
      on: {
        "issue.select": {
          guard: "isOtherIssue",
          target: ".selected",
          actions: assign({
            selectedId: ({ event }) => event.id,
            assignError: null,
            renameError: null,
            closeError: null,
          }),
        },
      },
      states: {
        none: {},
        selected: {
          invoke: {
            id: "detail",
            src: "detail",
            input: ({ context }) => ({ id: context.selectedId ?? 0 }),
          },
        },
      },
    },
  },
});
