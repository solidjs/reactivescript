import { setup } from 'xstate';

/** Which page is open. Each page owns its own machine, so leaving a page discards it. */
export const appMachine = setup({
  types: {
    events: {} as { type: 'SHOW_BOARD' } | { type: 'SHOW_ARCHIVE' },
  },
}).createMachine({
  id: 'app',
  initial: 'board',
  states: {
    board: {
      on: { SHOW_ARCHIVE: 'archive' },
    },
    archive: {
      on: { SHOW_BOARD: 'board' },
    },
  },
});
