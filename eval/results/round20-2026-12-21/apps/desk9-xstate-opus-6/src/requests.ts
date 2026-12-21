import { fromPromise, sendParent, setup } from "xstate";
import * as api from "./api.js";
import type { Comment, Settings } from "./api.js";

/** Turns whatever a request rejected with into a message for the screen. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

// ---------------------------------------------------------------------------
// Reads: one promise actor per request, invoked by the state that needs it.
// Leaving that state stops the actor, so a late answer is never applied.
// ---------------------------------------------------------------------------

export const fetchIssuesLogic = fromPromise(({ input }: { input: { filter: "open" | "closed" } }) =>
  api.fetchIssues(input.filter),
);
export const fetchIssueLogic = fromPromise(({ input }: { input: { id: number } }) => api.fetchIssue(input.id));
export const fetchCommentsLogic = fromPromise(({ input }: { input: { id: number } }) => api.fetchComments(input.id));
export const fetchLabelsLogic = fromPromise(({ input }: { input: { id: number } }) => api.fetchLabels(input.id));
export const searchLogic = fromPromise(({ input }: { input: { q: string } }) => api.search(input.q));
export const fetchItemLogic = fromPromise(({ input }: { input: { id: number } }) => api.fetchItem(input.id));
export const loadSettingsLogic = fromPromise(() => api.loadSettings());

// ---------------------------------------------------------------------------
// Writes: each one runs in its own spawned mutation actor, so several can be in
// the air at once and each reports back to its parent with its operation id.
// ---------------------------------------------------------------------------

export type Mutation =
  | { kind: "assign"; id: number; user: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "close"; id: number }
  | { kind: "addComment"; id: number; author: string; text: string }
  | { kind: "addLabel"; id: number; label: string }
  | { kind: "removeLabel"; id: number; label: string }
  | { kind: "saveSettings"; settings: Settings };

export type MutationResult =
  | { kind: "assign"; value: { id: number; assignee: string } }
  | { kind: "rename"; value: { id: number; title: string } }
  | { kind: "close"; value: { id: number } }
  | { kind: "addComment"; value: Comment }
  | { kind: "addLabel"; value: string[] }
  | { kind: "removeLabel"; value: string[] }
  | { kind: "saveSettings"; value: Settings };

async function perform(m: Mutation): Promise<MutationResult> {
  switch (m.kind) {
    case "assign":
      return { kind: "assign", value: await api.assign(m.id, m.user) };
    case "rename":
      return { kind: "rename", value: await api.renameIssue(m.id, m.title) };
    case "close":
      return { kind: "close", value: await api.closeIssue(m.id) };
    case "addComment":
      return { kind: "addComment", value: await api.addComment(m.id, m.author, m.text) };
    case "addLabel":
      return { kind: "addLabel", value: await api.addLabel(m.id, m.label) };
    case "removeLabel":
      return { kind: "removeLabel", value: await api.removeLabel(m.id, m.label) };
    case "saveSettings":
      return { kind: "saveSettings", value: await api.saveSettings(m.settings) };
  }
}

export const performLogic = fromPromise(({ input }: { input: Mutation }) => perform(input));

/** Events a mutation actor sends to the actor that spawned it. */
export type MutationEvent =
  | { type: "mutation.done"; opId: number; result: MutationResult }
  | { type: "mutation.failed"; opId: number; message: string };

export const mutationMachine = setup({
  types: {
    context: {} as { opId: number; mutation: Mutation },
    input: {} as { opId: number; mutation: Mutation },
  },
  actors: { perform: performLogic },
}).createMachine({
  id: "mutation",
  context: ({ input }) => input,
  initial: "running",
  states: {
    running: {
      invoke: {
        src: "perform",
        input: ({ context }) => context.mutation,
        onDone: {
          target: "settled",
          actions: sendParent(({ context, event }): MutationEvent => ({
            type: "mutation.done",
            opId: context.opId,
            result: event.output,
          })),
        },
        onError: {
          target: "settled",
          actions: sendParent(({ context, event }): MutationEvent => ({
            type: "mutation.failed",
            opId: context.opId,
            message: errorMessage(event.error),
          })),
        },
      },
    },
    settled: { type: "final" },
  },
});
