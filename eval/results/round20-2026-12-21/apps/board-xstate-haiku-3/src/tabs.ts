import { createMachine } from "xstate";

/** Which page is open. Leaving a page unmounts it, which discards its state. */
export const tabsMachine = createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { showArchive: { target: "archive" } } },
    archive: { on: { showBoard: { target: "board" } } },
  },
});
