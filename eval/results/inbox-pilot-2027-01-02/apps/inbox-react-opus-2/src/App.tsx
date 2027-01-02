import { useEffect, useState, useSyncExternalStore } from "react";
import type { Folder } from "./api";
import { MailboxStore, type BulkAction, type View } from "./mailbox";
import { css } from "./styles";

const FOLDERS: [Folder, string][] = [["inbox", "Inbox"], ["archive", "Archive"]];
const BULK: [BulkAction, string][] = [
  ["mark-read", "Mark read"], ["mark-unread", "Mark unread"], ["archive", "Archive"], ["to-inbox", "Move to inbox"],
];

export default function App() {
  const [store] = useState(() => new MailboxStore());
  const view = useSyncExternalStore(store.subscribe, store.getView);
  useEffect(() => store.start(), [store]);

  return (
    <div className="mail">
      <style href="mail" precedence="default">{css}</style>
      <header>
        <nav aria-label="Folders">
          {FOLDERS.map(([f, name]) => (
            <button key={f} type="button" data-testid={`folder-${f}`} aria-current={view.folder === f ? "page" : undefined}
              onClick={() => store.openFolder(f)}>
              {view.unread[f] === null ? name : `${name} (${view.unread[f]})`}
            </button>
          ))}
        </nav>
        <input type="search" data-testid="search" aria-label="Search mail" placeholder="Search mail" value={view.query}
          onChange={e => store.search(e.target.value)} />
        <Notices store={store} view={view} />
      </header>
      <main>
        <List store={store} view={view} />
        <Thread store={store} open={view.open} />
      </main>
    </div>
  );
}

function Notices({ store, view }: { store: MailboxStore; view: View }) {
  return (
    <div className="notices">
      <div data-testid="status" role="status">
        {view.updateError !== null && (
          <>
            <span className="error">{`can't update: ${view.updateError}`}</span>{" "}
            <button type="button" data-testid="retry-update" onClick={store.retryUpdate}>Try again</button>{" "}
          </>
        )}
        {view.updating && <span className="quiet">updating…</span>}
      </div>
      <div role="alert">
        {view.changeError !== null && <span className="error" data-testid="change-error">{`change error: ${view.changeError}`}</span>}
      </div>
      <div role="status">
        {view.lastChange !== null && (
          <>
            <span data-testid="last-change">{view.lastChange}</span>{" "}
            <button type="button" data-testid="undo" onClick={store.undo}>Undo</button>
          </>
        )}
      </div>
    </div>
  );
}

function List({ store, view }: { store: MailboxStore; view: View }) {
  const { rows, listError } = view;
  return (
    <section aria-label="Threads">
      <div className="bar">
        <span data-testid="selected">{`${view.checked.size} selected`}</span>
        {BULK.map(([action, label]) => (
          <button key={action} type="button" data-testid={action} disabled={!view.can[action]}
            onClick={() => store.changeChecked(action)}>{label}</button>
        ))}
      </div>
      {view.query !== "" && (
        <div className="bar quiet">
          {view.resultsFor !== null && <span data-testid="results-for">{`results for "${view.resultsFor}"`}</span>}
          {view.searching && <span role="status">searching…</span>}
        </div>
      )}
      <div data-testid="threads" aria-busy={rows === null && listError === null}>
        {listError !== null ? (
          <p>
            <span className="error" role="alert">{`error: ${listError}`}</span>{" "}
            <button type="button" data-testid="retry" onClick={store.retryList}>Try again</button>
          </p>
        ) : rows === null ? (
          <p className="quiet">loading</p>
        ) : rows.length === 0 ? (
          <p className="quiet">nothing here</p>
        ) : (
          <ul>
            {rows.map(r => (
              <li key={r.id} className={r.unread ? "unread" : undefined}>
                <input type="checkbox" data-testid="check" aria-label={`Select ${r.from}, ${r.subject}`}
                  checked={view.checked.has(r.id)} onChange={e => store.check(r.id, e.target.checked)} />
                <button type="button" data-testid="row" aria-current={view.open?.row.id === r.id || undefined}
                  onClick={() => store.open(r.id)}>
                  {`${r.unread ? "● " : ""}${r.from} · ${r.subject}${view.query !== "" ? ` · in ${r.folder}` : ""}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Thread({ store, open }: { store: MailboxStore; open: View["open"] }) {
  if (!open) return <section data-testid="thread" aria-label="Open thread"><p className="quiet">select a thread</p></section>;
  const { row, messages, error } = open;
  return (
    <section data-testid="thread" aria-label="Open thread">
      <div className="bar">
        <button type="button" data-testid="keep-unread" onClick={store.keepUnread}>Keep unread</button>
        {row.folder === "inbox" && (
          <button type="button" data-testid="archive-open" onClick={store.archiveOpen}>Archive</button>
        )}
      </div>
      {error !== null ? (
        <p>
          <span className="error" role="alert">{`thread error: ${error}`}</span>{" "}
          <button type="button" data-testid="retry-thread" onClick={store.retryThread}>Try again</button>
        </p>
      ) : messages === null ? (
        <p className="quiet">loading thread</p>
      ) : (
        <>
          <h2>{row.subject}</h2>
          <p className="quiet">{`in ${row.folder}`}</p>
          {messages.map(m => <p key={m.id} className="message" data-testid="message">{`${m.from}: ${m.text}`}</p>)}
        </>
      )}
    </section>
  );
}
