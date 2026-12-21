import { assign, emit, fromPromise, sendParent, setup } from 'xstate';
import * as api from './api.js';
import type { Comment, Hit, Issue, IssueDetail } from './api.js';
import { errorMessage } from './errors';

export type Filter = 'open' | 'closed';
export type Scope = 'detail' | 'row';

export type Row = { id: number; title: string; assignee: string | null; closing: boolean };

export type DetailState = {
  status: 'loading' | 'ok' | 'notFound' | 'failed';
  title: string;
  body: string;
  message?: string;
};

export type Section<T> = { status: 'loading' | 'ok' | 'failed'; items: T[]; message?: string };

export type PendingComment = { key: number; author: string; text: string };

export type RelatedState = { status: 'idle' | 'loading' | 'ok' | 'failed'; hits: Hit[]; message?: string };

export type Errors = {
  assign?: string;
  rename?: string;
  close?: string;
  post?: string;
  label?: string;
  row?: string;
};

export type Mutation =
  | { kind: 'assign'; id: number; user: string; prev: string | null; scope: Scope }
  | { kind: 'rename'; id: number; title: string; prev: string }
  | { kind: 'close'; id: number; scope: Scope }
  | { kind: 'comment'; id: number; key: number; author: string; text: string }
  | { kind: 'addLabel'; id: number; label: string }
  | { kind: 'removeLabel'; id: number; label: string; index: number };

export type IssuesContext = {
  user: string;
  filter: Filter;
  list: { status: 'loading' | 'ok' | 'failed'; message?: string };
  rows: Row[];
  selectedId: number | undefined;
  detail: DetailState;
  comments: Section<Comment>;
  pending: PendingComment[];
  labels: Section<string>;
  related: RelatedState;
  titleInput: string;
  commentInput: string;
  labelInput: string;
  errors: Errors;
  reqSeq: number;
};

export type SettledEvent =
  | { type: 'SETTLED'; reqId: number; mutation: Mutation; ok: true; output: unknown }
  | { type: 'SETTLED'; reqId: number; mutation: Mutation; ok: false; message: string };

export type IssuesEvent =
  | { type: 'SET_USER'; value: string }
  | { type: 'FILTER'; filter: Filter }
  | { type: 'SELECT'; id: number }
  | { type: 'TYPE_TITLE'; value: string }
  | { type: 'TYPE_COMMENT'; value: string }
  | { type: 'TYPE_LABEL'; value: string }
  | { type: 'DETAIL_ASSIGN' }
  | { type: 'ROW_ASSIGN'; id: number }
  | { type: 'RENAME' }
  | { type: 'DETAIL_CLOSE' }
  | { type: 'ROW_CLOSE'; id: number }
  | { type: 'RETRY_DETAIL' }
  | { type: 'POST' }
  | { type: 'ADD_LABEL' }
  | { type: 'REMOVE_LABEL'; label: string }
  | { type: 'RELATED_HIT'; id: number }
  | SettledEvent;

export type IssuesEmitted =
  | { type: 'openCount'; count?: number }
  | { type: 'openHelp'; query: string; id: number };

function runMutation(m: Mutation): Promise<unknown> {
  switch (m.kind) {
    case 'assign':
      return api.assign(m.id, m.user);
    case 'rename':
      return api.renameIssue(m.id, m.title);
    case 'close':
      return api.closeIssue(m.id);
    case 'comment':
      return api.addComment(m.id, m.author, m.text);
    case 'addLabel':
      return api.addLabel(m.id, m.label);
    case 'removeLabel':
      return api.removeLabel(m.id, m.label);
  }
}

