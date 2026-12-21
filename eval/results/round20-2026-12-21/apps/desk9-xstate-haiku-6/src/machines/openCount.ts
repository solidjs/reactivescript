import { assign, setup } from "xstate";

/**
 * The open-issue count shown on the issues tab. It lives above the pages, so
 * it keeps its last value while another page is open.
 */
export const openCountMachine = setup({
  types: {
    context: {} as { count: number | null },
    events: {} as { type: "SET"; count: number },
  },
}).createMachine({
  id: "openCount",
  context: { count: null },
  on: {
    SET: { actions: assign({ count: ({ event }) => event.count }) },
  },
});
