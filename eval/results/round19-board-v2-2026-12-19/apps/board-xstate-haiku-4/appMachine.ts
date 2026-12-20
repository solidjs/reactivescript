import { setup } from "xstate";

/** the two tabs; each page is mounted only while it is open, so leaving one discards it */
export const appMachine = setup({}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { "tab.archive": { target: "archive" } } },
    archive: { on: { "tab.board": { target: "board" } } },
  },
});
