// The mailbox, as TanStack Query keeps it. The server's answers are the queries under ["mail"]; every change is a
// mutation under ["change"] whose variables say what it does. What the app shows is the server's answers with the
// changes still in the air laid over them, in the order they were made ("optimistic updates via the UI"). A change
// that is accepted is written into every cached answer and everything is asked again; a declined one just ends. The
// server handles changes in the order they were made, so one accepted before an earlier one is still laid over it.
import { useEffect, useState } from "react";
import { QueryClient, useIsFetching, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchCounts, fetchThread, fetchThreads, moveThreads, searchThreads, setUnread, type Folder, type Message, type Row } from "./api";

/** `rows` are the threads as shown when the change was made: a thread that moves must show where it goes */
export type Change = { seq: number; rows: Row[] } & ({ kind: "unread"; to: boolean } | { kind: "move"; to: Folder });
type Counts = { inbox: number; archive: number };
type Results = { q: string; rows: Row[] };
type Thread = Row & { messages: Message[] };

const ids = (c: Change) => c.rows.map(r => r.id);
const changed = <T extends Row>(r: T, c: Change): T =>
  !c.rows.some(x => x.id === r.id) ? r : c.kind === "unread" ? { ...r, unread: c.to } : { ...r, folder: c.to };
const all = <T extends Row>(r: T, cs: Change[]): T => cs.reduce(changed, r);

type Known = (id: number) => Row | undefined;
/** a folder's rows with `cs` applied: threads leave it, and others join it. `known` finds a thread as the server last
 *  answered it. */
function inFolder(rows: Row[], folder: Folder, cs: Change[], known: Known): Row[] {
  const extra = new Map(cs.flatMap(c => c.rows).filter(r => !rows.some(x => x.id === r.id)).map(r => [r.id, known(r.id) ?? r]));
  return [...rows, ...extra.values()].map(r => all(r, cs)).filter(r => r.folder === folder).sort((a, b) => b.at - a.at);
}

const unreadIn = (r: Row, f: Folder) => (r.unread && r.folder === f ? 1 : 0);
/** the server's counts with `cs` applied */
function countsWith(counts: Counts, cs: Change[], known: Known): Counts {
  const before = new Map<number, Row>();
  for (const r of cs.flatMap(c => c.rows)) if (!before.has(r.id)) before.set(r.id, known(r.id) ?? r);
  const out = { ...counts };
  for (const r of before.values()) for (const f of ["inbox", "archive"] as const) out[f] += unreadIn(all(r, cs), f) - unreadIn(r, f);
  return out;
}

function knownIn(client: QueryClient): Known {
  const found = new Map<number, Row>();
  for (const [, rows] of client.getQueriesData<Row[]>({ queryKey: ["mail", "folder"] })) for (const r of rows ?? []) found.set(r.id, r);
  for (const [, res] of client.getQueriesData<Results>({ queryKey: ["mail", "search"] })) for (const r of res?.rows ?? []) if (!found.has(r.id)) found.set(r.id, r);
  for (const [, t] of client.getQueriesData<Thread>({ queryKey: ["mail", "thread"] })) if (t && !found.has(t.id)) found.set(t.id, t);
  return (id: number) => found.get(id);
}

type Sent = { status: string; c: Change };
const overlap = (a: Change, b: Change) => a.rows.some(r => b.rows.some(x => x.id === r.id));
/** the changes to lay over the server's answers: those waiting, and those accepted before an earlier one they overlap */
const toShow = (sent: Sent[]) => sent.filter((m, i) =>
  m.status === "pending" || (m.status === "success" && sent.slice(0, i).some(e => e.status === "pending" && overlap(e.c, m.c)))).map(m => m.c);

/** ask for everything on screen again. An answer on its way was asked before the news, so it is dropped: invalidating
 *  alone would do that only for a query that has data, and let a first answer land stale. */
function askAgain(client: QueryClient) {
  void client.cancelQueries({ queryKey: ["mail"] });
  void client.invalidateQueries({ queryKey: ["mail"] });
}

export type Hooks = { started: (c: Change) => void; declined: (c: Change, message: string) => void };
export function makeClient(hooks: Hooks) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  client.setMutationDefaults(["change"], {
    mutationFn: (c: Change) => (c.kind === "unread" ? setUnread(ids(c), c.to) : moveThreads(ids(c), c.to)),
    onMutate: (c: Change) => hooks.started(c),
    onSuccess: (_: unknown, c: Change) => {
      const known = knownIn(client);
      // with the later ones already accepted: they win, whichever answer arrives first
      const cs = [c, ...client.getMutationCache().findAll({ mutationKey: ["change"], status: "success" })
        .map(m => m.state.variables as Change).filter(o => o.seq > c.seq && overlap(o, c))];
      client.setQueryData<Counts>(["mail", "counts"], n => n && countsWith(n, cs, known));
      for (const f of ["inbox", "archive"] as const) client.setQueryData<Row[]>(["mail", "folder", f], rows => rows && inFolder(rows, f, cs, known));
      client.setQueriesData<Results>({ queryKey: ["mail", "search"] }, res => res && { ...res, rows: res.rows.map(r => all(r, cs)) });
      client.setQueriesData<Thread>({ queryKey: ["mail", "thread"] }, t => t && all(t, cs));
    },
    onError: (e: Error, c: Change) => hooks.declined(c, e.message),
    onSettled: () => askAgain(client),
  });
  return client;
}

const useWaiting = () => toShow(
  useMutationState({ filters: { mutationKey: ["change"] }, select: (m): Sent => ({ status: m.state.status, c: m.state.variables as Change }) }));

export function useCounts() {
  const client = useQueryClient(), waiting = useWaiting();
  const query = useQuery({ queryKey: ["mail", "counts"], queryFn: fetchCounts });
  return { query, counts: query.data && countsWith(query.data, waiting, knownIn(client)) };
}
export function useFolder(folder: Folder) {
  const client = useQueryClient(), waiting = useWaiting();
  const query = useQuery({ queryKey: ["mail", "folder", folder], queryFn: () => fetchThreads(folder) });
  return { query, rows: query.data && inFolder(query.data, folder, waiting, knownIn(client)) };
}
/** the newest results, and the query they answer: the previous ones stay until the next arrive. They are read from the
 *  cache, so a change accepted meanwhile is in them too. */
export function useResults(q: string) {
  const waiting = useWaiting();
  const ask = (q: string) => ({ queryKey: ["mail", "search", q], queryFn: async (): Promise<Results> => ({ q, rows: await searchThreads(q) }) });
  const query = useQuery({ ...ask(q), enabled: q !== "" });
  const [last, setLast] = useState("");
  const before = useQuery({ ...ask(last), enabled: false });
  if (q === "" ? last !== "" : query.data && last !== q) setLast(q);
  const now = q === "" ? undefined : query.data ?? before.data;
  return { query, q: now?.q, rows: now?.rows.map(r => all(r, waiting)) };
}
export function useThread(id: number | null) {
  const waiting = useWaiting();
  const query = useQuery({ queryKey: ["mail", "thread", id], queryFn: () => fetchThread(id!), enabled: id !== null });
  return { query, thread: query.data && all(query.data, waiting) };
}
/** something already on screen is being asked again */
export const useUpdating = () => useIsFetching({ queryKey: ["mail"], predicate: q => q.state.data !== undefined }) > 0;

export function useWatch(watch: (f: () => void) => () => void) {
  const client = useQueryClient();
  useEffect(() => watch(() => askAgain(client)), [client, watch]);
}