/** One mutation on the server. It reports back to the issues page, which decides what to show. */
const mutationMachine = setup({
  types: { input: {} as { reqId: number; mutation: Mutation } },
  actors: {
    run: fromPromise<unknown, Mutation>(({ input }) => runMutation(input)),
  },
}).createMachine({
  context: ({ input }) => ({ reqId: input.reqId, mutation: input.mutation }),
  initial: 'running',
  states: {
    running: {
      invoke: {
        src: 'run',
        input: ({ context }) => context.mutation,
        onDone: {
          target: 'settled',
          actions: sendParent(({ context, event }) => ({
            type: 'SETTLED',
            reqId: context.reqId,
            mutation: context.mutation,
            ok: true,
            output: event.output,
          })),
        },
        onError: {
          target: 'settled',
          actions: sendParent(({ context, event }) => ({
            type: 'SETTLED',
            reqId: context.reqId,
            mutation: context.mutation,
            ok: false,
            message: errorMessage(event.error),
          })),
        },
      },
    },
    settled: { type: 'final' },
  },
});

function setRow(rows: Row[], id: number, change: (r: Row) => Row): Row[] {
  return rows.map((r) => (r.id === id ? change(r) : r));
}

function assigneeOf(rows: Row[], id: number): string | null {
  return rows.find((r) => r.id === id)?.assignee ?? null;
}

function detailFromAnswer(answer: IssueDetail | null): DetailState {
  return answer === null
    ? { status: 'notFound', title: '', body: '' }
    : { status: 'ok', title: answer.title, body: answer.body };
}

type Planned = { mutation: Mutation; patch: Partial<IssuesContext> };

/** What a user action changes at once, and the request it starts. */
function planMutation(ctx: IssuesContext, event: IssuesEvent, reqId: number): Planned | undefined {
  switch (event.type) {
    case 'DETAIL_ASSIGN': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      return {
        mutation: { kind: 'assign', id, user: ctx.user, prev: assigneeOf(ctx.rows, id), scope: 'detail' },
        patch: {
          rows: setRow(ctx.rows, id, (r) => ({ ...r, assignee: ctx.user })),
          errors: { ...ctx.errors, assign: undefined },
        },
      };
    }
    case 'ROW_ASSIGN':
      return {
        mutation: { kind: 'assign', id: event.id, user: ctx.user, prev: assigneeOf(ctx.rows, event.id), scope: 'row' },
        patch: {
          rows: setRow(ctx.rows, event.id, (r) => ({ ...r, assignee: ctx.user })),
          errors: { ...ctx.errors, row: undefined },
        },
      };
    case 'RENAME': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      const title = ctx.titleInput.trim();
      const prev = ctx.rows.find((r) => r.id === id)?.title ?? ctx.detail.title;
      return {
        mutation: { kind: 'rename', id, title, prev },
        patch: {
          rows: setRow(ctx.rows, id, (r) => ({ ...r, title })),
          detail: ctx.detail.status === 'ok' ? { ...ctx.detail, title } : ctx.detail,
          errors: { ...ctx.errors, rename: undefined },
        },
      };
    }
    case 'DETAIL_CLOSE': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      return {
        mutation: { kind: 'close', id, scope: 'detail' },
        patch: {
          rows: ctx.filter === 'open' ? setRow(ctx.rows, id, (r) => ({ ...r, closing: true })) : ctx.rows,
          errors: { ...ctx.errors, close: undefined },
        },
      };
    }
    case 'ROW_CLOSE': {
      const id = event.id;
      return {
        mutation: { kind: 'close', id, scope: 'row' },
        patch: {
          rows: ctx.filter === 'open' ? setRow(ctx.rows, id, (r) => ({ ...r, closing: true })) : ctx.rows,
          errors: { ...ctx.errors, row: undefined },
        },
      };
    }
    case 'POST': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      const text = ctx.commentInput.trim();
      return {
        mutation: { kind: 'comment', id, key: reqId, author: ctx.user, text },
        patch: {
          pending: [...ctx.pending, { key: reqId, author: ctx.user, text }],
          commentInput: '',
          errors: { ...ctx.errors, post: undefined },
        },
      };
    }
    case 'ADD_LABEL': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      const label = ctx.labelInput.trim();
      return {
        mutation: { kind: 'addLabel', id, label },
        patch: {
          labels: { ...ctx.labels, items: [...ctx.labels.items, label] },
          labelInput: '',
          errors: { ...ctx.errors, label: undefined },
        },
      };
    }
    case 'REMOVE_LABEL': {
      const id = ctx.selectedId;
      if (id === undefined) return undefined;
      const index = ctx.labels.items.indexOf(event.label);
      if (index < 0) return undefined;
      return {
        mutation: { kind: 'removeLabel', id, label: event.label, index },
        patch: {
          labels: { ...ctx.labels, items: ctx.labels.items.filter((l) => l !== event.label) },
          errors: { ...ctx.errors, label: undefined },
        },
      };
    }
    default:
      return undefined;
  }
}

