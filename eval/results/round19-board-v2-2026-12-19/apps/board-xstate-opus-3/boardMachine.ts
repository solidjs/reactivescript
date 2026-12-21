import { assign, enqueueActions, setup } from "xstate";
import type { Card, Column, Item } from "./api.js";
import {
  applyAccepted, applyAcceptedItem, itemKey, planMove, showBoard, showChecklist,
  type Cards, type Direction, type KnownItems,
} from "./board";
import { errorMessage, fetchCards, fetchChecklist, opMachine, type Op, type OpEvent } from "./requests";

type CardError = { cardId: number; message: string };

export type BoardContext = {
  /** the cards as the server last told us, with the writes it accepted since */
  cards: Cards;
  loaded: Record<Column, boolean>;
  columnErrors: Record<Column, string | null>;
  /** checklist items' done state as the server last told us, by card and item */
  known: KnownItems;
  /** writes in the air, oldest first; the screen shows them on top of `cards` */
  pending: Op[];
  nextOpId: number;
  newCardText: string;
  addError: string | null;
  moveError: string | null;
  archiveError: string | null;
  selectedId: number | null;
  titleText: string;
  itemText: string;
  /** the selected card's checklist as the server last told us */
  checklist: Item[];
  checklistError: string | null;
  renameError: CardError | null;
  itemError: CardError | null;
};

export type BoardEvent =
  | { type: "retry"; column: Column }
  | { type: "move"; cardId: number; dir: Direction }
  | { type: "newCard.change"; value: string }
  | { type: "card.add" }
  | { type: "select"; cardId: number }
  | { type: "title.change"; value: string }
  | { type: "rename" }
  | { type: "archive" }
  | { type: "checklist.retry" }
  | { type: "toggle"; itemId: number }
  | { type: "item.change"; value: string }
  | { type: "item.add" }
  | { type: "refresh" }
  | OpEvent;

/** the answer of a fetch actor, from its done event */
const output = <T,>(event: unknown) => (event as { output: T }).output;
const failure = (event: unknown) => errorMessage((event as { error: unknown }).error);

function rememberItems(known: KnownItems, cardId: number, items: Item[]): KnownItems {
  const next: Record<string, boolean> = { ...known };
  for (const item of items) next[itemKey(cardId, item.id)] = item.done;
  return next;
}

const shownBoard = (context: BoardContext) => showBoard(context.cards, context.pending, context.known);

function columnRegion(column: Column) {
  return {
    initial: "loading",
    states: {
      loading: {
        entry: { type: "clearColumnError", params: { column } },
        invoke: {
          src: "fetchCards",
          input: column,
          onDone: { target: "ready", actions: { type: "storeCards", params: { column } } },
          onError: { target: "error", actions: { type: "storeColumnError", params: { column } } },
        },
      },
      error: {
        on: { retry: { guard: { type: "isColumn", params: { column } }, target: "loading" } },
      },
      ready: {
        initial: "idle",
        on: { refresh: { target: ".refreshing", reenter: true } },
        states: {
          idle: {},
          refreshing: {
            invoke: {
              src: "fetchCards",
              input: column,
              onDone: { target: "idle", actions: { type: "refreshCards", params: { column } } },
              onError: { target: "idle" },
            },
          },
        },
      },
    },
  } as const;
}

