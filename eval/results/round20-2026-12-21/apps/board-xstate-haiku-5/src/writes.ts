import { fromCallback } from 'xstate';

/** One server request, started as its own actor. */
export interface WriteInput {
  opId: string;
  run: () => Promise<unknown>;
}

/** How a request ended, sent to the machine that started it. */
export type WriteEvent =
  | { type: 'OP_OK'; opId: string; output: unknown }
  | { type: 'OP_FAIL'; opId: string; message: string };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const runWrite = fromCallback<WriteEvent, WriteInput>(({ input, sendBack }) => {
  let live = true;
  input.run().then(
    output => {
      if (live) sendBack({ type: 'OP_OK', opId: input.opId, output });
    },
    (error: unknown) => {
      if (live) sendBack({ type: 'OP_FAIL', opId: input.opId, message: messageOf(error) });
    },
  );
  return () => {
    live = false;
  };
});

export type Spawn = (src: 'runWrite', options: { id: string; input: WriteInput }) => unknown;

/** Starts a request as an actor and records it as in flight under its own id. */
export function startWrite<O>(
  ctx: { nextOp: number; ops: Record<string, O> },
  spawn: Spawn,
  run: () => Promise<unknown>,
  op: O,
): { nextOp: number; ops: Record<string, O> } {
  const opId = `op${ctx.nextOp}`;
  spawn('runWrite', { id: opId, input: { opId, run } });
  return { nextOp: ctx.nextOp + 1, ops: { ...ctx.ops, [opId]: op } };
}

export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}