/** What an answered request changes. Detail-level results apply only to the issue still selected. */
function settlePatch(ctx: IssuesContext, ev: SettledEvent): Partial<IssuesContext> {
  const m = ev.mutation;
  const selected = ctx.selectedId === m.id;
  switch (m.kind) {
    case 'assign': {
      if (ev.ok) {
        const assignee = (ev.output as { assignee: string }).assignee;
        return { rows: setRow(ctx.rows, m.id, (r) => ({ ...r, assignee })) };
      }
      const rows = setRow(ctx.rows, m.id, (r) => ({ ...r, assignee: m.prev }));
      if (m.scope === 'row') return { rows, errors: { ...ctx.errors, row: ev.message } };
      return { rows, errors: { ...ctx.errors, assign: selected ? ev.message : ctx.errors.assign } };
    }
    case 'rename': {
      if (ev.ok) return {};
      return {
        rows: setRow(ctx.rows, m.id, (r) => ({ ...r, title: m.prev })),
        detail: selected && ctx.detail.status === 'ok' ? { ...ctx.detail, title: m.prev } : ctx.detail,
        errors: { ...ctx.errors, rename: selected ? ev.message : ctx.errors.rename },
      };
    }
    case 'close': {
      if (ev.ok) return {};
      const rows = setRow(ctx.rows, m.id, (r) => ({ ...r, closing: false }));
      if (m.scope === 'row') return { rows, errors: { ...ctx.errors, row: ev.message } };
      return { rows, errors: { ...ctx.errors, close: selected ? ev.message : ctx.errors.close } };
    }
    case 'comment': {
      const pending = ctx.pending.filter((p) => p.key !== m.key);
      if (!selected) return { pending };
      if (ev.ok) {
        return { pending, comments: { ...ctx.comments, items: [...ctx.comments.items, ev.output as Comment] } };
      }
      return { pending, errors: { ...ctx.errors, post: ev.message } };
    }
    case 'addLabel': {
      if (!selected) return {};
      if (ev.ok) return { labels: { ...ctx.labels, items: ev.output as string[] } };
      return {
        labels: { ...ctx.labels, items: ctx.labels.items.filter((l) => l !== m.label) },
        errors: { ...ctx.errors, label: ev.message },
      };
    }
    case 'removeLabel': {
      if (!selected) return {};
      if (ev.ok) return { labels: { ...ctx.labels, items: ev.output as string[] } };
      const items = ctx.labels.items.includes(m.label)
        ? ctx.labels.items
        : [...ctx.labels.items.slice(0, m.index), m.label, ...ctx.labels.items.slice(m.index)];
      return { labels: { ...ctx.labels, items }, errors: { ...ctx.errors, label: ev.message } };
    }
  }
}

