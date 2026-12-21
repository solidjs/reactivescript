import { assign, setup } from "xstate";
import type { HelpSeed } from "./help";

/**
 * The app shell: which page is open. Leaving a page unmounts it, so its
 * machine (and everything it held) is discarded.
 */
export const deskMachine = setup({
  types: {
    context: {} as { helpSeed: HelpSeed | null },
    events: {} as
      | { type: "GO"; page: "issues" | "help" | "settings" }
      | { type: "OPEN_HELP"; seed: HelpSeed },
  },
}).createMachine({
  id: "desk",
  initial: "issues",
  context: { helpSeed: null },
  states: { issues: {}, help: {}, settings: {} },
  on: {
    GO: [
      {
        guard: ({ event }) => event.page === "help",
        target: ".help",
        actions: assign({ helpSeed: () => null }),
      },
      {
        guard: ({ event }) => event.page === "settings",
        target: ".settings",
        actions: assign({ helpSeed: () => null }),
      },
      { target: ".issues", actions: assign({ helpSeed: () => null }) },
    ],
    OPEN_HELP: {
      target: ".help",
      actions: assign({ helpSeed: ({ event }) => event.seed }),
    },
  },
});
