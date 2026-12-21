import { setup } from "xstate";

/** Which page is open. Each page's own machine lives only while its page is open. */
export const appMachine = setup({
  types: { events: {} as { type: "open.board" } | { type: "open.archive" } },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { "open.archive": { target: "archive" } } },
    archive: { on: { "open.board": { target: "board" } } },
  },
});
