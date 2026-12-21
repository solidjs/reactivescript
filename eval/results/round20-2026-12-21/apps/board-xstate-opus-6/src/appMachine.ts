import { setup } from "xstate";

/** Which page is open. Each page owns its own machine, so leaving a page discards it. */
export const appMachine = setup({
  types: {
    events: {} as { type: "openBoard" } | { type: "openArchive" },
  },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { openArchive: "archive" } },
    archive: { on: { openBoard: "board" } },
  },
});
