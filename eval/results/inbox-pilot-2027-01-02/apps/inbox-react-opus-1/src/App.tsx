import { memo, useEffect, useState, useSyncExternalStore } from "react";
import type { Folder } from "./api.js";
import { MailboxStore } from "./mailbox";
import type { Action, View } from "./mailbox";
import { css } from "./styles";

const FOLDERS: { folder: Folder; name: string }[] = [
  { folder: "inbox", name: "Inbox" },
  { folder: "archive", name: "Archive" },
];
const BUTTONS: { action: Action; label: string }[] = [
  { action: "mark-read", label: "Mark read" },
  { action: "mark-unread", label: "Mark unread" },
  { action: "archive", label: "Archive" },
  { action: "to-inbox", label: "Move to inbox" },
];

export default function App() {
  const [store] = useState(() => new MailboxStore());
  const view = useSyncExternalStore(store.subscribe, store.getView);
  useEffect(() => store.start(), [store]);

  return (
    <div className="app">
      <style>{css}</style>
      <header>
        <nav aria-label="Folders">
          {FOLDERS.map(({ folder, name }) => (
            <button key={folder} type="button" data-testid={`folder-${folder}`}
              aria-current={view.folder === folder && !view.query ? "page" : undefined}
              onClick={() => store.openFolder(folder)}>
              {view.counts ? `${name} (${view.counts[folder]})` : name}
            </button>
          ))}
        </nav>
        <input type="text" data-testid="search" aria-label="Search mail" placeholder="Search mail" autoComplete="off"
          value={view.query} onChange={e => store.type(e.target.value)} />
        <div className="note">
          <div data-testid="status" role="status">
            {view.updateError !== null && <span className="error">{`can't update: ${view.updateError}`}</span>}
            {view.updateError !== null && view.updating && " "}
            {view.updating && <span>updating</span>}
          </div>
          {view.updateError !== null && (
            <button type="button" data-testid="retry-update" onClick={store.retryUpdate}>Try again</button>
          )}
        </div>
      </header>

      <div className="bar" role="group" aria-label="Checked threads">
        <span data-testid="selected">{`${view.checked.size} selected`}</span>
        {BUTTONS.map(({ action, label }) => (
          <button key={action} type="button" data-testid={action} disabled={!view.enabled[action]}
            onClick={() => store.act(action)}>{label}</button>
        ))}
        <div className="note">
          <span data-testid="last-change" role="status">{view.lastChange}</span>
          {view.lastChange !== null && <button type="button" data-testid="undo" onClick={store.undo}>Undo</button>}
        </div>
        <span data-testid="change-error" role="alert" className="error">
          {view.changeError !== null && `change error: ${view.changeError}`}
        </span>
      </div>

      <main>
        <section aria-label="Threads">
          <div className="results">
            {view.resultsFor !== null && <span data-testid="results-for">{`results for "${view.resultsFor}"`}</span>}
            {view.searching && <span role="status">searching…</span>}
          </div>
          <Threads view={view} store={store} />
        </section>
        <Thread thread={view.thread} store={store} />
      </main>
    </div>
  );
}

function Threads({ view, store }: { view: View; store: MailboxStore }) {
  const { rows, listError } = view;
  return (
    <div data-testid="threads" aria-busy={view.loading}>
      {listError !== null ? (
        <p>
          <span role="alert" className="error">{`error: ${listError}`}</span>{" "}
          <button type="button" data-testid="retry" onClick={store.retryList}>Try again</button>
        </p>
      ) : !rows ? <p>loading</p> : rows.length === 0 ? <p>nothing here</p> : (
        <ul>
          {rows.map(r => (
            <ThreadRow key={r.id} id={r.id} unread={r.unread} checked={view.checked.has(r.id)} store={store}
              text={`${r.from} · ${r.subject}${view.resultsFor !== null ? ` · in ${r.folder}` : ""}`} />
          ))}
        </ul>
      )}
    </div>
  );
}

type RowProps = { id: number; text: string; unread: boolean; checked: boolean; store: MailboxStore };
const ThreadRow = memo(function ThreadRow({ id, text, unread, checked, store }: RowProps) {
  return (
    <li>
      <input type="checkbox" data-testid="check" aria-label={`Select ${text}`} checked={checked}
        onChange={e => store.check(id, e.target.checked)} />
      <button type="button" data-testid="row" className={unread ? "row unread" : "row"} onClick={() => store.openThread(id)}>
        {`${unread ? "● " : ""}${text}`}
      </button>
    </li>
  );
});

function Thread({ thread, store }: { thread: View["thread"]; store: MailboxStore }) {
  return (
    <section data-testid="thread" aria-label="Open thread" aria-busy={thread.state === "loading"}>
      {thread.state === "none" && <p>select a thread</p>}
      {thread.state === "loading" && <p role="status">loading thread</p>}
      {thread.state === "error" && (
        <p>
          <span role="alert" className="error">{`thread error: ${thread.error}`}</span>{" "}
          <button type="button" data-testid="retry-thread" onClick={store.retryThread}>Try again</button>
        </p>
      )}
      {thread.state === "open" && (
        <>
          <h2>{thread.row.subject}</h2>
          <p>{`in ${thread.row.folder}`}</p>
          <p className="actions">
            <button type="button" data-testid="keep-unread" onClick={store.keepUnread}>Keep unread</button>
            {thread.row.folder === "inbox" && (
              <button type="button" data-testid="archive-open" onClick={store.archiveOpen}>Archive</button>
            )}
          </p>
          {thread.messages.map(m => (
            <div key={m.id} data-testid="message" className="message">{`${m.from}: ${m.text}`}</div>
          ))}
        </>
      )}
    </section>
  );
}
