import { flight } from "./flights.js";

export const fetchThreads = folder => flight("fetchThreads", [folder]);
export const fetchCounts = () => flight("fetchCounts", []);
export const searchThreads = q => flight("searchThreads", [q]);
export const fetchThread = id => flight("fetchThread", [id]);
export const setUnread = (ids, unread) => flight("setUnread", [ids, unread]);
export const moveThreads = (ids, folder) => flight("moveThreads", [ids, folder]);

const watchers = new Set();
export const watchMailbox = onChange => {
  const w = () => onChange();
  watchers.add(w);
  return () => { watchers.delete(w); };
};
globalThis.__mailbox = { changed: () => { for (const w of [...watchers]) w(); }, watchers: () => watchers.size };
