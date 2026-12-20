import { assign, fromPromise, raise, setup } from "xstate";
import { fetchCards, fetchChecklist } from "./api";
import type { Card, Column, Item } from "./api";
import { opMachine } from "./opMachine";
import {
  apply,
  clearErrors,
  emptyView,
  errorMessage,
  settled,
  setColumn,
  setItems,
  slotOf,
  type Errors,
  type Op,
  type OpBody,
  type View,
} from "./model";

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "select"; id: number }
  | { type: "deselect" }
  | { type: "move"; id: number; column: Column; index: number }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "add"; title: string }
  | { type: "toggle"; itemId: number; done: boolean }
  | { type: "addItem"; text: string }
  | { type: "op.accepted"; key: number; op: Op; output: unknown }
  | { type: "op.declined"; key: number; op: Op; message: string };

export type BoardContext = {
  /** the server's answers, with every settled write folded in */
  base: View;
  /** writes still in the air, oldest first; the page shows them laid over `base` */
  ops: Op[];
  errors: Errors;
  selectedId: number | null;
  nextKey: number;
  columnErrors: Partial<Record<Column, string>>;
  checklistError?: string;
};

/** start a write: it joins the pending list and clears the error of its own kind */
function begin(context: BoardContext, body: OpBody) {
  const op = { ...body, key: context.nextKey } as Op;
  const slot = slotOf(body.kind);
  return {
    op,
    patch: {
      ops: [...context.ops, op],
      nextKey: context.nextKey + 1,
      errors: slot ? clearErrors(context.errors, [slot]) : context.errors,
    },
  };
}

/** the board page: three columns, the selected card's checklist, and every write in the air */
export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: {
    fetchColumn: fromPromise<Card[], { column: Column }>(({ input }) => fetchCards(input.column)),
    fetchChecklist: fromPromise<Item[], { id: number }>(({ input }) => fetchChecklist(input.id)),
    op: opMachine,
  },
}).createMachine({
  id: "board",
  type: "parallel",
  context: {
    base: emptyView(),
    ops: [],
    errors: {},
    selectedId: null,
    nextKey: 1,
    columnErrors: {},
  },
  states: {
    columns: {
      type: "parallel",
      states: {
        todo: {
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchColumn",
                input: { column: "todo" },
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({ base: setColumn(context.base, "todo", event.output) })),
                },
                onError: {
                  target: "failed",
                  actions: assign(({ context, event }) => ({
                    columnErrors: { ...context.columnErrors, todo: errorMessage(event.error) },
                  })),
                },
              },
            },
            ready: {},
            failed: {
              on: { retry: { guard: ({ event }) => event.column === "todo", target: "loading" } },
            },
          },
        },
        doing: {
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchColumn",
                input: { column: "doing" },
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({ base: setColumn(context.base, "doing", event.output) })),
                },
                onError: {
                  target: "failed",
                  actions: assign(({ context, event }) => ({
                    columnErrors: { ...context.columnErrors, doing: errorMessage(event.error) },
                  })),
                },
              },
            },
            ready: {},
            failed: {
              on: { retry: { guard: ({ event }) => event.column === "doing", target: "loading" } },
            },
          },
        },
        done: {
          initial: "loading",
          states: {
            loading: {
              invoke: {
                src: "fetchColumn",
                input: { column: "done" },
                onDone: {
                  target: "ready",
                  actions: assign(({ context, event }) => ({ base: setColumn(context.base, "done", event.output) })),
                },
                onError: {
                  target: "failed",
                  actions: assign(({ context, event }) => ({
                    columnErrors: { ...context.columnErrors, done: errorMessage(event.error) },
                  })),
                },
              },
            },
            ready: {},
            failed: {
              on: { retry: { guard: ({ event }) => event.column === "done", target: "loading" } },
            },
          },
        },
      },
    },
    checklist: {
      initial: "idle",
      on: {
        select: {
          target: ".idle",
          actions: assign(({ context, event }) => ({
            selectedId: event.id,
            checklistError: undefined,
            errors: clearErrors(context.errors, ["rename", "item"]),
          })),
        },
        deselect: {
          target: ".idle",
          actions: assign(({ context }) => ({
            selectedId: null,
            errors: clearErrors(context.errors, ["rename", "item"]),
          })),
        },
      },
      states: {
        // a selection always goes through idle, so re-selecting restarts the load
        idle: {
          always: { guard: ({ context }) => context.selectedId !== null, target: "loading" },
        },
        loading: {
          invoke: {
            src: "fetchChecklist",
            input: ({ context }) => ({ id: context.selectedId ?? 0 }),
            onDone: {
              target: "ready",
              actions: assign(({ context, event }) =>
                context.selectedId === null
                  ? {}
                  : { base: setItems(context.base, context.selectedId, event.output) },
              ),
            },
            onError: {
              target: "failed",
              actions: assign(({ event }) => ({ checklistError: errorMessage(event.error) })),
            },
          },
        },
        ready: {},
        failed: {},
      },
    },
  },
  on: {
    move: {
      actions: assign(({ context, event, spawn }) => {
        const { op, patch } = begin(context, {
          kind: "move",
          id: event.id,
          column: event.column,
          index: event.index,
        });
        spawn("op", { id: `op-${op.key}`, input: { op } });
        return patch;
      }),
    },
    rename: {
      actions: assign(({ context, event, spawn }) => {
        const id = context.selectedId;
        if (id === null || event.title.trim() === "") return {};
        const { op, patch } = begin(context, { kind: "rename", id, title: event.title.trim() });
        spawn("op", { id: `op-${op.key}`, input: { op } });
        return patch;
      }),
    },
    archive: {
      actions: [
        assign(({ context, spawn }) => {
          const id = context.selectedId;
          if (id === null) return {};
          const { op, patch } = begin(context, { kind: "archive", id });
          spawn("op", { id: `op-${op.key}`, input: { op } });
          return patch;
        }),
        raise({ type: "deselect" }),
      ],
    },
    add: {
      actions: assign(({ context, event, spawn }) => {
        if (event.title.trim() === "") return {};
        const { op, patch } = begin(context, { kind: "add", title: event.title.trim() });
        spawn("op", { id: `op-${op.key}`, input: { op } });
        return patch;
      }),
    },
    toggle: {
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return {};
        const { op, patch } = begin(context, { kind: "toggle", cardId, itemId: event.itemId, done: event.done });
        spawn("op", { id: `op-${op.key}`, input: { op } });
        return patch;
      }),
    },
    addItem: {
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null || event.text.trim() === "") return {};
        const { op, patch } = begin(context, { kind: "addItem", cardId, text: event.text.trim() });
        spawn("op", { id: `op-${op.key}`, input: { op } });
        return patch;
      }),
    },
    "op.accepted": {
      actions: assign(({ context, event }) => ({
        base: apply(context.base, settled(event.op, event.output)),
        ops: context.ops.filter((o) => o.key !== event.key),
      })),
    },
    "op.declined": {
      actions: assign(({ context, event }) => {
        const slot = slotOf(event.op.kind);
        const errors: Errors = { ...context.errors };
        if (slot) errors[slot] = event.message;
        return { ops: context.ops.filter((o) => o.key !== event.key), errors };
      }),
    },
  },
});
