import { assign, fromPromise, setup, spawnChild } from "xstate";
import * as api from "../api.js";
import type { Comment, Hit, IssueDetail } from "../api.js";
import { errorMessage, requestMachine, type Fail, type Ok } from "./request";

type PostArgs = { id: number; author: string; text: string };
type LabelArgs = { id: number; label: string };

export type PendingComment = { opId: number; author: string; text: string };
export type LabelOp = { opId: number; kind: "add" | "remove"; label: string };

export type DetailContext = {
  id: number;
  issue: IssueDetail | null;
  issueError: string | null;
  comments: Comment[];
  commentsError: string | null;
  pendingComments: PendingComment[];
  postError: string | null;
  labels: string[];
  labelsError: string | null;
  labelOps: LabelOp[];
  labelError: string | null;
  related: Hit[];
  relatedQuery: string;
  relatedError: string | null;
  titleDraft: string;
  commentDraft: string;
  labelDraft: string;
  seq: number;
};

export type DetailEvent =
  | { type: "issue.retry" }
  | { type: "issue.renamed"; title: string }
  | { type: "titleDraft.change"; value: string }
  | { type: "commentDraft.change"; value: string }
  | { type: "labelDraft.change"; value: string }
  | { type: "comment.post"; author: string }
  | { type: "label.add" }
  | { type: "label.remove"; label: string }
  | Ok<"addComment", PostArgs, Comment>
  | Fail<"addComment", PostArgs>
  | Ok<"addLabel", LabelArgs, string[]>
  | Fail<"addLabel", LabelArgs>
  | Ok<"removeLabel", LabelArgs, string[]>
  | Fail<"removeLabel", LabelArgs>;

/** The labels as the detail shows them: the server's labels with the changes still in flight applied in order. */
export function shownLabels(labels: string[], ops: LabelOp[]): string[] {
  let shown = labels;
  for (const op of ops) {
    if (op.kind === "add") {
      if (!shown.includes(op.label)) shown = [...shown, op.label];
    } else {
      shown = shown.filter(l => l !== op.label);
    }
  }
  return shown;
}

export const RELATED_LIMIT = 3;

