import { assign, setup } from "xstate";
import { emptyHelp, helpMachine, type HelpInput } from "./help";
import { issuesMachine } from "./issues";
import { settingsMachine } from "./settings";

export type Page = "issues" | "help" | "settings";

type AppEvent =
  | { type: "tab"; page: Page }
  | { type: "issues.openCount"; count: number }
  | { type: "related.open"; help: HelpInput };

/**
 * The tabs. Each page is an actor invoked by its state, so leaving a page stops it and
 * opening it again starts a fresh one. Only the open-issue count outlives the pages.
 */
export const appMachine = setup({
  types: {
    context: {} as { openCount: number | null; help: HelpInput },
    events: {} as AppEvent,
    children: {} as { issues: "issues"; help: "help"; settings: "settings" },
  },
  actors: {
    issues: issuesMachine,
    help: helpMachine,
    settings: settingsMachine,
  },
  guards: {
    toIssues: ({ event }) => event.type === "tab" && event.page === "issues",
    toHelp: ({ event }) => event.type === "tab" && event.page === "help",
    toSettings: ({ event }) => event.type === "tab" && event.page === "settings",
  },
}).createMachine({
  id: "app",
  initial: "issues",
  context: { openCount: null, help: emptyHelp },
  on: {
    "issues.openCount": { actions: assign({ openCount: ({ event }) => event.count }) },
  },
  states: {
    issues: {
      invoke: { id: "issues", src: "issues" },
      on: {
        tab: [
          { guard: "toHelp", target: "help", actions: assign({ help: emptyHelp }) },
          { guard: "toSettings", target: "settings" },
        ],
        "related.open": { target: "help", actions: assign({ help: ({ event }) => event.help }) },
      },
    },
    help: {
      invoke: { id: "help", src: "help", input: ({ context }) => context.help },
      on: {
        tab: [
          { guard: "toIssues", target: "issues" },
          { guard: "toSettings", target: "settings" },
        ],
      },
    },
    settings: {
      invoke: { id: "settings", src: "settings" },
      on: {
        tab: [
          { guard: "toIssues", target: "issues" },
          { guard: "toHelp", target: "help", actions: assign({ help: emptyHelp }) },
        ],
      },
    },
  },
});
