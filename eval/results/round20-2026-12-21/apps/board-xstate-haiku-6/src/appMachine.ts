import { setup } from "xstate";

/** The two pages behind the tabs. Only the open page is mounted, so leaving one discards it. */
export const appMachine = setup({
  types: {
    events: {} as { type: "showBoard" } | { type: "showArchive" },
  },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { showArchive: { target: "archive" } } },
    archive: { on: { showBoard: { target: "board" } } },
  },
});
