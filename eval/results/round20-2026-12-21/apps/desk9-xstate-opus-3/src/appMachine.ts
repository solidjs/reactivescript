import { assign, setup } from "xstate";
import { issuesMachine } from "./issuesMachine";
import { EMPTY_HELP, helpMachine, type HelpInput } from "./helpMachine";
import { settingsMachine } from "./settingsMachine";

type AppEvent =
  | { type: "tab.issues" }
  | { type: "tab.help" }
  | { type: "tab.settings" }
  /** from the issues page: the open-issue count as its open list shows it */
  | { type: "issues.count"; count: number | null }
  /** from the issues page: a related help hit was opened */
  | { type: "help.related"; input: HelpInput };

/**
 * The tabs. Each page is an actor invoked while its tab is open, so leaving a page stops it (and drops whatever it
 * was waiting for) and opening it again starts it afresh.
 */
export const appMachine = setup({
  types: {
    context: {} as { openCount: number | null; helpInput: HelpInput },
    events: {} as AppEvent,
    children: {} as { issues: "issuesMachine"; help: "helpMachine"; settings: "settingsMachine" },
  },
  actors: { issuesMachine, helpMachine, settingsMachine },
}).createMachine({
  id: "app",
  initial: "issues",
  context: { openCount: null, helpInput: EMPTY_HELP },
  on: {
    "issues.count": {
      guard: ({ context, event }) => event.count !== null && event.count !== context.openCount,
      actions: assign({ openCount: ({ event }) => event.count }),
    },
  },
  states: {
    issues: {
      invoke: { id: "issues", src: "issuesMachine" },
      on: {
        "tab.help": { target: "help", actions: assign({ helpInput: EMPTY_HELP }) },
        "tab.settings": "settings",
        "help.related": { target: "help", actions: assign({ helpInput: ({ event }) => event.input }) },
      },
    },
    help: {
      invoke: { id: "help", src: "helpMachine", input: ({ context }) => context.helpInput },
      on: {
        "tab.issues": "issues",
        "tab.settings": "settings",
      },
    },
    settings: {
      invoke: { id: "settings", src: "settingsMachine" },
      on: {
        "tab.issues": "issues",
        "tab.help": { target: "help", actions: assign({ helpInput: EMPTY_HELP }) },
      },
    },
  },
});
