import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from "./api.js";
import type { Column } from "./api.js";

/** Every write (and column refresh) the app sends to the server, as plain data. */
export type Request =
  | { name: "fetchCards"; column: Column }
  | { name: "moveCard"; id: number; column: Column; index: number }
  | { name: "renameCard"; id: number; title: string }
  | { name: "addCard"; column: Column; title: string }
  | { name: "archiveCard"; id: number }
  | { name: "toggleItem"; cardId: number; itemId: number; done: boolean }
  | { name: "addItem"; cardId: number; text: string }
  | { name: "restoreCard"; id: number };

export function callServer(request: Request): Promise<unknown> {
  switch (request.name) {
    case "fetchCards":
      return fetchCards(request.column);
    case "moveCard":
      return moveCard(request.id, request.column, request.index);
    case "renameCard":
      return renameCard(request.id, request.title);
    case "addCard":
      return addCard(request.column, request.title);
    case "archiveCard":
      return archiveCard(request.id);
    case "toggleItem":
      return toggleItem(request.cardId, request.itemId, request.done);
    case "addItem":
      return addItem(request.cardId, request.text);
    case "restoreCard":
      return restoreCard(request.id);
  }
}
