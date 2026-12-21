import { assign, fromPromise, setup } from 'xstate';
import * as api from '../api.js';
import type { Comment, Hit, Issue, IssueDetail } from '../api.js';
import { errorText } from './errors.js';

export type Filter = 'open' | 'closed';
export type CommentRow = Comment & { sending?: true };
export type ErrorKey = 'detail' | 'related' | 'comments' | 'labels' | 'assign' | 'rename' | 'close' | 'post' | 'label';
export type Errors = Partial<Record<ErrorKey, string>>;

/** A row taken off the open list, kept so a declined close can put it back where it was. */
type Removal = { id: number; index: number; issue?: Issue };

/** The request each in-flight operation was started with, plus what it needs to undo itself. */
type Ops = {
  assign?: { id: number; user: string; prev: string | null };
  rowAssign?: { id: number; user: string; prev: string | null };
  rename?: { id: number; title: string; prevDetailTitle: string; prevRowTitle?: string };
  close?: Removal;
  rowClose?: Removal;
  post?: { id: number; author: string; text: string; row: CommentRow };
  addLabel?: { id: number; label: string };
  removeLabel?: { id: number; label: string; index: number };
};

export type Ctx = {
  user: string;
  filter: Filter;
  listError: string | undefined;
  issues: Issue[];
  selectedId: number | undefined;
  detail: IssueDetail | undefined;
  related: Hit[];
  comments: CommentRow[];
  labels: string[];
  titleDraft: string;
  commentDraft: string;
  labelDraft: string;
  errors: Errors;
  rowError: string | undefined;
  ops: Ops;
};

export type IssueEvent =
  | { type: 'SET_USER'; value: string }
  | { type: 'SET_FILTER'; filter: Filter }
  | { type: 'SELECT'; id: number }
  | { type: 'RETRY' }
  | { type: 'SET_TITLE'; value: string }
  | { type: 'ASSIGN' }
  | { type: 'RENAME' }
  | { type: 'CLOSE' }
  | { type: 'SET_COMMENT'; value: string }
  | { type: 'POST' }
  | { type: 'SET_LABEL'; value: string }
  | { type: 'ADD_LABEL' }
  | { type: 'REMOVE_LABEL'; label: string }
  | { type: 'ROW_ASSIGN'; id: number }
  | { type: 'ROW_CLOSE'; id: number };

const op = <K extends keyof Ops>(c: Ctx, key: K) => c.ops[key] as NonNullable<Ops[K]>;
const selectedOf = (c: Ctx) => c.selectedId as number;

const setAssignee = (issues: Issue[], id: number, assignee: string | null) =>
  issues.map((i) => (i.id === id ? { ...i, assignee } : i));

/** Takes the row off the open list (only the open list has rows to close). */
function takeRow(c: Ctx, id: number): { issues: Issue[]; removed: Removal } {
  const index = c.issues.findIndex((i) => i.id === id);
  if (c.filter !== 'open' || index < 0) return { issues: c.issues, removed: { id, index: -1 } };
  return { issues: c.issues.filter((i) => i.id !== id), removed: { id, index, issue: c.issues[index] } };
}

/** Puts a row taken by `takeRow` back where it was. */
function putRow(c: Ctx, r: Removal): Issue[] {
  if (c.filter !== 'open' || !r.issue || c.issues.some((i) => i.id === r.id)) return c.issues;
  const at = Math.min(r.index, c.issues.length);
  return [...c.issues.slice(0, at), r.issue, ...c.issues.slice(at)];
}

function putLabel(labels: string[], label: string, index: number): string[] {
  if (labels.includes(label)) return labels;
  const at = Math.min(Math.max(index, 0), labels.length);
  return [...labels.slice(0, at), label, ...labels.slice(at)];
}

function dropLastLabel(labels: string[], label: string): string[] {
  const i = labels.lastIndexOf(label);
  return i < 0 ? labels : labels.filter((_, k) => k !== i);
}

/**
 * One issue's tracker. Each server request is an invoked promise in its own region, so a request's
 * answer only lands while that request is still in flight. Selecting another issue re-enters `selected`,
 * which stops every request for the old one and resets its state.
 */
/** What selecting an issue resets: its detail, comments, labels, related help, drafts and errors. */
const selectionReset: Partial<Ctx> = {
  detail: undefined,
  related: [],
  comments: [],
  labels: [],
  titleDraft: '',
  commentDraft: '',
  labelDraft: '',
  errors: {},
};

