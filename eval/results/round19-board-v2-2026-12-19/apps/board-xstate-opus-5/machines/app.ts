import { setup } from "xstate";
import { archiveMachine } from "./archive";
import { boardMachine } from "./board";

/** The two pages. Each page's machine lives only while its page is open, so leaving a page discards it. */
export const appMachine = setup({
  types: {
    events: {} as { type: "open.board" } | { type: "open.archive" },
    children: {} as { board: "boardMachine"; archive: "archiveMachine" },
  },
  actors: { boardMachine, archiveMachine },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: {
      invoke: { id: "board", src: "boardMachine" },
      on: { "open.archive": "archive" },
    },
    archive: {
      invoke: { id: "archive", src: "archiveMachine" },
      on: { "open.board": "board" },
    },
  },
});
