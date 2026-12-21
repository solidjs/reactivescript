import { assign, enqueueActions, fromPromise, sendParent, sendTo, setup, spawnChild, type AnyActorRef } from 'xstate';
import * as api from '../api';
import type { Comment, Hit, Issue, IssueDetail } from '../api';
import { messageOf } from './util';

type Origin = 'detail' | 'row';

/** a server request in flight, with what is needed to keep or roll back the screen */
export type Op =
  | { kind: 'assign'; key: number; id: number; origin: Origin; prev: string | null }
  | { kind: 'rename'; key: number; id: number; prev: string | undefined }
  | { kind: 'close'; key: number; id: number; origin: Origin; index: number; issue: Issue | undefined }
  | { kind: 'post'; key: number; id: number }
  | { kind: 'addLabel'; key: number; id: number; label: string }
  | { kind: 'removeLabel'; key: number; id: number; label: string; index: number };

export type CommentRow = Comment & { key?: number; sending?: boolean };

/** one server request, run as a promise actor; reports back to its parent */
const runRequest = fromPromise<unknown, () => Promise<unknown>>(({ input }) => input());

const requestMachine = setup({
  types: {
    context: {} as { op: Op; run: () => Promise<unknown> },
    input: {} as { op: Op; run: () => Promise<unknown> },
  },
  actors: { runRequest },
}).createMachine({
  context: ({ input }) => ({ op: input.op, run: input.run }),
  initial: 'running',
  states: {
    running: {
      invoke: {
        src: 'runRequest',
        input: ({ context }) => context.run,
        onDone: {
          target: 'done',
          actions: sendParent(({ context, event }) => ({ type: 'op.done', op: context.op, output: event.output })),
        },
        onError: {
          target: 'failed',
          actions: sendParent(({ context, event }) => ({
            type: 'op.failed',
            op: context.op,
            message: messageOf(event.error),
          })),
        },
      },
    },
    done: { type: 'final' },
    failed: { type: 'final' },
  },
});

let lastKey = 0;
const nextKey = () => {
  lastKey += 1;
  return lastKey;
};

/** the options for spawning one request actor, spawned inline by each event */
const launchOpts = (op: Op, run: () => Promise<unknown>) => ({ id: `op-${op.key}`, input: { op, run } });

export type Ctx = {
  app: AnyActorRef;
  user: string;
  filter: 'open' | 'closed';
  openRows?: Issue[];
  closedRows?: Issue[];
  listError?: string;
  selectedId: number;
  detail?: IssueDetail;
  detailError?: string;
  related?: Hit[];
  relatedError?: string;
  comments: CommentRow[];
  commentsError?: string;
  labels: string[];
  labelsError?: string;
  titleDraft: string;
  commentDraft: string;
  labelDraft: string;
  assignError?: string;
  renameError?: string;
  closeError?: string;
  postError?: string;
  labelError?: string;
  rowError?: string;
};

type Ev =
  | { type: 'SET_USER'; user: string }
  | { type: 'SET_FILTER'; filter: 'open' | 'closed' }
  | { type: 'SELECT'; id: number }
  | { type: 'TYPE_TITLE'; value: string }
  | { type: 'RENAME' }
  | { type: 'TYPE_COMMENT'; value: string }
  | { type: 'POST' }
  | { type: 'TYPE_LABEL'; value: string }
  | { type: 'ADD_LABEL' }
  | { type: 'REMOVE_LABEL'; label: string }
  | { type: 'ASSIGN_DETAIL' }
  | { type: 'CLOSE_DETAIL' }
  | { type: 'RETRY_DETAIL' }
  | { type: 'ASSIGN_ROW'; id: number }
  | { type: 'CLOSE_ROW'; id: number }
  | { type: 'op.done'; op: Op; output: unknown }
  | { type: 'op.failed'; op: Op; message: string };

// Pure helpers over the context

const findRow = (ctx: Ctx, id: number) =>
  [...(ctx.openRows ?? []), ...(ctx.closedRows ?? [])].find((r) => r.id === id);

const setAssignee = (ctx: Ctx, id: number, assignee: string | null): Partial<Ctx> => {
  const f = (r: Issue): Issue => (r.id === id ? { ...r, assignee } : r);
  return { openRows: ctx.openRows?.map(f), closedRows: ctx.closedRows?.map(f) };
};