export const issuesMachine = setup({
  types: {
    context: {} as IssuesContext,
    events: {} as IssuesEvent,
    emitted: {} as IssuesEmitted,
  },
  actors: {
    listIssues: fromPromise<Issue[], Filter>(({ input }) => api.fetchIssues(input)),
    loadDetail: fromPromise<IssueDetail | null, number>(({ input }) => api.fetchIssue(input)),
    loadComments: fromPromise<Comment[], number>(({ input }) => api.fetchComments(input)),
    loadLabels: fromPromise<string[], number>(({ input }) => api.fetchLabels(input)),
    searchHelp: fromPromise<Hit[], string>(({ input }) => api.search(input)),
    mutation: mutationMachine,
  },
  guards: {
    hasSelection: ({ context }) => context.selectedId !== undefined,
    canRename: ({ context }) => context.selectedId !== undefined && context.titleInput.trim() !== '',
    canPost: ({ context }) => context.selectedId !== undefined && context.commentInput.trim() !== '',
    canAddLabel: ({ context }) => {
      const label = context.labelInput.trim();
      return context.selectedId !== undefined && label !== '' && !context.labels.items.includes(label);
    },
    canRemoveLabel: ({ context, event }) =>
      event.type === 'REMOVE_LABEL' && context.selectedId !== undefined && context.labels.items.includes(event.label),
    differentFilter: ({ context, event }) => event.type === 'FILTER' && event.filter !== context.filter,
    detailOk: ({ context }) => context.detail.status === 'ok',
  },
  actions: {
    startMutation: assign(({ context, event, spawn }) => {
      const reqId = context.reqSeq + 1;
      const planned = planMutation(context, event, reqId);
      if (!planned) return {};
      spawn('mutation', { id: `req-${reqId}`, input: { reqId, mutation: planned.mutation } });
      return { ...planned.patch, reqSeq: reqId };
    }),
    settle: assign(({ context, event }) => (event.type === 'SETTLED' ? settlePatch(context, event) : {})),
    selectIssue: assign(({ context, event }) =>
      event.type === 'SELECT'
        ? {
            selectedId: event.id,
            detail: { status: 'loading' as const, title: '', body: '' },
            comments: { status: 'loading' as const, items: [] },
            pending: [],
            labels: { status: 'loading' as const, items: [] },
            related: { status: 'idle' as const, hits: [] },
            titleInput: '',
            errors: {
              ...context.errors,
              assign: undefined,
              rename: undefined,
              close: undefined,
              post: undefined,
              label: undefined,
            },
          }
        : {},
    ),
    reportCount: emit(({ context }) => ({
      type: 'openCount' as const,
      count:
        context.filter === 'open' && context.list.status === 'ok'
          ? context.rows.filter((r) => !r.closing).length
          : undefined,
    })),
  },
}).createMachine({
  id: 'issues',
  type: 'parallel',
  context: {
    user: 'guest',
    filter: 'open',
    list: { status: 'loading' },
    rows: [],
    selectedId: undefined,
    detail: { status: 'loading', title: '', body: '' },
    comments: { status: 'loading', items: [] },
    pending: [],
    labels: { status: 'loading', items: [] },
    related: { status: 'idle', hits: [] },
    titleInput: '',
    commentInput: '',
    labelInput: '',
    errors: {},
    reqSeq: 0,
  },
  on: {
    SET_USER: { actions: assign({ user: ({ event }) => event.value }) },
    TYPE_TITLE: { actions: assign({ titleInput: ({ event }) => event.value }) },
    TYPE_COMMENT: { actions: assign({ commentInput: ({ event }) => event.value }) },
    TYPE_LABEL: { actions: assign({ labelInput: ({ event }) => event.value }) },
    DETAIL_ASSIGN: { guard: 'hasSelection', actions: 'startMutation' },
    ROW_ASSIGN: { actions: 'startMutation' },
    RENAME: { guard: 'canRename', actions: 'startMutation' },
    DETAIL_CLOSE: { guard: 'hasSelection', actions: ['startMutation', 'reportCount'] },
    ROW_CLOSE: { actions: ['startMutation', 'reportCount'] },
    POST: { guard: 'canPost', actions: 'startMutation' },
    ADD_LABEL: { guard: 'canAddLabel', actions: 'startMutation' },
    REMOVE_LABEL: { guard: 'canRemoveLabel', actions: 'startMutation' },
    SETTLED: { actions: ['settle', 'reportCount'] },
    RELATED_HIT: {
      actions: emit(({ context, event }) => ({
        type: 'openHelp' as const,
        query: context.detail.title,
        id: event.id,
      })),
    },
  },
  states: {
    list: {
      initial: 'loading',
      on: {
        FILTER: {
          guard: 'differentFilter',
          target: '.switching',
          actions: assign({ filter: ({ event }) => event.filter }),
        },
      },
      states: {
        switching: {
          always: { target: 'loading' },
        },
        loading: {
          entry: assign({ list: () => ({ status: 'loading' as const }) }),
          invoke: {
            src: 'listIssues',
            input: ({ context }) => context.filter,
            onDone: {
              target: 'loaded',
              actions: [
                assign({
                  list: () => ({ status: 'ok' as const }),
                  rows: ({ event }) =>
                    event.output.map((i) => ({ id: i.id, title: i.title, assignee: i.assignee, closing: false })),
                }),
                'reportCount',
              ],
            },
            onError: {
              target: 'failed',
              actions: assign({
                list: ({ event }) => ({ status: 'failed' as const, message: errorMessage(event.error) }),
              }),
            },
          },
        },
        loaded: {},
        failed: {},
      },
    },
    selection: {
      initial: 'none',
      states: {
        none: {
          on: { SELECT: { target: 'selecting', actions: 'selectIssue' } },
        },
        selecting: {
          always: { target: 'selected' },
        },
        selected: {
          type: 'parallel',
          on: { SELECT: { target: 'selecting', actions: 'selectIssue' } },
          states: {
            detail: {
              initial: 'loading',
              on: {
                RETRY_DETAIL: {
                  target: '.retrying',
                  actions: assign({ detail: () => ({ status: 'loading' as const, title: '', body: '' }) }),
                },
              },
              states: {
                retrying: { always: { target: 'loading' } },
                loading: {
                  invoke: {
                    src: 'loadDetail',
                    input: ({ context }) => context.selectedId as number,
                    onDone: {
                      target: 'settled',
                      actions: assign({ detail: ({ event }) => detailFromAnswer(event.output) }),
                    },
                    onError: {
                      target: 'settled',
                      actions: assign({
                        detail: ({ event }) => ({
                          status: 'failed' as const,
                          title: '',
                          body: '',
                          message: errorMessage(event.error),
                        }),
                      }),
                    },
                  },
                },
                settled: {},
              },
            },
            comments: {
              initial: 'loading',
              states: {
                loading: {
                  invoke: {
                    src: 'loadComments',
                    input: ({ context }) => context.selectedId as number,
                    onDone: {
                      target: 'settled',
                      actions: assign({
                        comments: ({ event }) => ({ status: 'ok' as const, items: event.output }),
                      }),
                    },
                    onError: {
                      target: 'settled',
                      actions: assign({
                        comments: ({ context, event }) => ({
                          status: 'failed' as const,
                          items: context.comments.items,
                          message: errorMessage(event.error),
                        }),
                      }),
                    },
                  },
                },
                settled: {},
              },
            },
            labels: {
              initial: 'loading',
              states: {
                loading: {
                  invoke: {
                    src: 'loadLabels',
                    input: ({ context }) => context.selectedId as number,
                    onDone: {
                      target: 'settled',
                      actions: assign({
                        labels: ({ event }) => ({ status: 'ok' as const, items: event.output }),
                      }),
                    },
                    onError: {
                      target: 'settled',
                      actions: assign({
                        labels: ({ context, event }) => ({
                          status: 'failed' as const,
                          items: context.labels.items,
                          message: errorMessage(event.error),
                        }),
                      }),
                    },
                  },
                },
                settled: {},
              },
            },
            related: {
              initial: 'idle',
              on: {
                RETRY_DETAIL: { target: '.idle' },
              },
              states: {
                idle: {
                  always: { guard: 'detailOk', target: 'searching' },
                },
                searching: {
                  entry: assign({ related: () => ({ status: 'loading' as const, hits: [] }) }),
                  invoke: {
                    src: 'searchHelp',
                    input: ({ context }) => context.detail.title,
                    onDone: {
                      target: 'answered',
                      actions: assign({
                        related: ({ event }) => ({ status: 'ok' as const, hits: event.output.slice(0, 3) }),
                      }),
                    },
                    onError: {
                      target: 'answered',
                      actions: assign({
                        related: ({ event }) => ({
                          status: 'failed' as const,
                          hits: [],
                          message: errorMessage(event.error),
                        }),
                      }),
                    },
                  },
                },
                answered: {},
              },
            },
          },
        },
      },
    },
  },
});
