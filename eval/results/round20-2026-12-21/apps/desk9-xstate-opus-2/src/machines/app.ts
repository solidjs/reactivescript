import { assign, setup } from "xstate";
import type { Hit } from "../api.js";
import { helpMachine, type HelpInput } from "./help";
import { issuesMachine } from "./issues";
import { settingsMachine } from "./settings";

export type AppEvent =
  | { type: "tab.issues" }
  | { type: "tab.help" }
  | { type: "tab.settings" }
  | { type: "related.open"; query: string; hits: Hit[]; hitId: number }
  | { type: "issues.count"; n: number };

/** The tabs. Each page is a child actor that lives only while its tab is open. */
export const appMachine = setup({
  types: {
    context: {} as { openCount: number | null },
    events: {} as AppEvent,
    children: {} as { issues: "issuesMachine"; help: "helpMachine"; settings: "settingsMachine" },
  },
  actors: { issuesMachine, helpMachine, settingsMachine },
}).createMachine({
  id: "app",
  initial: "issues",
  context: { openCount: null },
  on: {
    "issues.count": { actions: assign({ openCount: ({ event }) => event.n }) },
  },
  states: {
    issues: {
      invoke: { id: "issues", src: "issuesMachine" },
      on: {
        "tab.help": "help",
        "tab.settings": "settings",
        "related.open": "help",
      },
    },
    help: {
      invoke: {
        id: "help",
        src: "helpMachine",
        input: ({ event }): HelpInput =>
          event.type === "related.open" ? { query: event.query, hits: event.hits, hitId: event.hitId } : null,
      },
      on: {
        "tab.issues": "issues",
        "tab.settings": "settings",
      },
    },
    settings: {
      invoke: { id: "settings", src: "settingsMachine" },
      on: {
        "tab.issues": "issues",
        "tab.help": "help",
      },
    },
  },
});
