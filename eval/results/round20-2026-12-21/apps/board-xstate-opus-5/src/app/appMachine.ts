import { setup } from "xstate";
import { archiveMachine } from "../archive/archiveMachine";
import { boardMachine } from "../board/boardMachine";

/** The tabs. Each page is an actor that lives only while its tab is open, so leaving a page discards it. */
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
