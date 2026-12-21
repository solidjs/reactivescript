import { assertEvent, assign, enqueueActions, fromPromise, setup } from "xstate";
import * as api from "../api.js";
import type { Card, Column } from "../api.js";
import { settledOf, without, type Outcome } from "../util.js";
import { checklistMachine } from "./checklist.js";
import {
  COLUMNS,
  applyMove,
  canMove,
  insertAt,
  locate,
  planMove,
  takeAt,
  toCardView,
  updateCard,
  updateColumn,
  type CardView,
  type Columns,
  type Dir,
  type Place,
} from "./model.js";

/** What a server request in flight was for, so its answer can be applied (or undone). */
type Op =
  | { kind: "fetch"; column: Column; request: number; background: boolean; seqAt: number }
  | { kind: "move"; cardId: number; from: Place }
  | { kind: "add"; key: string }
  | { kind: "rename"; cardId: number; prevTitle: string }
  | { kind: "archive"; cardId: number; card: CardView; from: Place };

export type BoardContext = {
  columns: Columns;
  ops: Record<string, Op>;
  seq: number;
  selectedId?: number;
  moveError?: string;
  addError?: string;
  renameError?: string;
  archiveError?: string;
};

export type BoardEvent =
  | { type: "SELECT"; cardId: number }
  | { type: "MOVE"; cardId: number; dir: Dir }
  | { type: "ADD"; title: string }
  | { type: "RENAME"; title: string }
  | { type: "ARCHIVE" }
  | { type: "RETRY"; column: Column }
  | { type: "REFRESH" }
  | { type: "COUNTS"; cardId: number; done: number; total: number }
  | { type: "CHECK_SELECTION" }
  | { type: `xstate.done.actor.${string}`; actorId: string; output: unknown }
  | { type: `xstate.error.actor.${string}`; actorId: string; error: unknown };

const opId = (context: BoardContext) => `op${context.seq}`;
const hasWrites = (ops: Record<string, Op>) => Object.values(ops).some((op) => op.kind !== "fetch");

const initialColumns: Columns = {
  todo: { status: "loading", cards: [], request: 0 },
  doing: { status: "loading", cards: [], request: 0 },
  done: { status: "loading", cards: [], request: 0 },
};

/** Applies the answer to a server request. Declines undo the optimistic change; accepts keep it. */
function settleBoard(context: BoardContext, actorId: string, outcome: Outcome): Partial<BoardContext> {
  const op = context.ops[actorId];
  if (!op) return {};
  const ops = without(context.ops, actorId);
  switch (op.kind) {
    case "fetch": {
      if (op.request !== context.columns[op.column].request) return { ops };
      if (outcome.ok) {
        // A background answer is trusted only if no write of ours started after it was asked for, and none is still
        // in the air: otherwise it may predate our own change and would move that card back on screen.
        if (op.background && (context.seq !== op.seqAt || hasWrites(ops))) return { ops };
        const cards = (outcome.value as Card[]).map(toCardView);
        return { ops, columns: updateColumn(context.columns, op.column, { status: "loaded", cards, error: undefined }) };
      }
      if (op.background) return { ops };
      return { ops, columns: updateColumn(context.columns, op.column, { status: "error", error: outcome.message }) };
    }
    case "move": {
      if (outcome.ok) return { ops };
      const here = locate(context.columns, op.cardId);
      if (!here) return { ops, moveError: `move error: ${outcome.message}` };
      const { columns, card } = takeAt(context.columns, here);
      return { ops, columns: insertAt(columns, op.from, card), moveError: `move error: ${outcome.message}` };
    }
    case "add": {
      if (outcome.ok) {
        const saved = outcome.value as { id: number };
        const cards = context.columns.todo.cards.map((c) => (c.key === op.key ? { ...c, id: saved.id } : c));
        return { ops, columns: updateColumn(context.columns, "todo", { cards }) };
      }
      const cards = context.columns.todo.cards.filter((c) => c.key !== op.key);
      return { ops, columns: updateColumn(context.columns, "todo", { cards }), addError: `add error: ${outcome.message}` };
    }
    case "rename": {
      if (outcome.ok) return { ops };
      return {
        ops,
        columns: updateCard(context.columns, op.cardId, { title: op.prevTitle }),
        renameError: context.selectedId === op.cardId ? `rename error: ${outcome.message}` : context.renameError,
      };
    }
    case "archive": {
      if (outcome.ok) return { ops };
      const columns = locate(context.columns, op.cardId) ? context.columns : insertAt(context.columns, op.from, op.card);
      return { ops, columns, archiveError: `archive error: ${outcome.message}` };
    }
  }
}

