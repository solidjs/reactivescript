import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import type { Archived, Card, Column, Item } from "./api.js";

/** A write the user started that the server has not answered yet. */
export type Op =
  | { kind: "move"; opId: number; cardId: number; column: Column; index: number }
  | { kind: "add"; opId: number; column: Column; title: string }
  | { kind: "rename"; opId: number; cardId: number; title: string }
  | { kind: "archive"; opId: number; cardId: number }
  | { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; opId: number; cardId: number; text: string }
  | { kind: "restore"; opId: number; cardId: number };

/** The server's answer to an op, tagged with the op's kind. */
export type OpResult =
  | { kind: "move"; value: { id: number; column: string; index: number } }
  | { kind: "add"; value: { id: number; title: string } }
  | { kind: "rename"; value: { id: number; title: string } }
  | { kind: "archive"; value: { id: number } }
  | { kind: "toggle"; value: { id: number; done: boolean } }
  | { kind: "addItem"; value: Item }
  | { kind: "restore"; value: { id: number } };

/** Events an op actor sends to the actor that spawned it. */
export type OpEvent =
  | { type: "op.accepted"; op: Op; result: OpResult }
  | { type: "op.declined"; op: Op; message: string };

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "request failed";
}

async function send(op: Op): Promise<OpResult> {
  switch (op.kind) {
    case "move":
      return { kind: "move", value: await api.moveCard(op.cardId, op.column, op.index) };
    case "add":
      return { kind: "add", value: await api.addCard(op.column, op.title) };
    case "rename":
      return { kind: "rename", value: await api.renameCard(op.cardId, op.title) };
    case "archive":
      return { kind: "archive", value: await api.archiveCard(op.cardId) };
    case "toggle":
      return { kind: "toggle", value: await api.toggleItem(op.cardId, op.itemId, op.done) };
    case "addItem":
      return { kind: "addItem", value: await api.addItem(op.cardId, op.text) };
    case "restore":
      return { kind: "restore", value: await api.restoreCard(op.cardId) };
  }
}

export const sendOp = fromPromise<OpResult, Op>(({ input }) => send(input));

/**
 * One write to the server. Spawned by a page's machine; it reports the server's answer back to it and finishes.
 * When the page's machine stops (the page is left), this actor stops too and its answer is dropped.
 */
export const opMachine = setup({
  types: { input: {} as Op, context: {} as { op: Op } },
  actors: { sendOp },
}).createMachine({
  id: "op",
  context: ({ input }) => ({ op: input }),
  initial: "sending",
  states: {
    sending: {
      invoke: {
        src: "sendOp",
        input: ({ context }) => context.op,
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }): OpEvent => ({ type: "op.accepted", op: context.op, result: event.output })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }): OpEvent => ({ type: "op.declined", op: context.op, message: errorMessage(event.error) })),
        },
      },
    },
    settled: { type: "final" },
  },
});

export const fetchCards = fromPromise<Card[], Column>(({ input }) => api.fetchCards(input));
export const fetchChecklist = fromPromise<Item[], number>(({ input }) => api.fetchChecklist(input));
export const fetchArchived = fromPromise<Archived[]>(() => api.fetchArchived());
