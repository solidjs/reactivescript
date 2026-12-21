import { fromPromise, sendParent, setup } from "xstate";
import type { Issue } from "../api.js";
import { messageOf } from "../errors.js";

/**
 * A change the user made that the server must confirm. The op carries what the
 * page needs to roll the change back if the server declines it.
 */
export type Op =
  | { kind: "assign"; from: "row" | "detail"; id: number; user: string; prev: string | null | undefined }
  | { kind: "rename"; id: number; prev: string }
  | { kind: "close"; from: "row" | "detail"; id: number; index: number; issue: Issue | undefined }
  | { kind: "comment"; id: number; key: string }
  | { kind: "addLabel"; id: number; label: string; index: number }
  | { kind: "removeLabel"; id: number; label: string; index: number };

export type OpSettled =
  | { type: "OP_SETTLED"; op: Op; ok: true; output: unknown }
  | { type: "OP_SETTLED"; op: Op; ok: false; message: string };

export type MutationInput = { op: Op; run: () => Promise<unknown> };

/**
 * Runs one server write and reports how it ended to the machine that spawned it.
 * Each write is its own actor, so writes in flight at the same time settle
 * independently of each other.
 */
export const mutation = setup({
  types: {
    input: {} as MutationInput,
    context: {} as MutationInput,
  },
  actors: {
    call: fromPromise<unknown, { run: () => Promise<unknown> }>(({ input }) => input.run()),
  },
}).createMachine({
  context: ({ input }) => ({ op: input.op, run: input.run }),
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "call",
        input: ({ context }) => ({ run: context.run }),
        onDone: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): OpSettled => ({
              type: "OP_SETTLED",
              op: context.op,
              ok: true,
              output: event.output,
            }),
          ),
        },
        onError: {
          target: "settled",
          actions: sendParent(
            ({ context, event }): OpSettled => ({
              type: "OP_SETTLED",
              op: context.op,
              ok: false,
              message: messageOf(event.error),
            }),
          ),
        },
      },
    },
    settled: { type: "final" },
  },
});
