import { useCallback, useRef, useState } from "react";
import { QueryClientProvider, useMutation, type QueryClient } from "@tanstack/react-query";
import { watchMailbox, type Folder, type Row } from "./api";
import { makeClient, useCounts, useFolder, useResults, useThread, useUpdating, useWatch, type Change } from "./mailbox";

const LABEL = { inbox: "Inbox", archive: "Archive" } as const;
type Act = { kind: "unread"; to: boolean } | { kind: "move"; to: Folder };
type Last = { seq: number; text: string; rows: Row[]; undo: Act };
const describe = (a: Act, n: number) =>
  `${n} ${a.kind === "unread" ? (a.to ? "marked unread" : "marked read") : a.to === "archive" ? "archived" : "moved to inbox"}`;
const reverse = (a: Act): Act => (a.kind === "unread" ? { kind: "unread", to: !a.to } : { kind: "move", to: a.to === "archive" ? "inbox" : "archive" });
const changes = (r: Row, a: Act) => (a.kind === "unread" ? r.unread !== a.to : r.folder !== a.to);

export default function App() {
  const [error, setError] = useState("");
  const [last, setLast] = useState<Last | null>(null);
  const [client] = useState<QueryClient>(() => makeClient({
    started: () => setError(""),
    declined: (c, message) => { setError(message); setLast(l => (l?.seq === c.seq ? null : l)); },
  }));
  return (
    <QueryClientProvider client={client}>
      <Mail last={last} setLast={setLast} error={error} />
    </QueryClientProvider>
  );
}

function Mail({ last, setLast, error }: { last: Last | null; setLast: (l: Last | null) => void; error: string }) {
  useWatch(watchMailbox);
  const [folder, setFolder] = useState<Folder>("inbox");
  const [text, setText] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const q = text.trim();

  const counts = useCounts();
  const list = useFolder(folder);
  const closed = useFolder(folder === "inbox" ? "archive" : "inbox");   // both are kept: a thread that moves is then known wherever it goes
  const results = useResults(q);
  const open = useThread(openId);
  const updating = useUpdating();

  const seq = useRef(0);
  const change = useMutation<unknown, Error, Change>({ mutationKey: ["change"] });
  const send = useCallback((a: Act, rows: Row[], describes = true) => {
    const n = ++seq.current;
    change.mutate({ ...a, seq: n, rows } as Change);
    if (describes) setLast({ seq: n, text: describe(a, rows.length), undo: reverse(a),
      // as this change leaves them, which is what undoing it starts from
      rows: rows.map(r => (a.kind === "unread" ? { ...r, unread: a.to } : { ...r, folder: a.to })) });
  }, [change, setLast]);

  const rows = q === "" ? list.rows : results.rows;
  // a row that leaves the list is no longer checked
  if (rows && checked.some(id => !rows.some(r => r.id === id))) setChecked(checked.filter(id => rows.some(r => r.id === id)));
  const chosen = (rows ?? []).filter(r => checked.includes(r.id));
  const onChosen = (a: Act) => { send(a, chosen.filter(r => changes(r, a))); setChecked([]); };
  const bulk = (id: string, label: string, a: Act) => (
    <button type="button" data-testid={id} disabled={!chosen.some(r => changes(r, a))} onClick={() => onChosen(a)}>{label}</button>
  );

  const openRow = (r: Row) => { setOpenId(r.id); if (r.unread) send({ kind: "unread", to: false }, [r], false); };
  const main = q === "" ? list.query : results.query;
  // what failed to come up to date: something on screen that was asked again, or the counts
  const asked = [counts.query, list.query, closed.query, results.query, open.query];
  const stale = asked.find(x => x.isError && (x.data !== undefined || x === counts.query));

  return (
    <>
      <nav>
        {(["inbox", "archive"] as const).map(f => (
          <button key={f} type="button" data-testid={`folder-${f}`} aria-pressed={f === folder}
            onClick={() => { setFolder(f); setText(""); setChecked([]); }}>
            {LABEL[f]}{counts.counts ? ` (${counts.counts[f]})` : ""}
          </button>
        ))}
        <input data-testid="search" type="search" aria-label="Search" value={text} onChange={e => { setText(e.target.value); setChecked([]); }} />
      </nav>
      <p data-testid="status" role="status">
        {updating ? "updating" : stale ? <>can't update: {stale.error!.message} <button type="button" data-testid="retry-update"
          onClick={() => { for (const x of asked) if (x.isError) void x.refetch(); }}>retry</button></> : null}
      </p>
      {error && <p data-testid="change-error" role="alert">change error: {error}</p>}
      <p>
        <span data-testid="selected">{chosen.length} selected</span>{" "}
        {bulk("mark-read", "mark read", { kind: "unread", to: false })}{" "}
        {bulk("mark-unread", "mark unread", { kind: "unread", to: true })}{" "}
        {bulk("archive", "archive", { kind: "move", to: "archive" })}{" "}
        {bulk("to-inbox", "move to inbox", { kind: "move", to: "inbox" })}
      </p>
      {last && (
        <p><span data-testid="last-change">{last.text}</span>{" "}
          <button type="button" data-testid="undo" onClick={() => { send(last.undo, last.rows, false); setLast(null); }}>undo</button></p>
      )}
      <section data-testid="threads">
        {q !== "" && rows && <p data-testid="results-for">results for "{results.q}"</p>}
        {q !== "" && main.isFetching && (main.data === undefined) && <p>searching…</p>}
        {q === "" && !rows && !main.isError && <p>loading</p>}
        {main.isError && main.data === undefined && (main.isFetching ? <p>loading</p>
          : <p>error: {main.error.message} <button type="button" data-testid="retry" onClick={() => void main.refetch()}>retry</button></p>)}
        {rows && rows.length === 0 && <p>nothing here</p>}
        <ul>
          {rows?.map(r => (
            <li key={r.id}>
              <input type="checkbox" data-testid="check" aria-label={`Select ${r.subject}`} checked={checked.includes(r.id)}
                onChange={e => setChecked(e.target.checked ? [...checked, r.id] : checked.filter(id => id !== r.id))} />
              <button type="button" data-testid="row" onClick={() => openRow(r)}>
                {r.unread ? "● " : ""}{r.from} · {r.subject}{q === "" ? "" : ` · in ${r.folder}`}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section data-testid="thread">
        {openId === null ? <p>select a thread</p>
          : open.thread ? (
            <>
              <h2>{open.thread.subject}</h2>
              <p>in {open.thread.folder}</p>
              <ul>{open.thread.messages.map(m => <li key={m.id} data-testid="message">{m.from}: {m.text}</li>)}</ul>
              <button type="button" data-testid="keep-unread" onClick={() => { send({ kind: "unread", to: true }, [open.thread!], false); setOpenId(null); }}>keep unread</button>{" "}
              {open.thread.folder === "inbox" && (
                <button type="button" data-testid="archive-open" onClick={() => { send({ kind: "move", to: "archive" }, [open.thread!]); setOpenId(null); }}>archive</button>
              )}
            </>
          ) : open.query.isError && !open.query.isFetching ? (
            <p>thread error: {open.query.error.message} <button type="button" data-testid="retry-thread" onClick={() => void open.query.refetch()}>retry</button></p>
          ) : <p>loading thread</p>}
      </section>
    </>
  );
}
