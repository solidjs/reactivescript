import { createMachine } from "xstate";

/** The two pages. Leaving a page stops its machine, so opening it again starts it fresh. */
export const appMachine = createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { showArchive: { target: "archive" } } },
    archive: { on: { showBoard: { target: "board" } } },
  },
});
