import type { Column } from "../api.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];

export const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };

/** the Doing column holds at most this many cards (the server enforces it too) */
export const WIP_LIMIT = 3;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
