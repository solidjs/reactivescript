import { assign, setup } from "xstate";
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "../api";
import type { Column, Dir, Draft, BoardContext, Pending } from "./model";
import { COLUMNS, initialBoard, moveOption, needsChecklist, settle, showCards, showItems } from "./model";
import { requestMachine, type SettledEvent } from "../requests";

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; cardId: number; dir: Dir }
  | { type: "add"; title: string }
  | { type: "select"; cardId: number }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggleItem"; itemId: number }
  | { type: "addItem"; text: string }
  | SettledEvent;

/** Record a new request as pending, with the next local id. */
function begin(ctx: BoardContext, draft: Draft): { ctx: BoardContext; id: number } {
  const id = ctx.nextId;
  return { id, ctx: { ...ctx, nextId: id + 1, pending: [...ctx.pending, { ...draft, id } as Pending] } };
}

/**
 * The board page's state machine. Each column is loaded once when the page opens (and again on retry).
 * Each write is applied at once as a pending change on top of the server's state, then either committed
 * (accepted) or dropped (declined), which rolls the screen back.
 */
export const boardMachine = setup({
  actors: { request: requestMachine },
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
}).createMachine({
  id: "board",
  context: initialBoard(),
  entry: assign(({ context, spawn }) => {
    let ctx = context;
    for (const column of COLUMNS) {
      const started = begin(ctx, { kind: "column", column });
      ctx = started.ctx;
      spawn("request", { input: { requestId: started.id, run: () => fetchCards(column) } });
    }
    return ctx;
  }),
  on: {
    retry: {
      guard: ({ context, event }) => context.columns[event.column].status === "failed",
      actions: assign(({ context, event, spawn }) => {
        const column = event.column;
        const started = begin(
          { ...context, columns: { ...context.columns, [column]: { status: "loading", error: null } } },
          { kind: "column", column },
        );
        spawn("request", { input: { requestId: started.id, run: () => fetchCards(column) } });
        return started.ctx;
      }),
    },

    move: {
      guard: ({ context, event }) => {
        const option = moveOption(context, showCards(context), event.cardId, event.dir);
        return option !== null && option.enabled;
      },
      actions: assign(({ context, event, spawn }) => {
        const option = moveOption(context, showCards(context), event.cardId, event.dir);
        if (!option) return context;
        const { column, index } = option;
        const cardId = event.cardId;
        const started = begin({ ...context, errors: { ...context.errors, move: null } }, { kind: "move", cardId, column, index });
        spawn("request", {
          input: { requestId: started.id, run: () => moveCard(cardId, column, index) },
        });
        return started.ctx;
      }),
    },

    add: {
      guard: ({ context, event }) => context.columns.todo.status === "loaded" && event.title.trim() !== "",
      actions: assign(({ context, event, spawn }) => {
        const title = event.title;
        const started = begin({ ...context, errors: { ...context.errors, add: null } }, { kind: "add", title });
        spawn("request", { input: { requestId: started.id, run: () => addCard("todo", title) } });
        return started.ctx;
      }),
    },

    select: {
      actions: assign(({ context, event, spawn }) => {
        const cardId = event.cardId;
        const base: BoardContext = {
          ...context,
          selectedId: cardId,
          selectSeq: context.selectSeq + 1,
          errors: { ...context.errors, rename: null, item: null },
        };
        if (!needsChecklist(base, cardId)) return base;
        const prev = base.checklists[cardId];
        const started = begin(
          { ...base, checklists: { ...base.checklists, [cardId]: { status: "loading", items: prev?.items ?? null, error: null } } },
          { kind: "checklist", cardId },
        );
        spawn("request", {
          input: { requestId: started.id, run: () => fetchChecklist(cardId) },
        });
        return started.ctx;
      }),
    },

    rename: {
      guard: ({ context, event }) => context.selectedId !== null && event.title.trim() !== "",
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return context;
        const title = event.title;
        const started = begin({ ...context, errors: { ...context.errors, rename: null } }, { kind: "rename", cardId, title });
        spawn("request", { input: { requestId: started.id, run: () => renameCard(cardId, title) } });
        return started.ctx;
      }),
    },

    archive: {
      guard: ({ context }) => context.selectedId !== null,
      actions: assign(({ context, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return context;
        const started = begin(
          { ...context, selectedId: null, errors: { ...context.errors, archive: null } },
          { kind: "archive", cardId },
        );
        spawn("request", { input: { requestId: started.id, run: () => archiveCard(cardId) } });
        return started.ctx;
      }),
    },

    toggleItem: {
      guard: ({ context, event }) => {
        const cardId = context.selectedId;
        if (cardId === null || context.checklists[cardId]?.status !== "loaded") return false;
        return !!showItems(context, cardId)?.some(i => i.id === event.itemId);
      },
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return context;
        const current = showItems(context, cardId)?.find(i => i.id === event.itemId);
        if (!current || current.id === null) return context;
        const itemId = event.itemId;
        const done = !current.done;
        const started = begin({ ...context, errors: { ...context.errors, item: null } }, { kind: "toggle", cardId, itemId, done });
        spawn("request", {
          input: { requestId: started.id, run: () => toggleItem(cardId, itemId, done) },
        });
        return started.ctx;
      }),
    },

    addItem: {
      guard: ({ context, event }) => {
        const cardId = context.selectedId;
        return cardId !== null && context.checklists[cardId]?.status === "loaded" && event.text.trim() !== "";
      },
      actions: assign(({ context, event, spawn }) => {
        const cardId = context.selectedId;
        if (cardId === null) return context;
        const text = event.text;
        const started = begin({ ...context, errors: { ...context.errors, item: null } }, { kind: "addItem", cardId, text });
        spawn("request", { input: { requestId: started.id, run: () => addItem(cardId, text) } });
        return started.ctx;
      }),
    },

    settled: {
      actions: assign(({ context, event }) => settle(context, event.requestId, event.result)),
    },
  },
});
