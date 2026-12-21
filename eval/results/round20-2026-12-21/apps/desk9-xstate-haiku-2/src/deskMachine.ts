import { assign, setup } from 'xstate';

export type HelpSeed = { query: string; id: number };

export type DeskEvent =
  | { type: 'GO_ISSUES' }
  | { type: 'GO_HELP' }
  | { type: 'GO_SETTINGS' }
  | { type: 'OPEN_HELP'; query: string; id: number }
  | { type: 'OPEN_COUNT'; count?: number };

/** The app's tabs: which page is open, the open-issue count, and a help seed from a related hit. */
export const deskMachine = setup({
  types: {
    context: {} as { openCount: number | undefined; helpSeed: HelpSeed | undefined },
    events: {} as DeskEvent,
  },
}).createMachine({
  id: 'desk',
  context: { openCount: undefined, helpSeed: undefined },
  initial: 'issues',
  on: {
    OPEN_COUNT: {
      guard: ({ event }) => event.count !== undefined,
      actions: assign({ openCount: ({ event }) => event.count }),
    },
  },
  states: {
    issues: {
      on: {
        GO_HELP: 'help',
        GO_SETTINGS: 'settings',
        OPEN_HELP: {
          target: 'help',
          actions: assign({ helpSeed: ({ event }) => ({ query: event.query, id: event.id }) }),
        },
      },
    },
    help: {
      exit: assign({ helpSeed: () => undefined }),
      on: {
        GO_ISSUES: 'issues',
        GO_SETTINGS: 'settings',
      },
    },
    settings: {
      on: {
        GO_ISSUES: 'issues',
        GO_HELP: 'help',
      },
    },
  },
});
