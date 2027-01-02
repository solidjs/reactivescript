import { memo, useEffect, useState, useSyncExternalStore } from "react";
import type { Folder, Row } from "./api.js";
import { Mailbox } from "./mailbox";
import type { Action, Snapshot } from "./mailbox";
import { css } from "./styles";

const ACTIONS: [Action, string][] = [
  ["mark-read", "Mark read"], ["mark-unread", "Mark unread"], ["archive", "Archive"], ["to-inbox", "Move to inbox"],
];

export default function App() {
  const [mailbox] = useState(() => new Mailbox());
  const s = useSyncExternalStore(mailbox.subscribe, mailbox.getSnapshot);
  useEffect(() => mailbox.start(), [mailbox]);

  return (
    <div className="app">
      <style>{css}</style>
      <header>
        <nav aria-label="Folders">
          <FolderButton folder="inbox" name="Inbox" s={s} onOpen={mailbox.openFolder} />
          <FolderButton folder="archive" name="Archive" s={s} onOpen={mailbox.openFolder} />
        </nav>
        <input
          data-testid="search" type="text" aria-label="Search threads" placeholder="Search" autoComplete="off"
          value={s.query} onChange={e => mailbox.setQuery(e.target.value)}
        />
        <div className="notice" role="status">
          {(s.updating || s.updateError !== null) && (
            <span data-testid="status">
              {s.updateError !== null && `can't update: ${s.updateError} `}
              {s.updating && "updating…"}
            </span>
          )}
          {s.updateError !== null && <button data-testid="retry-update" onClick={mailbox.retryUpdate}>Try again</button>}
        </div>
      </header>

      <div className="notice" role="alert">
        {s.changeError !== null && <span data-testid="change-error" className="error">change error: {s.changeError}</span>}
      </div>
      <div className="notice" role="status">
        {s.lastChange !== null && (
          <>
            <span data-testid="last-change">{s.lastChange}</span>
            <button data-testid="undo" onClick={mailbox.undo}>Undo</button>
          </>
        )}
      </div>

      <main>
        <section aria-label="Threads">
          <div className="bar">
            <span data-testid="selected">{s.checked.size} selected</span>
            {ACTIONS.map(([action, label]) => (
              <button key={action} data-testid={action} disabled={!s.targets[action].length} onClick={() => mailbox.act(action)}>
                {label}
              </button>
            ))}
          </div>
          <div className="notice" role="status">
            {s.resultsFor !== null && <span data-testid="results-for">{`results for "${s.resultsFor}"`}</span>}
            {s.searching && <span>searching…</span>}
          </div>
          <Threads s={s} mailbox={mailbox} />
        </section>
        <OpenThread open={s.open} mailbox={mailbox} />
      </main>
    </div>
  );
}

function FolderButton({ folder, name, s, onOpen }: { folder: Folder; name: string; s: Snapshot; onOpen: (f: Folder) => void }) {
  return (
    <button data-testid={`folder-${folder}`} aria-current={s.folder === folder ? "page" : undefined} onClick={() => onOpen(folder)}>
      {s.counts ? `${name} (${s.counts[folder]})` : name}
    </button>
  );
}

function Threads({ s, mailbox }: { s: Snapshot; mailbox: Mailbox }) {
  if (s.rowsError !== null) {
    return (
      <div data-testid="threads">
        <p className="error" role="alert">error: {s.rowsError}</p>
        <button data-testid="retry" onClick={mailbox.retryRows}>Try again</button>
      </div>
    );
  }
  if (!s.rows) return <div data-testid="threads"><p>loading</p></div>;
  if (!s.rows.length) return <div data-testid="threads"><p>nothing here</p></div>;
  return (
    <div data-testid="threads">
      <ul>
        {s.rows.map(row => (
          <ThreadRow
            key={row.id} row={row} found={s.resultsFor !== null} checked={s.checked.has(row.id)} current={s.open?.id === row.id}
            onCheck={mailbox.check} onOpen={mailbox.openThread}
          />
        ))}
      </ul>
    </div>
  );
}

type ThreadRowProps = {
  row: Row; found: boolean; checked: boolean; current: boolean;
  onCheck: (id: number, on: boolean) => void; onOpen: (id: number) => void;
};
const ThreadRow = memo(function ThreadRow({ row, found, checked, current, onCheck, onOpen }: ThreadRowProps) {
  return (
    <li className={current ? "current" : undefined}>
      <input
        data-testid="check" type="checkbox" aria-label={`Select ${row.from}: ${row.subject}`}
        checked={checked} onChange={e => onCheck(row.id, e.target.checked)}
      />
      <button data-testid="row" className={row.unread ? "row unread" : "row"} onClick={() => onOpen(row.id)}>
        {`${row.unread ? "● " : ""}${row.from} · ${row.subject}${found ? ` · in ${row.folder}` : ""}`}
      </button>
    </li>
  );
});

function OpenThread({ open, mailbox }: { open: Snapshot["open"]; mailbox: Mailbox }) {
  return (
    <section aria-label="Open thread">
      {open && (
        <div className="bar">
          <button data-testid="keep-unread" onClick={mailbox.keepUnread}>Keep unread</button>
          {open.row.folder === "inbox" && <button data-testid="archive-open" onClick={mailbox.archiveOpen}>Archive</button>}
        </div>
      )}
      <div data-testid="thread">
        {!open ? <p>select a thread</p>
          : open.messages ? (
            <>
              <h2>{open.row.subject}</h2>
              <p>in {open.row.folder}</p>
              {open.messages.map(m => <p key={m.id} data-testid="message" className="message">{`${m.from}: ${m.text}`}</p>)}
            </>
          ) : open.error !== null ? (
            <>
              <p className="error" role="alert">thread error: {open.error}</p>
              <button data-testid="retry-thread" onClick={mailbox.retryThread}>Try again</button>
            </>
          ) : <p>loading thread</p>}
      </div>
    </section>
  );
}
