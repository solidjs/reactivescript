import { assign, sendTo, setup, spawnChild } from "xstate";
import * as api from "../api.js";
import { helpMachine, type HelpInput } from "./help";
import { issuesMachine, type IssuesToApp, type Origin } from "./issues";
import { requestMachine, type Fail, type Ok } from "./request";
import { settingsMachine } from "./settings";

type CloseArgs = { id: number; origin: Origin };

export type PendingClose = { opId: number; id: number };

export type AppContext = {
  /** the ids of the open issues as the issues page last loaded them; null until they have loaded once */
  openIds: number[] | null;
  /** closes in flight. They belong to the app, not the issues page, so the count follows them on every page. */
  closes: PendingClose[];
  seq: number;
  helpInput: HelpInput;
};

export type AppEvent =
  | { type: "tab.issues" }
  | { type: "tab.help" }
  | { type: "tab.settings" }
  | { type: "related.open"; query: string; hitId: number }
  | IssuesToApp
  | Ok<"close", CloseArgs, { id: number }>
  | Fail<"close", CloseArgs>;

/** The number the issues tab shows, or null before the open issues have loaded once. */
export function openCount(context: AppContext): number | null {
  if (context.openIds === null) return null;
  return context.openIds.filter(id => !context.closes.some(c => c.id === id)).length;
}

const EMPTY_HELP: HelpInput = { query: "", selectedId: null };

export const appMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
    children: {} as { issuesPage: "issuesPage"; helpPage: "helpPage"; settingsPage: "settingsPage" },
  },
  actors: {
    issuesPage: issuesMachine,
    helpPage: helpMachine,
    settingsPage: settingsMachine,
    close: requestMachine("close", (a: CloseArgs) => api.closeIssue(a.id)),
  },
}).createMachine({
  id: "app",
  context: { openIds: null, closes: [], seq: 0, helpInput: EMPTY_HELP },
  initial: "issues",
  on: {
    "openIssues.loaded": { actions: assign({ openIds: ({ event }) => event.ids }) },
    "close.request": {
      actions: [
        assign(({ context, event }) => ({
          seq: context.seq + 1,
          closes: [...context.closes, { opId: context.seq + 1, id: event.id }],
        })),
        spawnChild("close", {
          input: ({ context, event }) => ({
            opId: context.seq,
            args: { id: (event as CloseArgs).id, origin: (event as CloseArgs).origin },
          }),
        }),
      ],
    },
    "close.ok": {
      actions: assign(({ context, event }) => ({
        closes: context.closes.filter(c => c.opId !== event.opId),
        openIds: context.openIds && context.openIds.filter(id => id !== event.args.id),
      })),
    },
    "close.fail": {
      actions: assign(({ context, event }) => ({ closes: context.closes.filter(c => c.opId !== event.opId) })),
    },
  },
  states: {
    issues: {
      invoke: { id: "issuesPage", src: "issuesPage" },
      on: {
        "tab.help": { target: "help", actions: assign({ helpInput: EMPTY_HELP }) },
        "tab.settings": { target: "settings" },
        "related.open": {
          target: "help",
          actions: assign({ helpInput: ({ event }) => ({ query: event.query, selectedId: event.hitId }) }),
        },
        // while the issues page is open, it hears how its closes end
        "close.ok": {
          actions: [
            assign(({ context, event }) => ({
              closes: context.closes.filter(c => c.opId !== event.opId),
              openIds: context.openIds && context.openIds.filter(id => id !== event.args.id),
            })),
            sendTo("issuesPage", ({ event }) => ({ type: "issue.closed" as const, id: event.args.id })),
          ],
        },
        "close.fail": {
          actions: [
            assign(({ context, event }) => ({ closes: context.closes.filter(c => c.opId !== event.opId) })),
            sendTo("issuesPage", ({ event }) => ({
              type: "issue.closeDeclined" as const,
              id: event.args.id,
              origin: event.args.origin,
              message: event.message,
            })),
          ],
        },
      },
    },
    help: {
      invoke: { id: "helpPage", src: "helpPage", input: ({ context }) => context.helpInput },
      on: {
        "tab.issues": { target: "issues" },
        "tab.settings": { target: "settings" },
      },
    },
    settings: {
      invoke: { id: "settingsPage", src: "settingsPage" },
      on: {
        "tab.issues": { target: "issues" },
        "tab.help": { target: "help", actions: assign({ helpInput: EMPTY_HELP }) },
      },
    },
  },
});
