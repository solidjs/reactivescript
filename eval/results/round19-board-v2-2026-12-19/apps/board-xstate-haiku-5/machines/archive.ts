import { assign, setup } from "xstate";
import { fetchArchived, restoreCard, type Archived } from "../api";
import { requestMachine, type Settled } from "./request";

type ListState =
  | { status: "loading"; req: number }
  | { status: "loaded"; items: Archived[] }
  | { status: "error"; message: string };

export type ArchiveContext = {
  seq: number;
  list: ListState;
  /** restores sent to the server; a declined one leaves this list, so its row comes back where it was */
  restores: { req: number; id: number }[];
  restoreError?: string;
};

export type ArchiveEvent = { type: "RESTORE"; id: number } | Settled;

const archiveSetup = setup({
  types: {
    context: {} as ArchiveContext,
    events: {} as ArchiveEvent,
  },
  actors: { request: requestMachine },
});

function settleArchive(ctx: ArchiveContext, ev: Settled): ArchiveContext {
  if (ctx.list.status === "loading" && ctx.list.req === ev.req) {
    if (ev.ok) return { ...ctx, list: { status: "loaded", items: ev.value as Archived[] } };
    return { ...ctx, list: { status: "error", message: ev.error ?? "" } };
  }
  const restore = ctx.restores.find(r => r.req === ev.req);
  if (restore === undefined || ev.ok) return ctx;
  return { ...ctx, restores: ctx.restores.filter(r => r !== restore), restoreError: ev.error ?? "" };
}

/** the archive page: loads the archived cards when it starts, and restores them one by one */
export const archiveMachine = archiveSetup.createMachine({
  id: "archive",
  context: { seq: 1, list: { status: "loading", req: 0 }, restores: [] },
  entry: archiveSetup.assign(({ context, spawn }) => {
    const req = context.seq;
    spawn("request", { id: `req${req}`, input: { req, run: () => fetchArchived() } });
    return { ...context, seq: req + 1, list: { status: "loading", req } };
  }),
  on: {
    RESTORE: {
      guard: ({ context, event: raw }) =>
        context.list.status === "loaded" && !context.restores.some(r => r.id === (raw as { id: number }).id),
      actions: archiveSetup.assign(({ context, event: raw, spawn }) => {
        const id = (raw as { id: number }).id;
        const req = context.seq;
        spawn("request", { id: `req${req}`, input: { req, run: () => restoreCard(id) } });
        return {
          ...context,
          seq: req + 1,
          restores: [...context.restores, { req, id }],
          restoreError: undefined,
        };
      }),
    },
    settled: {
      actions: archiveSetup.assign(({ context, event }) => settleArchive(context, event as Settled)),
    },
  },
});