export const issuesMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as IssueEvent,
  },
  actors: {
    fetchIssues: fromPromise<Issue[], { filter: Filter }>(({ input }) => api.fetchIssues(input.filter)),
    fetchIssue: fromPromise<IssueDetail | null, { id: number }>(({ input }) => api.fetchIssue(input.id)),
    runSearch: fromPromise<Hit[], { query: string }>(({ input }) => api.search(input.query)),
    fetchComments: fromPromise<Comment[], { id: number }>(({ input }) => api.fetchComments(input.id)),
    fetchLabels: fromPromise<string[], { id: number }>(({ input }) => api.fetchLabels(input.id)),
    assignIssue: fromPromise<unknown, { id: number; user: string }>(({ input }) =>
      api.assign(input.id, input.user),
    ),
    renameIssue: fromPromise<unknown, { id: number; title: string }>(({ input }) =>
      api.renameIssue(input.id, input.title),
    ),
    closeIssue: fromPromise<unknown, { id: number }>(({ input }) => api.closeIssue(input.id)),
    postComment: fromPromise<Comment, { id: number; author: string; text: string }>(({ input }) =>
      api.addComment(input.id, input.author, input.text),
    ),
    addLabel: fromPromise<string[], { id: number; label: string }>(({ input }) =>
      api.addLabel(input.id, input.label),
    ),
    removeLabel: fromPromise<string[], { id: number; label: string }>(({ input }) =>
      api.removeLabel(input.id, input.label),
    ),
  },
}).createMachine({
  id: 'issues',
  type: 'parallel',
  context: {
    user: 'guest',
    filter: 'open',
    listError: undefined,
    issues: [],
    selectedId: undefined,
    detail: undefined,
    related: [],
    comments: [],
    labels: [],
    titleDraft: '',
    commentDraft: '',
    labelDraft: '',
    errors: {},
    rowError: undefined,
    ops: {},
  },
  on: {
    SET_USER: { actions: assign({ user: ({ event }) => event.value }) },
    SET_TITLE: { actions: assign({ titleDraft: ({ event }) => event.value }) },
    SET_COMMENT: { actions: assign({ commentDraft: ({ event }) => event.value }) },
    SET_LABEL: { actions: assign({ labelDraft: ({ event }) => event.value }) },
  },
  states: {
    list: {
      initial: 'loading',
      on: {
        SET_FILTER: {
          target: '.loading',
          reenter: true,
          guard: ({ context, event }) => event.filter !== context.filter || context.listError !== undefined,
          actions: assign({
            filter: ({ event }) => event.filter,
            issues: [],
            listError: undefined,
          }),
        },
      },
      states: {
        loading: {
          invoke: {
            src: 'fetchIssues',
            input: ({ context }) => ({ filter: context.filter }),
            onDone: {
              target: 'ready',
              actions: assign({ issues: ({ event }) => event.output, listError: undefined }),
            },
            onError: {
              target: 'failed',
              actions: assign({ issues: [], listError: ({ event }) => errorText(event.error) }),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },

    rowAssign: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            ROW_ASSIGN: {
              target: 'pending',
              guard: ({ context }) => context.user.trim() !== '',
              actions: assign(({ context, event }) => {
                const prev = context.issues.find((i) => i.id === event.id)?.assignee ?? null;
                return {
                  rowError: undefined,
                  issues: setAssignee(context.issues, event.id, context.user),
                  ops: { ...context.ops, rowAssign: { id: event.id, user: context.user, prev } },
                };
              }),
            },
          },
        },
        pending: {
          invoke: {
            src: 'assignIssue',
            input: ({ context }) => op(context, 'rowAssign'),
            onDone: { target: 'idle' },
            onError: {
              target: 'idle',
              actions: assign(({ context, event }) => {
                const p = op(context, 'rowAssign');
                return {
                  rowError: errorText(event.error),
                  issues: setAssignee(context.issues, p.id, p.prev),
                };
              }),
            },
          },
        },
      },
    },

    rowClose: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            ROW_CLOSE: {
              target: 'pending',
              actions: assign(({ context, event }) => {
                const taken = takeRow(context, event.id);
                return {
                  rowError: undefined,
                  issues: taken.issues,
                  ops: { ...context.ops, rowClose: taken.removed },
                };
              }),
            },
          },
        },
        pending: {
          invoke: {
            src: 'closeIssue',
            input: ({ context }) => op(context, 'rowClose'),
            onDone: { target: 'idle' },
            onError: {
              target: 'idle',
              actions: assign(({ context, event }) => ({
                rowError: errorText(event.error),
                issues: putRow(context, op(context, 'rowClose')),
              })),
            },
          },
        },
      },
    },

    selection: {
      initial: 'none',
      states: {
        none: {
          on: {
            SELECT: {
              target: 'selected',
              actions: assign({ ...selectionReset, selectedId: ({ event }) => event.id }),
            },
          },
        },
        selected: {
          type: 'parallel',
          on: {
            SELECT: {
              target: 'selected',
              reenter: true,
              guard: ({ context, event }) => event.id !== context.selectedId,
              actions: assign({ ...selectionReset, selectedId: ({ event }) => event.id }),
            },
          },
          states: {
            detail: {
              initial: 'loading',
              on: {
                RETRY: {
                  target: '.loading',
                  reenter: true,
                  actions: assign({
                    errors: ({ context }) => ({ ...context.errors, detail: undefined, related: undefined }),
                  }),
                },
              },
              states: {
                loading: {
                  invoke: {
                    src: 'fetchIssue',
                    input: ({ context }) => ({ id: selectedOf(context) }),
                    onDone: [
                      { guard: ({ event }) => event.output === null, target: 'missing' },
                      {
                        target: 'loaded',
                        actions: assign({ detail: ({ event }) => event.output ?? undefined }),
                      },
                    ],
                    onError: {
                      target: 'failed',
                      actions: assign({
                        errors: ({ context, event }) => ({ ...context.errors, detail: errorText(event.error) }),
                      }),
                    },
                  },
                },
                loaded: {
                  initial: 'searching',
                  states: {
                    searching: {
                      invoke: {
                        src: 'runSearch',
                        input: ({ context }) => ({ query: context.detail?.title ?? '' }),
                        onDone: {
                          target: 'found',
                          actions: assign({ related: ({ event }) => event.output.slice(0, 3) }),
                        },
                        onError: {
                          target: 'failed',
                          actions: assign({
                            errors: ({ context, event }) => ({ ...context.errors, related: errorText(event.error) }),
                          }),
                        },
                      },
                    },
                    found: {},
                    failed: {},
                  },
                },
                missing: {},
                failed: {},
              },
            },

            commentsLoad: {
              initial: 'loading',
              states: {
                loading: {
                  invoke: {
                    src: 'fetchComments',
                    input: ({ context }) => ({ id: selectedOf(context) }),
                    onDone: { target: 'loaded', actions: assign({ comments: ({ event }) => event.output }) },
                    onError: {
                      target: 'failed',
                      actions: assign({
                        errors: ({ context, event }) => ({ ...context.errors, comments: errorText(event.error) }),
                      }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },

            labelsLoad: {
              initial: 'loading',
              states: {
                loading: {
                  invoke: {
                    src: 'fetchLabels',
                    input: ({ context }) => ({ id: selectedOf(context) }),
                    onDone: { target: 'loaded', actions: assign({ labels: ({ event }) => event.output }) },
                    onError: {
                      target: 'failed',
                      actions: assign({
                        errors: ({ context, event }) => ({ ...context.errors, labels: errorText(event.error) }),
                      }),
                    },
                  },
                },
                loaded: {},
                failed: {},
              },
            },

            posting: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    POST: {
                      target: 'pending',
                      guard: ({ context }) => context.commentDraft.trim() !== '',
                      actions: assign(({ context }) => {
                        const text = context.commentDraft.trim();
                        const row: CommentRow = { author: context.user, text, sending: true };
                        return {
                          errors: { ...context.errors, post: undefined },
                          comments: [...context.comments, row],
                          commentDraft: '',
                          ops: {
                            ...context.ops,
                            post: { id: selectedOf(context), author: context.user, text, row },
                          },
                        };
                      }),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'postComment',
                    input: ({ context }) => op(context, 'post'),
                    onDone: {
                      target: 'idle',
                      actions: assign({
                        comments: ({ context, event }) =>
                          context.comments.map((c) =>
                            c === op(context, 'post').row ? { author: event.output.author, text: event.output.text } : c,
                          ),
                      }),
                    },
                    onError: {
                      target: 'idle',
                      actions: assign({
                        comments: ({ context }) => context.comments.filter((c) => c !== op(context, 'post').row),
                        errors: ({ context, event }) => ({ ...context.errors, post: errorText(event.error) }),
                      }),
                    },
                  },
                },
              },
            },

            assignment: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    ASSIGN: {
                      target: 'pending',
                      guard: ({ context }) => context.user.trim() !== '',
                      actions: assign(({ context }) => {
                        const id = selectedOf(context);
                        const prev = context.issues.find((i) => i.id === id)?.assignee ?? null;
                        return {
                          errors: { ...context.errors, assign: undefined },
                          issues: setAssignee(context.issues, id, context.user),
                          ops: { ...context.ops, assign: { id, user: context.user, prev } },
                        };
                      }),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'assignIssue',
                    input: ({ context }) => op(context, 'assign'),
                    onDone: { target: 'idle' },
                    onError: {
                      target: 'idle',
                      actions: assign(({ context, event }) => {
                        const p = op(context, 'assign');
                        return {
                          errors: { ...context.errors, assign: errorText(event.error) },
                          issues: setAssignee(context.issues, p.id, p.prev),
                        };
                      }),
                    },
                  },
                },
              },
            },

            rename: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    RENAME: {
                      target: 'pending',
                      guard: ({ context }) => context.titleDraft.trim() !== '' && context.detail !== undefined,
                      actions: assign(({ context }) => {
                        const id = selectedOf(context);
                        const title = context.titleDraft.trim();
                        const detail = context.detail as IssueDetail;
                        const prevRowTitle = context.issues.find((i) => i.id === id)?.title;
                        return {
                          errors: { ...context.errors, rename: undefined },
                          detail: { ...detail, title },
                          issues: context.issues.map((i) => (i.id === id ? { ...i, title } : i)),
                          ops: {
                            ...context.ops,
                            rename: { id, title, prevDetailTitle: detail.title, prevRowTitle },
                          },
                        };
                      }),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'renameIssue',
                    input: ({ context }) => op(context, 'rename'),
                    onDone: { target: 'idle' },
                    onError: {
                      target: 'idle',
                      actions: assign(({ context, event }) => {
                        const p = op(context, 'rename');
                        const prevRowTitle = p.prevRowTitle;
                        return {
                          errors: { ...context.errors, rename: errorText(event.error) },
                          detail:
                            context.detail && context.detail.id === p.id
                              ? { ...context.detail, title: p.prevDetailTitle }
                              : context.detail,
                          issues:
                            prevRowTitle === undefined
                              ? context.issues
                              : context.issues.map((i) => (i.id === p.id ? { ...i, title: prevRowTitle } : i)),
                        };
                      }),
                    },
                  },
                },
              },
            },

            closing: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    CLOSE: {
                      target: 'pending',
                      actions: assign(({ context }) => {
                        const taken = takeRow(context, selectedOf(context));
                        return {
                          errors: { ...context.errors, close: undefined },
                          issues: taken.issues,
                          ops: { ...context.ops, close: taken.removed },
                        };
                      }),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'closeIssue',
                    input: ({ context }) => op(context, 'close'),
                    onDone: { target: 'idle' },
                    onError: {
                      target: 'idle',
                      actions: assign(({ context, event }) => ({
                        errors: { ...context.errors, close: errorText(event.error) },
                        issues: putRow(context, op(context, 'close')),
                      })),
                    },
                  },
                },
              },
            },

            addLabel: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    ADD_LABEL: {
                      target: 'pending',
                      guard: ({ context }) => {
                        const label = context.labelDraft.trim();
                        return label !== '' && !context.labels.includes(label);
                      },
                      actions: assign(({ context }) => {
                        const label = context.labelDraft.trim();
                        return {
                          errors: { ...context.errors, label: undefined },
                          labels: [...context.labels, label],
                          labelDraft: '',
                          ops: { ...context.ops, addLabel: { id: selectedOf(context), label } },
                        };
                      }),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'addLabel',
                    input: ({ context }) => op(context, 'addLabel'),
                    onDone: {
                      target: 'idle',
                      actions: assign({
                        labels: ({ event }) => event.output,
                        errors: ({ context }) => ({ ...context.errors, label: undefined }),
                      }),
                    },
                    onError: {
                      target: 'idle',
                      actions: assign({
                        labels: ({ context }) => dropLastLabel(context.labels, op(context, 'addLabel').label),
                        errors: ({ context, event }) => ({ ...context.errors, label: errorText(event.error) }),
                      }),
                    },
                  },
                },
              },
            },

            removeLabel: {
              initial: 'idle',
              states: {
                idle: {
                  on: {
                    REMOVE_LABEL: {
                      target: 'pending',
                      guard: ({ context, event }) => context.labels.includes(event.label),
                      actions: assign(({ context, event }) => ({
                        errors: { ...context.errors, label: undefined },
                        labels: context.labels.filter((l) => l !== event.label),
                        ops: {
                          ...context.ops,
                          removeLabel: {
                            id: selectedOf(context),
                            label: event.label,
                            index: context.labels.indexOf(event.label),
                          },
                        },
                      })),
                    },
                  },
                },
                pending: {
                  invoke: {
                    src: 'removeLabel',
                    input: ({ context }) => op(context, 'removeLabel'),
                    onDone: {
                      target: 'idle',
                      actions: assign({
                        labels: ({ event }) => event.output,
                        errors: ({ context }) => ({ ...context.errors, label: undefined }),
                      }),
                    },
                    onError: {
                      target: 'idle',
                      actions: assign({
                        labels: ({ context }) => {
                          const p = op(context, 'removeLabel');
                          return putLabel(context.labels, p.label, p.index);
                        },
                        errors: ({ context, event }) => ({ ...context.errors, label: errorText(event.error) }),
                      }),
                    },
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