const setTitle = (ctx: Ctx, id: number, title: string): Partial<Ctx> => {
  const f = (r: Issue): Issue => (r.id === id ? { ...r, title } : r);
  const selected = ctx.selectedId === id && ctx.detail !== undefined;
  return {
    openRows: ctx.openRows?.map(f),
    closedRows: ctx.closedRows?.map(f),
    detail: selected && ctx.detail ? { ...ctx.detail, title } : ctx.detail,
  };
};

/** the open-list update that starts a close: the row leaves the list at once */
function startClose(ctx: Ctx, id: number, origin: Origin): { patch: Partial<Ctx>; op: Op } {
  const rows = ctx.openRows ?? [];
  const index = rows.findIndex((r) => r.id === id);
  const issue = index >= 0 ? rows[index] : undefined;
  const patch: Partial<Ctx> = {
    openRows: index >= 0 ? rows.filter((r) => r.id !== id) : ctx.openRows,
    ...(origin === 'row' ? { rowError: undefined } : { closeError: undefined }),
  };
  return { patch, op: { kind: 'close', key: nextKey(), id, origin, index, issue } };
}

function onFailed(ctx: Ctx, op: Op, message: string): Partial<Ctx> {
  const selected = ctx.selectedId === op.id;
  switch (op.kind) {
    case 'assign': {
      const rows = setAssignee(ctx, op.id, op.prev);
      if (op.origin === 'row') return { ...rows, rowError: `row error: ${message}` };
      return { ...rows, ...(selected ? { assignError: `assign error: ${message}` } : {}) };
    }
    case 'rename': {
      const rows = op.prev === undefined ? {} : setTitle(ctx, op.id, op.prev);
      return { ...rows, ...(selected ? { renameError: `rename error: ${message}` } : {}) };
    }
    case 'close': {
      let openRows = ctx.openRows;
      if (op.issue && openRows && !openRows.some((r) => r.id === op.id)) {
        openRows = [...openRows.slice(0, op.index), op.issue, ...openRows.slice(op.index)];
      }
      if (op.origin === 'row') return { openRows, rowError: `row error: ${message}` };
      return { openRows, ...(selected ? { closeError: `close error: ${message}` } : {}) };
    }
    case 'post':
      return {
        comments: ctx.comments.filter((c) => c.key !== op.key),
        ...(selected ? { postError: `post error: ${message}` } : {}),
      };
    case 'addLabel':
      return {
        labels: selected ? ctx.labels.filter((l) => l !== op.label) : ctx.labels,
        ...(selected ? { labelError: `label error: ${message}` } : {}),
      };
    case 'removeLabel': {
      const labels =
        selected && op.index >= 0 && !ctx.labels.includes(op.label)
          ? [...ctx.labels.slice(0, op.index), op.label, ...ctx.labels.slice(op.index)]
          : ctx.labels;
      return { labels, ...(selected ? { labelError: `label error: ${message}` } : {}) };
    }
  }
}

function onDone(ctx: Ctx, op: Op, output: unknown): Partial<Ctx> {
  const selected = ctx.selectedId === op.id;
  switch (op.kind) {
    case 'post':
      return {
        comments: ctx.comments.map((c) => (c.key === op.key ? { author: c.author, text: c.text } : c)),
      };
    case 'addLabel':
    case 'removeLabel':
      return selected ? { labels: output as string[] } : {};
    default:
      return {};
  }
}

const isValidLabelDraft = (ctx: Ctx) => {
  const label = ctx.labelDraft.trim();
  return label !== '' && !ctx.labels.includes(label);
};

