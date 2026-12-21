import { setup } from "xstate";

/** Which page is open. Each page runs its own machine, which is discarded when the page is left. */
export const appMachine = setup({
  types: {
    events: {} as { type: "open.board" } | { type: "open.archive" },
  },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { "open.archive": "archive" } },
    archive: { on: { "open.board": "board" } },
  },
});
