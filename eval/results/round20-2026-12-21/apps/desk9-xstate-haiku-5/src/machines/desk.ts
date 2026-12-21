import { assign, setup } from 'xstate';
import type { HelpInput } from './help.js';

export type Page = 'issues' | 'help' | 'settings';

/**
 * The app shell: which page is open, the open-issue count the tab shows, and the request that opens the help
 * page with a query and a hit. Pages are not in here; each page's own machine lives only while its page is open.
 */
export const deskMachine = setup({
  types: {
    context: {} as { openCount: number | undefined; helpRequest: HelpInput },
    events: {} as
      | { type: 'GO_ISSUES' }
      | { type: 'GO_HELP' }
      | { type: 'GO_SETTINGS' }
      | { type: 'OPEN_HELP'; query: string; hitId?: number }
      | { type: 'openCount'; count: number },
  },
}).createMachine({
  id: 'desk',
  initial: 'issues',
  context: { openCount: undefined, helpRequest: { query: '' } },
  // The issues page reports its open count; the value is kept while another page is open.
  on: {
    openCount: { actions: assign({ openCount: ({ event }) => event.count }) },
  },
  states: {
    issues: {
      on: {
        GO_HELP: { target: 'help', actions: assign({ helpRequest: { query: '' } }) },
        GO_SETTINGS: { target: 'settings' },
        OPEN_HELP: {
          target: 'help',
          actions: assign({ helpRequest: ({ event }) => ({ query: event.query, hitId: event.hitId }) }),
        },
      },
    },
    help: {
      on: {
        GO_ISSUES: { target: 'issues' },
        GO_SETTINGS: { target: 'settings' },
      },
    },
    settings: {
      on: {
        GO_ISSUES: { target: 'issues' },
        GO_HELP: { target: 'help', actions: assign({ helpRequest: { query: '' } }) },
      },
    },
  },
});
