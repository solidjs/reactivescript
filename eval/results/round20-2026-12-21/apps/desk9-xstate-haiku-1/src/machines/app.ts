import { assign, setup, type EventFrom } from "xstate";

export type HelpIntent = { query: string; hitId: number };

/**
 * The app shell: which page is open, and the hand-offs between pages. A page's
 * own state lives in its own machine and is discarded when the page is left.
 */
export const appMachine = setup({
  types: {
    context: {} as { helpIntent: HelpIntent | null; openCount: number | undefined },
    events: {} as
      | { type: "GO_ISSUES" }
      | { type: "GO_HELP" }
      | { type: "GO_SETTINGS" }
      | { type: "OPEN_HELP"; query: string; hitId: number }
      | { type: "OPEN_COUNT"; count: number },
  },
}).createMachine({
  id: "app",
  initial: "issues",
  context: { helpIntent: null, openCount: undefined },
  on: {
    // The open-issue count is kept across page changes, so it is reported here.
    OPEN_COUNT: { actions: assign({ openCount: ({ event }) => event.count }) },
  },
  states: {
    issues: {
      on: {
        GO_HELP: { target: "help", actions: assign({ helpIntent: null }) },
        GO_SETTINGS: "settings",
        OPEN_HELP: {
          target: "help",
          actions: assign({ helpIntent: ({ event }) => ({ query: event.query, hitId: event.hitId }) }),
        },
      },
    },
    help: {
      on: {
        GO_ISSUES: "issues",
        GO_SETTINGS: "settings",
      },
    },
    settings: {
      on: {
        GO_ISSUES: "issues",
        GO_HELP: { target: "help", actions: assign({ helpIntent: null }) },
      },
    },
  },
});

export type AppEvent = EventFrom<typeof appMachine>;
