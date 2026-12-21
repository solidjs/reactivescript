import { setup } from "xstate";

/** Which page is open. Each page's own machine lives only while its page is on screen. */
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
