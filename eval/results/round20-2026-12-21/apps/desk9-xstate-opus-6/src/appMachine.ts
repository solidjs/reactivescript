import { assign, setup } from "xstate";
import { emptyHelp, helpMachine } from "./helpMachine";
import { issuesMachine, type IssuesParentEvent } from "./issuesMachine";
import { settingsMachine } from "./settingsMachine";

export type AppEvent =
  | { type: "tab.issues" }
  | { type: "tab.help" }
  | { type: "tab.settings" }
  | IssuesParentEvent;

/**
 * The tabs. Each page is an actor invoked by its tab's state, so leaving a tab
 * stops the page (and everything it asked) and opening it again starts it fresh.
 */
export const appMachine = setup({
  types: {
    context: {} as { openCount: number | null },
    events: {} as AppEvent,
    children: {} as { issues: "issuesPage"; help: "helpPage"; settings: "settingsPage" },
  },
  actors: { issuesPage: issuesMachine, helpPage: helpMachine, settingsPage: settingsMachine },
}).createMachine({
  id: "app",
  context: { openCount: null },
  initial: "issues",
  on: {
    "issues.count": { actions: assign({ openCount: ({ event }) => event.count }) },
  },
  states: {
    issues: {
      invoke: { id: "issues", src: "issuesPage" },
      on: {
        "tab.help": "help",
        "tab.settings": "settings",
        "help.openRelated": "help",
      },
    },
    help: {
      invoke: {
        id: "help",
        src: "helpPage",
        input: ({ event }) =>
          event.type === "help.openRelated"
            ? { query: event.query, hits: event.hits, selectedId: event.selectedId }
            : emptyHelp,
      },
      on: {
        "tab.issues": "issues",
        "tab.settings": "settings",
      },
    },
    settings: {
      invoke: { id: "settings", src: "settingsPage" },
      on: {
        "tab.issues": "issues",
        "tab.help": "help",
      },
    },
  },
});
