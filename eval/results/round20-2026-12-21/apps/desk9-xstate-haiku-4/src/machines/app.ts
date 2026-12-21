import { assign, setup } from 'xstate';

export type HelpSeed = { query: string; id: number };

/**
 * The app shell: which page is open, and the open-issue count. The count lives here, not in the issues
 * page, so it survives the issues page being discarded when another tab opens.
 */
export const appMachine = setup({
  types: {
    context: {} as { openCount: number | undefined; helpSeed: HelpSeed | undefined },
    events: {} as
      | { type: 'OPEN_COUNT'; count: number | undefined }
      | { type: 'SHOW_ISSUES' }
      | { type: 'SHOW_HELP'; seed?: HelpSeed }
      | { type: 'SHOW_SETTINGS' },
  },
}).createMachine({
  id: 'app',
  initial: 'issues',
  context: { openCount: undefined, helpSeed: undefined },
  on: {
    OPEN_COUNT: { actions: assign({ openCount: ({ event }) => event.count }) },
    SHOW_ISSUES: { target: '.issues' },
    SHOW_HELP: {
      target: '.help',
      actions: assign({ helpSeed: ({ event }) => event.seed }),
    },
    SHOW_SETTINGS: { target: '.settings' },
  },
  states: {
    issues: {},
    help: {},
    settings: {},
  },
});