export const issuesMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as Ev,
    input: {} as { app: AnyActorRef },
  },
  actors: {
    fetchIssues: fromPromise<Issue[], { filter: 'open' | 'closed' }>(({ input }) => api.fetchIssues(input.filter)),
    fetchIssue: fromPromise<IssueDetail | null, { id: number }>(({ input }) => api.fetchIssue(input.id)),
    request: requestMachine,
    search: fromPromise<Hit[], { q: string }>(({ input }) => api.search(input.q)),
    fetchComments: fromPromise<Comment[], { id: number }>(({ input }) => api.fetchComments(input.id)),
    fetchLabels: fromPromise<string[], { id: number }>(({ input }) => api.fetchLabels(input.id)),
  },
}).createMachine({
  id: 'issues',
  type: 'parallel',
  context: ({ input }) => ({
    app: input.app,
    user: 'guest',
    filter: 'open',
    selectedId: 0,
    comments: [],
    labels: [],
    titleDraft: '',
    commentDraft: '',
    labelDraft: '',
  }),
  on: {
    SET_USER: { actions: assign({ user: ({ event }) => event.user }) },
    TYPE_TITLE: { actions: assign({ titleDraft: ({ event }) => event.value }) },
    TYPE_COMMENT: { actions: assign({ commentDraft: ({ event }) => event.value }) },
    TYPE_LABEL: { actions: assign({ labelDraft: ({ event }) => event.value }) },
    ASSIGN_ROW: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const user = context.user;
        const id = event.id;
        const prev = findRow(context, id)?.assignee ?? null;
        enqueue.assign({ ...setAssignee(context, id, user), rowError: undefined });
        enqueue(spawnChild('request', launchOpts({ kind: 'assign', key: nextKey(), id, origin: 'row', prev }, () => api.assign(id, user))));
      }),
    },
    CLOSE_ROW: {
      actions: [
        enqueueActions(({ context, event, enqueue }) => {
          const { patch, op } = startClose(context, event.id, 'row');
          enqueue.assign(patch);
          enqueue(spawnChild('request', launchOpts(op, () => api.closeIssue(event.id))));
        }),
        sendTo(({ context }) => context.app, ({ context }) => ({ type: 'OPEN_COUNT', count: context.openRows?.length })),
      ],
    },
    'op.done': {
      actions: [assign(({ context, event }) => onDone(context, event.op, event.output)), sendTo(({ context }) => context.app, ({ context }) => ({ type: 'OPEN_COUNT', count: context.openRows?.length }))],
    },
    'op.failed': {
      actions: [assign(({ context, event }) => onFailed(context, event.op, event.message)), sendTo(({ context }) => context.app, ({ context }) => ({ type: 'OPEN_COUNT', count: context.openRows?.length }))],
    },
  },
  states: {
    list: {
      initial: 'loading',
      on: {
        SET_FILTER: {
          target: '.loading',
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        loading: {
          invoke: {
            src: 'fetchIssues',
            input: ({ context }) => ({ filter: context.filter }),
            onDone: {
              target: 'ready',
              actions: [
                assign(({ context, event }) =>
                  context.filter === 'open'
                    ? { openRows: event.output, listError: undefined }
                    : { closedRows: event.output, listError: undefined },
                ),
                sendTo(({ context }) => context.app, ({ context }) => ({ type: 'OPEN_COUNT', count: context.openRows?.length })),
              ],
            },
            onError: {
              target: 'failed',
              actions: assign({ listError: ({ event }) => `list error: ${messageOf(event.error)}` }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },
    selection: {
      initial: 'none',
      states: {
        none: {
          on: {
            SELECT: {
              target: 'selected',
              actions: assign({
            selectedId: ({ event }) => event.id,
            titleDraft: '',
            commentDraft: '',
            labelDraft: '',
            detail: undefined,
            detailError: undefined,
            related: undefined,
            relatedError: undefined,
            comments: [],
            commentsError: undefined,
            labels: [],
            labelsError: undefined,
            assignError: undefined,
            renameError: undefined,
            closeError: undefined,
            postError: undefined,
            labelError: undefined,
              }),
            },
          },
        },
        selected: {
          type: 'parallel',
          on: {
            SELECT: {
              target: 'selected',
              reenter: true,
              actions: assign({
            selectedId: ({ event }) => event.id,
            titleDraft: '',
            commentDraft: '',
            labelDraft: '',
            detail: undefined,
            detailError: undefined,
            related: undefined,
            relatedError: undefined,
            comments: [],
            commentsError: undefined,
            labels: [],
            labelsError: undefined,
            assignError: undefined,
            renameError: undefined,
            closeError: undefined,
            postError: undefined,
            labelError: undefined,
              }),
            },
            ASSIGN_DETAIL: {
              actions: enqueueActions(({ context, enqueue }) => {
                const id = context.selectedId;
                const user = context.user;
                const prev = findRow(context, id)?.assignee ?? null;
                enqueue.assign({ ...setAssignee(context, id, user), assignError: undefined });
                enqueue(spawnChild('request', launchOpts({ kind: 'assign', key: nextKey(), id, origin: 'detail', prev }, () => api.assign(id, user))));
              }),
            },
            RENAME: {
              guard: ({ context }) => context.titleDraft.trim() !== '',
              actions: enqueueActions(({ context, enqueue }) => {
                const id = context.selectedId;
                const title = context.titleDraft.trim();
                const prev = context.detail?.title ?? findRow(context, id)?.title;
                enqueue.assign({ ...setTitle(context, id, title), renameError: undefined });
                enqueue(spawnChild('request', launchOpts({ kind: 'rename', key: nextKey(), id, prev }, () => api.renameIssue(id, title))));
              }),
            },
            CLOSE_DETAIL: {
              actions: [
                enqueueActions(({ context, enqueue }) => {
                  const { patch, op } = startClose(context, context.selectedId, 'detail');
                  enqueue.assign(patch);
                  enqueue(spawnChild('request', launchOpts(op, () => api.closeIssue(context.selectedId))));
                }),
                sendTo(({ context }) => context.app, ({ context }) => ({ type: 'OPEN_COUNT', count: context.openRows?.length })),
              ],
            },
            ADD_LABEL: {
              guard: ({ context }) => isValidLabelDraft(context),
              actions: enqueueActions(({ context, enqueue }) => {
                const id = context.selectedId;
                const label = context.labelDraft.trim();
                enqueue.assign({ labels: [...context.labels, label], labelDraft: '', labelError: undefined });
                enqueue(spawnChild('request', launchOpts({ kind: 'addLabel', key: nextKey(), id, label }, () => api.addLabel(id, label))));
              }),
            },
            REMOVE_LABEL: {
              actions: enqueueActions(({ context, event, enqueue }) => {
                const id = context.selectedId;
                const index = context.labels.indexOf(event.label);
                enqueue.assign({ labels: context.labels.filter((l) => l !== event.label), labelError: undefined });
                enqueue(
                  spawnChild(
                    'request',
                    launchOpts({ kind: 'removeLabel', key: nextKey(), id, label: event.label, index }, () =>
                      api.removeLabel(id, event.label),
                    ),
                  ),
                );
              }),
            },
          },
          states: {
            detail: {
              initial: 'loading',
              on: { RETRY_DETAIL: { target: '.loading' } },
              states: {
                loading: {
                  entry: assign({ detailError: undefined }),
                  invoke: {
                    src: 'fetchIssue',
                    input: ({ context }) => ({ id: context.selectedId }),
                    onDone: [
                      {
                        guard: ({ event }) => event.output === null,
                        target: 'notFound',
                        actions: assign({ detail: undefined }),
                      },
                      {
                        target: 'loaded',
                        actions: assign({ detail: ({ event }) => event.output ?? undefined }),
                      },
                    ],
                    onError: {
                      target: 'failed',
                      actions: assign({
                        detailError: ({ event }) => `detail error: ${messageOf(event.error)}`,
                      }),
                    },
                  },
                },
                loaded: {
                  initial: 'searching',
                  states: {
                    searching: {
                      entry: assign({ related: undefined, relatedError: undefined }),
                      invoke: {
                        src: 'search',
                        input: ({ context }) => ({ q: context.detail?.title ?? '' }),
                        onDone: { target: 'ready', actions: assign({ related: ({ event }) => event.output }) },
                        onError: {
                          target: 'failed',
                          actions: assign({
                            relatedError: ({ event }) => `related help failed: ${messageOf(event.error)}`,
                          }),
                        },
                      },
                    },
                    ready: {},
                    failed: {},
                  },
                },
                notFound: {},
                failed: {},
              },
            },
            comments: {
              initial: 'loading',
              on: {
                POST: {
                  guard: ({ context }) => context.commentDraft.trim() !== '',
                  actions: enqueueActions(({ context, enqueue }) => {
                    const key = nextKey();
                    const id = context.selectedId;
                    const author = context.user;
                    const text = context.commentDraft;
                    enqueue.assign({
                      comments: [...context.comments, { key, author, text, sending: true }],
                      commentDraft: '',
                      postError: undefined,
                    });
                    enqueue(spawnChild('request', launchOpts({ kind: 'post', key, id }, () => api.addComment(id, author, text))));
                  }),
                },
              },
              states: {
                loading: {
                  entry: assign({ commentsError: undefined }),
                  invoke: {
                    src: 'fetchComments',
                    input: ({ context }) => ({ id: context.selectedId }),
                    onDone: { target: 'loaded', actions: assign({ comments: ({ event }) => event.output }) },
                    onError: {
                      target: 'failed',
                      actions: assign({ commentsError: ({ event }) => `comments error: ${messageOf(event.error)}` }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },
            labels: {
              initial: 'loading',
              states: {
                loading: {
                  entry: assign({ labelsError: undefined }),
                  invoke: {
                    src: 'fetchLabels',
                    input: ({ context }) => ({ id: context.selectedId }),
                    onDone: { target: 'loaded', actions: assign({ labels: ({ event }) => event.output }) },
                    onError: {
                      target: 'failed',
                      actions: assign({ labelsError: ({ event }) => `labels error: ${messageOf(event.error)}` }),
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
