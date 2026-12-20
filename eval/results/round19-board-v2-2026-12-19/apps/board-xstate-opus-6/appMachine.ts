import { setup } from "xstate";
import { archiveMachine } from "./archiveMachine";
import { boardMachine } from "./boardMachine";

/** The tabs. Each page is an invoked actor, so leaving a page stops it and opening it starts it afresh. */
export const appMachine = setup({
  types: {
    events: {} as { type: "tab.board" } | { type: "tab.archive" },
    children: {} as { board: "boardMachine"; archive: "archiveMachine" },
  },
  actors: { boardMachine, archiveMachine },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: {
      invoke: { id: "board", src: "boardMachine" },
      on: { "tab.archive": "archive" },
    },
    archive: {
      invoke: { id: "archive", src: "archiveMachine" },
      on: { "tab.board": "board" },
    },
  },
});
