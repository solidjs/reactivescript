import { setup } from "xstate";

/** Which page is open. Each page owns its own machine, so leaving a page discards it. */
export const appMachine = setup({
  types: { events: {} as { type: "open.board" } | { type: "open.archive" } },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { "open.archive": "archive" } },
    archive: { on: { "open.board": "board" } },
  },
});