export const boardMachine = setup({
  types: {
    context: {} as BoardContext,
    events: {} as BoardEvent,
  },
  actors: { fetchCards, fetchChecklist, opMachine },
  guards: {
    isColumn: ({ event }, params: { column: Column }) => event.type === "retry" && event.column === params.column,
    canMove: ({ context, event }) =>
      event.type === "move" && planMove(shownBoard(context), context.loaded, event.cardId, event.dir) !== null,
    hasNewCardTitle: ({ context }) => context.newCardText.trim() !== "",
    isOtherCard: ({ context, event }) => event.type === "select" && event.cardId !== context.selectedId,
    hasTitle: ({ context }) => context.selectedId !== null && context.titleText.trim() !== "",
    hasItemText: ({ context }) => context.selectedId !== null && context.itemText.trim() !== "",
    isToggleable: ({ context, event }) =>
      event.type === "toggle" && context.selectedId !== null && context.checklist.some(i => i.id === event.itemId),
  },
  actions: {
    clearColumnError: assign(({ context }, params: { column: Column }) => ({
      columnErrors: { ...context.columnErrors, [params.column]: null },
    })),
    storeCards: assign(({ context, event }, params: { column: Column }) => ({
      cards: { ...context.cards, [params.column]: output<Card[]>(event) },
      loaded: { ...context.loaded, [params.column]: true },
    })),
    storeColumnError: assign(({ context, event }, params: { column: Column }) => ({
      columnErrors: { ...context.columnErrors, [params.column]: failure(event) },
    })),
    // A refresh only lands when no write is in the air: otherwise the server's answer may or may not include that
    // write. Another refresh follows once the writes settle.
    refreshCards: assign(({ context, event }, params: { column: Column }) =>
      context.pending.length ? {} : { cards: { ...context.cards, [params.column]: output<Card[]>(event) } }),
    storeChecklist: assign(({ context, event }) => {
      const items = output<Item[]>(event);
      return { checklist: items, known: context.selectedId === null ? context.known : rememberItems(context.known, context.selectedId, items) };
    }),
    refreshChecklist: assign(({ context, event }) => {
      if (context.pending.length || context.selectedId === null) return {};
      const items = output<Item[]>(event);
      return { checklist: items, known: rememberItems(context.known, context.selectedId, items) };
    }),
    storeChecklistError: assign(({ event }) => ({ checklistError: failure(event) })),
    clearChecklistError: assign({ checklistError: null }),
    selectCard: assign(({ event }) => ({
      selectedId: event.type === "select" ? event.cardId : null,
      titleText: "",
      itemText: "",
      checklist: [],
      checklistError: null,
      renameError: null,
      itemError: null,
    })),
    setNewCardText: assign(({ event }) => (event.type === "newCard.change" ? { newCardText: event.value } : {})),
    setTitleText: assign(({ event }) => (event.type === "title.change" ? { titleText: event.value } : {})),
    setItemText: assign(({ event }) => (event.type === "item.change" ? { itemText: event.value } : {})),

    startMove: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "move") return;
      const to = planMove(shownBoard(context), context.loaded, event.cardId, event.dir);
      if (!to) return;
      const op: Op = { kind: "move", opId: context.nextOpId, cardId: event.cardId, column: to.column, index: to.index };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, moveError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    startAdd: enqueueActions(({ context, enqueue }) => {
      const op: Op = { kind: "add", opId: context.nextOpId, column: "todo", title: context.newCardText.trim() };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, newCardText: "", addError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    startRename: enqueueActions(({ context, enqueue }) => {
      if (context.selectedId === null) return;
      const op: Op = { kind: "rename", opId: context.nextOpId, cardId: context.selectedId, title: context.titleText.trim() };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, renameError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    startArchive: enqueueActions(({ context, enqueue }) => {
      if (context.selectedId === null) return;
      const op: Op = { kind: "archive", opId: context.nextOpId, cardId: context.selectedId };
      enqueue.assign({
        pending: [...context.pending, op],
        nextOpId: context.nextOpId + 1,
        archiveError: null,
        selectedId: null,
        titleText: "",
        itemText: "",
        checklist: [],
        checklistError: null,
        renameError: null,
        itemError: null,
      });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    startToggle: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "toggle" || context.selectedId === null) return;
      const item = showChecklist(context.checklist, context.pending, context.selectedId).find(i => i.id === event.itemId);
      if (!item) return;
      const op: Op = { kind: "toggle", opId: context.nextOpId, cardId: context.selectedId, itemId: event.itemId, done: !item.done };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, itemError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),
    startAddItem: enqueueActions(({ context, enqueue }) => {
      if (context.selectedId === null) return;
      const op: Op = { kind: "addItem", opId: context.nextOpId, cardId: context.selectedId, text: context.itemText.trim() };
      enqueue.assign({ pending: [...context.pending, op], nextOpId: context.nextOpId + 1, itemText: "", itemError: null });
      enqueue.spawnChild("opMachine", { input: op });
    }),

    settleAccepted: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "op.accepted") return;
      const { op, result } = event;
      const pending = context.pending.filter(p => p.opId !== op.opId);
      const cards = applyAccepted(context.cards, op, result, context.known);
      let { known, checklist } = context;
      if (result.kind === "toggle" || result.kind === "addItem") {
        const cardId = op.kind === "toggle" || op.kind === "addItem" ? op.cardId : null;
        if (cardId !== null) {
          known = { ...known, [itemKey(cardId, result.value.id)]: result.value.done };
          if (cardId === context.selectedId) checklist = applyAcceptedItem(checklist, result);
        }
      }
      enqueue.assign({ pending, cards, known, checklist });
      if (!pending.length) enqueue.raise({ type: "refresh" });
    }),
    settleDeclined: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== "op.declined") return;
      const { op, message } = event;
      const pending = context.pending.filter(p => p.opId !== op.opId);
      switch (op.kind) {
        case "move":
          enqueue.assign({ pending, moveError: message });
          break;
        case "add":
          enqueue.assign({ pending, addError: message });
          break;
        case "archive":
          enqueue.assign({ pending, archiveError: message });
          break;
        case "rename":
          enqueue.assign({ pending, renameError: { cardId: op.cardId, message } });
          break;
        case "toggle":
        case "addItem":
          enqueue.assign({ pending, itemError: { cardId: op.cardId, message } });
          break;
        default:
          enqueue.assign({ pending });
      }
      if (!pending.length) enqueue.raise({ type: "refresh" });
    }),
  },
}).createMachine({
  id: "board",
  context: {
    cards: { todo: [], doing: [], done: [] },
    loaded: { todo: false, doing: false, done: false },
    columnErrors: { todo: null, doing: null, done: null },
    known: {},
    pending: [],
    nextOpId: 1,
    newCardText: "",
    addError: null,
    moveError: null,
    archiveError: null,
    selectedId: null,
    titleText: "",
    itemText: "",
    checklist: [],
    checklistError: null,
    renameError: null,
    itemError: null,
  },
  type: "parallel",
  on: {
    move: { guard: "canMove", actions: "startMove" },
    "newCard.change": { actions: "setNewCardText" },
    "card.add": { guard: "hasNewCardTitle", actions: "startAdd" },
    "op.accepted": { actions: "settleAccepted" },
    "op.declined": { actions: "settleDeclined" },
  },
  states: {
    columns: {
      type: "parallel",
      states: {
        todo: columnRegion("todo"),
        doing: columnRegion("doing"),
        done: columnRegion("done"),
      },
    },
    detail: {
      initial: "none",
      on: {
        select: { guard: "isOtherCard", target: ".card", reenter: true, actions: "selectCard" },
      },
      states: {
        none: {},
        card: {
          initial: "loading",
          on: {
            "title.change": { actions: "setTitleText" },
            rename: { guard: "hasTitle", actions: "startRename" },
            archive: { target: "none", actions: "startArchive" },
            "item.change": { actions: "setItemText" },
          },
          states: {
            loading: {
              entry: "clearChecklistError",
              invoke: {
                src: "fetchChecklist",
                input: ({ context }) => context.selectedId ?? -1,
                onDone: { target: "ready", actions: "storeChecklist" },
                onError: { target: "error", actions: "storeChecklistError" },
              },
            },
            error: {
              on: { "checklist.retry": { target: "loading" } },
            },
            ready: {
              initial: "idle",
              on: {
                refresh: { target: ".refreshing", reenter: true },
                toggle: { guard: "isToggleable", actions: "startToggle" },
                "item.add": { guard: "hasItemText", actions: "startAddItem" },
              },
              states: {
                idle: {},
                refreshing: {
                  invoke: {
                    src: "fetchChecklist",
                    input: ({ context }) => context.selectedId ?? -1,
                    onDone: { target: "idle", actions: "refreshChecklist" },
                    onError: { target: "idle" },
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