/** One selected issue: its detail, comments, labels and related help. A new selection starts a new actor. */
export const detailMachine = setup({
  types: {
    context: {} as DetailContext,
    events: {} as DetailEvent,
    input: {} as { id: number },
  },
  actors: {
    fetchIssue: fromPromise<IssueDetail | null, { id: number }>(({ input }) => api.fetchIssue(input.id)),
    fetchComments: fromPromise<Comment[], { id: number }>(({ input }) => api.fetchComments(input.id)),
    fetchLabels: fromPromise<string[], { id: number }>(({ input }) => api.fetchLabels(input.id)),
    searchRelated: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    addComment: requestMachine("addComment", (a: PostArgs) => api.addComment(a.id, a.author, a.text)),
    addLabel: requestMachine("addLabel", (a: LabelArgs) => api.addLabel(a.id, a.label)),
    removeLabel: requestMachine("removeLabel", (a: LabelArgs) => api.removeLabel(a.id, a.label)),
  },
  guards: {
    canPost: ({ context }) => context.commentDraft.trim() !== "",
    canAddLabel: ({ context }) => {
      const label = context.labelDraft.trim();
      return label !== "" && !shownLabels(context.labels, context.labelOps).includes(label);
    },
    canRemoveLabel: ({ context, event }) =>
      event.type === "label.remove" && shownLabels(context.labels, context.labelOps).includes(event.label),
  },
}).createMachine({
  id: "detail",
  type: "parallel",
  context: ({ input }) => ({
    id: input.id,
    issue: null,
    issueError: null,
    comments: [],
    commentsError: null,
    pendingComments: [],
    postError: null,
    labels: [],
    labelsError: null,
    labelOps: [],
    labelError: null,
    related: [],
    relatedQuery: "",
    relatedError: null,
    titleDraft: "",
    commentDraft: "",
    labelDraft: "",
    seq: 0,
  }),
  on: {
    "titleDraft.change": { actions: assign({ titleDraft: ({ event }) => event.value }) },
    "commentDraft.change": { actions: assign({ commentDraft: ({ event }) => event.value }) },
    "labelDraft.change": { actions: assign({ labelDraft: ({ event }) => event.value }) },
    "issue.renamed": {
      actions: assign({
        issue: ({ context, event }) => (context.issue ? { ...context.issue, title: event.title } : null),
      }),
    },

    "comment.post": {
      guard: "canPost",
      actions: [
        assign(({ context, event }) => ({
          seq: context.seq + 1,
          pendingComments: [
            ...context.pendingComments,
            { opId: context.seq + 1, author: event.author, text: context.commentDraft.trim() },
          ],
          commentDraft: "",
          postError: null,
        })),
        spawnChild("addComment", {
          input: ({ context }) => {
            const p = context.pendingComments[context.pendingComments.length - 1];
            return { opId: p.opId, args: { id: context.id, author: p.author, text: p.text } };
          },
        }),
      ],
    },
    "addComment.ok": {
      actions: assign(({ context, event }) => ({
        pendingComments: context.pendingComments.filter(p => p.opId !== event.opId),
        comments: [...context.comments, event.output],
      })),
    },
    "addComment.fail": {
      actions: assign(({ context, event }) => ({
        pendingComments: context.pendingComments.filter(p => p.opId !== event.opId),
        postError: event.message,
      })),
    },

    "label.add": {
      guard: "canAddLabel",
      actions: [
        assign(({ context }) => ({
          seq: context.seq + 1,
          labelOps: [
            ...context.labelOps,
            { opId: context.seq + 1, kind: "add" as const, label: context.labelDraft.trim() },
          ],
          labelDraft: "",
          labelError: null,
        })),
        spawnChild("addLabel", {
          input: ({ context }) => {
            const op = context.labelOps[context.labelOps.length - 1];
            return { opId: op.opId, args: { id: context.id, label: op.label } };
          },
        }),
      ],
    },
    "label.remove": {
      guard: "canRemoveLabel",
      actions: [
        assign(({ context, event }) => ({
          seq: context.seq + 1,
          labelOps: [...context.labelOps, { opId: context.seq + 1, kind: "remove" as const, label: event.label }],
          labelError: null,
        })),
        spawnChild("removeLabel", {
          input: ({ context }) => {
            const op = context.labelOps[context.labelOps.length - 1];
            return { opId: op.opId, args: { id: context.id, label: op.label } };
          },
        }),
      ],
    },
    "addLabel.ok": {
      actions: assign(({ context, event }) => ({
        labelOps: context.labelOps.filter(op => op.opId !== event.opId),
        labels: event.output,
      })),
    },
    "removeLabel.ok": {
      actions: assign(({ context, event }) => ({
        labelOps: context.labelOps.filter(op => op.opId !== event.opId),
        labels: event.output,
      })),
    },
    "addLabel.fail": {
      actions: assign(({ context, event }) => ({
        labelOps: context.labelOps.filter(op => op.opId !== event.opId),
        labelError: event.message,
      })),
    },
    "removeLabel.fail": {
      actions: assign(({ context, event }) => ({
        labelOps: context.labelOps.filter(op => op.opId !== event.opId),
        labelError: event.message,
      })),
    },
  },
  states: {
    issue: {
      initial: "loading",
      on: {
        "issue.retry": { target: ".loading" },
      },
      states: {
        loading: {
          entry: assign({ issueError: null }),
          invoke: {
            src: "fetchIssue",
            input: ({ context }) => ({ id: context.id }),
            onDone: [
              {
                guard: ({ event }) => event.output === null,
                target: "notFound",
                actions: assign({ issue: null }),
              },
              {
                target: "loaded",
                actions: assign({ issue: ({ event }) => event.output }),
              },
            ],
            onError: {
              target: "failed",
              actions: assign({ issue: null, issueError: ({ event }) => errorMessage(event.error) }),
            },
          },
        },
        loaded: {
          initial: "searching",
          states: {
            searching: {
              entry: assign({
                relatedQuery: ({ context }) => context.issue?.title ?? "",
                related: [],
                relatedError: null,
              }),
              invoke: {
                src: "searchRelated",
                input: ({ context }) => ({ q: context.relatedQuery }),
                onDone: {
                  target: "found",
                  actions: assign({ related: ({ event }) => event.output.slice(0, RELATED_LIMIT) }),
                },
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
            input: ({ context }) => ({ id: context.id }),
            onDone: {
              target: "loaded",
              actions: assign({ comments: ({ event }) => event.output }),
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
            input: ({ context }) => ({ id: context.id }),
            onDone: {
              target: "loaded",
              actions: assign({ labels: ({ event }) => event.output }),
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
  },
});
