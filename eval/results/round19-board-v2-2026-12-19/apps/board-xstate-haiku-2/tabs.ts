import { createMachine } from "xstate";

/** Which page is open. Leaving a page stops its machine, so opening it again starts it afresh. */
export const tabsMachine = createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { GO_ARCHIVE: { target: "archive" } } },
    archive: { on: { GO_BOARD: { target: "board" } } },
  },
});
