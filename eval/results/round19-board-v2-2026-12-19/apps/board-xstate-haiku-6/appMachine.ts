import { setup } from "xstate";

/** Which page is open. Only the open page is mounted, so leaving a page discards it. */
export const appMachine = setup({
  types: {
    events: {} as { type: "SHOW_BOARD" } | { type: "SHOW_ARCHIVE" },
  },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { SHOW_ARCHIVE: { target: "archive" } } },
    archive: { on: { SHOW_BOARD: { target: "board" } } },
  },
});
