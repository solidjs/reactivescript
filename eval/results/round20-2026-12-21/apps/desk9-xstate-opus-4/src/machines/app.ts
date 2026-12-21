import { assign, setup } from "xstate";
import { helpMachine, type HelpInput } from "./help";
import { issuesMachine, type IssuesParentEvent } from "./issues";
import { settingsMachine } from "./settings";

type Context = {
  /** the number of open issues the issues page last showed; null until they have loaded once */
  openCount: number | null;
  /** how the help page starts the next time it opens */
  helpStart: HelpInput;
};

const EMPTY_HELP: HelpInput = { query: "", hitId: null };

type Event = { type: "tab.issues" } | { type: "tab.help" } | { type: "tab.settings" } | IssuesParentEvent;

export const appMachine = setup({
  types: {
    context: {} as Context,
    events: {} as Event,
    children: {} as { issuesPage: "issuesPage"; helpPage: "helpPage"; settingsPage: "settingsPage" },
  },
  actors: { issuesPage: issuesMachine, helpPage: helpMachine, settingsPage: settingsMachine },
}).createMachine({
  id: "app",
  context: { openCount: null, helpStart: EMPTY_HELP },
  initial: "issues",
  on: {
    openCount: { actions: assign(({ event }) => ({ openCount: event.n })) },
  },
  states: {
    issues: {
      invoke: { id: "issuesPage", src: "issuesPage" },
      on: {
        "tab.help": { target: "help", actions: assign({ helpStart: EMPTY_HELP }) },
        "tab.settings": "settings",
        "help.openRelated": {
          target: "help",
          actions: assign(({ event }) => ({ helpStart: { query: event.query, hitId: event.hitId } })),
        },
      },
    },
    help: {
      invoke: { id: "helpPage", src: "helpPage", input: ({ context }) => context.helpStart },
      on: {
        "tab.issues": "issues",
        "tab.settings": "settings",
      },
    },
    settings: {
      invoke: { id: "settingsPage", src: "settingsPage" },
      on: {
        "tab.issues": "issues",
        "tab.help": { target: "help", actions: assign({ helpStart: EMPTY_HELP }) },
      },
    },
  },
});