const selectable = ({ context, event }: { context: BoardContext; event: { cardId: number } }) =>
  locate(context.columns, event.cardId) !== undefined;

/**
 * Plans fetches of the given columns, one after another, so each gets a fresh request number and op id.
 * A background fetch (on refresh) keeps the cards on screen until its answer lands.
 */
function planFetches(
  context: BoardContext,
  columns: Column[],
  background: boolean,
): { id: string; column: Column; patch: Partial<BoardContext> }[] {
  let state = context;
  const plans: { id: string; column: Column; patch: Partial<BoardContext> }[] = [];
  for (const column of columns) {
    const request = state.columns[column].request + 1;
    const id = `fetch:${column}:${request}`;
    const patch: Partial<BoardContext> = {
      columns: updateColumn(state.columns, column, {
        request,
        status: background ? state.columns[column].status : "loading",
        error: undefined,
      }),
      ops: { ...state.ops, [id]: { kind: "fetch", column, request, background, seqAt: state.seq } },
    };
    state = { ...state, ...patch };
    plans.push({ id, column, patch });
  }
  return plans;
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchCards: fromPromise<Card[], { column: Column }>(({ input }) => api.fetchCards(input.column)),
    moveCard: fromPromise<unknown, { cardId: number; column: Column; index: number }>(({ input }) =>
      api.moveCard(input.cardId, input.column, input.index),
    ),
    renameCard: fromPromise<unknown, { cardId: number; title: string }>(({ input }) =>
      api.renameCard(input.cardId, input.title),
    ),
    addCard: fromPromise<{ id: number; title: string }, { column: Column; title: string }>(({ input }) =>
      api.addCard(input.column, input.title),
    ),
    archiveCard: fromPromise<unknown, { cardId: number }>(({ input }) => api.archiveCard(input.cardId)),
    checklist: checklistMachine,
  },
}).createMachine({
  id: "board",
  context: { columns: initialColumns, ops: {}, seq: 0 },
  entry: enqueueActions(({ context, enqueue }) => {
    for (const { id, column, patch } of planFetches(context, [...COLUMNS], false)) {
      enqueue.spawnChild("fetchCards", { id, input: { column } });
      enqueue.assign(patch);
    }
  }),
  initial: "none",
  on: {
    MOVE: {
      guard: ({ context, event }) => {
        const plan = planMove(context.columns, event.cardId, event.dir);
        return plan !== undefined && canMove(context.columns, plan);
      },
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "MOVE");
        const plan = planMove(context.columns, event.cardId, event.dir);
        if (!plan) return;
        const id = opId(context);
        enqueue.spawnChild("moveCard", {
          id,
          input: { cardId: event.cardId, column: plan.to.column, index: plan.to.index },
        });
        enqueue.assign({
          columns: applyMove(context.columns, plan),
          ops: { ...context.ops, [id]: { kind: "move", cardId: event.cardId, from: plan.from } },
          seq: context.seq + 1,
          moveError: undefined,
        });
      }),
    },
    ADD: {
      guard: ({ context, event }) => context.columns.todo.status === "loaded" && event.title.trim() !== "",
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "ADD");
        const title = event.title.trim();
        const id = opId(context);
        const key = `new${context.seq}`;
        enqueue.spawnChild("addCard", { id, input: { column: "todo", title } });
        const card: CardView = { key, title, done: 0, total: 0 };
        enqueue.assign({
          columns: updateColumn(context.columns, "todo", { cards: [...context.columns.todo.cards, card] }),
          ops: { ...context.ops, [id]: { kind: "add", key } },
          seq: context.seq + 1,
          addError: undefined,
        });
      }),
    },
    RENAME: {
      guard: ({ context, event }) =>
        context.selectedId !== undefined &&
        event.title.trim() !== "" &&
        locate(context.columns, context.selectedId) !== undefined,
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "RENAME");
        const cardId = context.selectedId;
        const here = cardId === undefined ? undefined : locate(context.columns, cardId);
        if (cardId === undefined || !here) return;
        const title = event.title.trim();
        const id = opId(context);
        enqueue.spawnChild("renameCard", { id, input: { cardId, title } });
        enqueue.assign({
          columns: updateCard(context.columns, cardId, { title }),
          ops: { ...context.ops, [id]: { kind: "rename", cardId, prevTitle: here.card.title } },
          seq: context.seq + 1,
          renameError: undefined,
        });
      }),
    },
    RETRY: {
      guard: ({ context, event }) => context.columns[event.column].status === "error",
      actions: enqueueActions(({ context, event, enqueue }) => {
        assertEvent(event, "RETRY");
        for (const { id, column, patch } of planFetches(context, [event.column], false)) {
          enqueue.spawnChild("fetchCards", { id, input: { column } });
          enqueue.assign(patch);
        }
      }),
    },
    REFRESH: {
      // Another person may have changed the board: re-read it, but only when no write of ours is in the air.
      guard: ({ context }) =>
        Object.keys(context.ops).length === 0 && COLUMNS.every((c) => context.columns[c].status !== "loading"),
      actions: enqueueActions(({ context, enqueue }) => {
        for (const { id, column, patch } of planFetches(context, [...COLUMNS], true)) {
          enqueue.spawnChild("fetchCards", { id, input: { column } });
          enqueue.assign(patch);
        }
      }),
    },
    COUNTS: {
      actions: assign(({ context, event }) => ({
        columns: updateCard(context.columns, event.cardId, { done: event.done, total: event.total }),
      })),
    },
    "xstate.done.actor.*": { actions: enqueueActions(({ context, event, enqueue }) => {
          const { actorId, outcome } = settledOf(event);
          enqueue.assign(settleBoard(context, actorId, outcome));
          enqueue.raise({ type: "CHECK_SELECTION" });
        }) },
    "xstate.error.actor.*": { actions: enqueueActions(({ context, event, enqueue }) => {
          const { actorId, outcome } = settledOf(event);
          enqueue.assign(settleBoard(context, actorId, outcome));
          enqueue.raise({ type: "CHECK_SELECTION" });
        }) },
  },
  states: {
    none: {
      on: {
        SELECT: {
          guard: selectable,
          target: "selected",
          actions: assign({
            selectedId: ({ event }) => event.cardId,
            renameError: undefined,
          }),
        },
      },
    },
    selected: {
      invoke: {
        id: "checklist",
        src: "checklist",
        input: ({ context }) => ({ cardId: context.selectedId ?? 0 }),
      },
      on: {
        SELECT: {
          guard: selectable,
          target: "selected",
          reenter: true,
          actions: assign({
            selectedId: ({ event }) => event.cardId,
            renameError: undefined,
          }),
        },
        ARCHIVE: {
          target: "none",
          guard: ({ context }) =>
            context.selectedId !== undefined && locate(context.columns, context.selectedId) !== undefined,
          actions: enqueueActions(({ context, enqueue }) => {
            const cardId = context.selectedId;
            const here = cardId === undefined ? undefined : locate(context.columns, cardId);
            if (cardId === undefined || !here) return;
            const id = opId(context);
            enqueue.spawnChild("archiveCard", { id, input: { cardId } });
            enqueue.assign({
              columns: takeAt(context.columns, here).columns,
              ops: { ...context.ops, [id]: { kind: "archive", cardId, card: here.card, from: { column: here.column, index: here.index } } },
              seq: context.seq + 1,
              selectedId: undefined,
              archiveError: undefined,
            });
          }),
        },
        CHECK_SELECTION: {
          guard: ({ context }) => context.selectedId !== undefined && !locate(context.columns, context.selectedId),
          target: "none",
          actions: assign({ selectedId: undefined }),
        },
      },
    },
  },
});
