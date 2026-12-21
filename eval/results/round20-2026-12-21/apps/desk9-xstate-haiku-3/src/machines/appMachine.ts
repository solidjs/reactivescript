import { assign, setup } from "xstate";
import { EMPTY_HELP_SEED, type HelpSeed } from "./helpMachine";

export interface AppContext {
  openCount: number | undefined;
  helpSeed: HelpSeed;
}

export type AppEvent =
  | { type: "tab.issues" }
  | { type: "tab.help" }
  | { type: "tab.settings" }
  | { type: "count.set"; count: number }
  | { type: "help.open"; query: string; id: number };

/** the tabs; a page is discarded when another tab opens, so only the open-issue count lives here */
export const appMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
  },
}).createMachine({
  id: "app",
  initial: "issues",
  context: { openCount: undefined, helpSeed: EMPTY_HELP_SEED },
  on: {
    "count.set": {
      actions: assign({ openCount: ({ event }) => event.count }),
    },
  },
  states: {
    issues: {
      on: {
        "tab.help": {
          target: "help",
          actions: assign({ helpSeed: () => EMPTY_HELP_SEED }),
        },
        "tab.settings": { target: "settings" },
        "help.open": {
          target: "help",
          actions: assign({
            helpSeed: ({ event }) => ({ query: event.query, hitId: event.id }),
          }),
        },
      },
    },
    help: {
      on: {
        "tab.issues": { target: "issues" },
        "tab.settings": { target: "settings" },
      },
    },
    settings: {
      on: {
        "tab.issues": { target: "issues" },
        "tab.help": {
          target: "help",
          actions: assign({ helpSeed: () => EMPTY_HELP_SEED }),
        },
      },
    },
  },
});
