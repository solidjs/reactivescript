import { setup } from "xstate";

/** which page is open; the page itself is mounted only while it is open, so leaving discards it */
export const tabsMachine = setup({
  types: {
    events: {} as { type: "SHOW_BOARD" } | { type: "SHOW_ARCHIVE" },
  },
}).createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { SHOW_ARCHIVE: { target: "archive" } } },
    archive: { on: { SHOW_BOARD: { target: "board" } } },
  },
});
