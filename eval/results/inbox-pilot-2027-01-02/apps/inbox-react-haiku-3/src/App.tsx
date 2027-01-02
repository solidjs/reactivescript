import { useEffect, useState, useSyncExternalStore } from "react";
import type { Folder, Row } from "./api.js";
import { FOLDERS, MailStore } from "./mailStore";
import type { ActionName } from "./mailStore";

const FOLDER_NAMES: Record<Folder, string> = { inbox: "Inbox", archive: "Archive" };

const ACTION_BUTTONS: { name: ActionName; testId: string; label: string }[] = [
  { name: "markRead", testId: "mark-read", label: "Mark read" },
  { name: "markUnread", testId: "mark-unread", label: "Mark unread" },
  { name: "archive", testId: "archive", label: "Archive" },
  { name: "toInbox", testId: "to-inbox", label: "Move to inbox" },
];

const rowText = (r: Row, searching: boolean): string =>
  `${r.unread ? "● " : ""}${r.from} · ${r.subject}${searching ? ` · in ${r.folder}` : ""}`;

export default function App() {
  const [store] = useState(() => new MailStore());
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => store.start(), [store]);

  const statusText =
    view.status?.kind === "updating"
      ? "updating"
      : view.status?.kind === "failed"
        ? `can't update: ${view.status.message}`
        : "";

  return (
    <div className="inbox">
      <nav aria-label="Folders">
        {FOLDERS.map((f) => (
          <button
            key={f}
            type="button"
            data-testid={`folder-${f}`}
            aria-pressed={view.folder === f}
            onClick={() => store.selectFolder(f)}
          >
            {view.counts ? `${FOLDER_NAMES[f]} (${view.counts[f]})` : FOLDER_NAMES[f]}
          </button>
        ))}
      </nav>

      <input
        type="search"
        data-testid="search"
        aria-label="Search threads"
        placeholder="Search"
        value={view.query}
        onChange={(e) => store.setQuery(e.target.value)}
      />

      <div role="status" aria-live="polite">
        <span data-testid="status">{statusText}</span>
        {view.status?.kind === "failed" && (
          <button type="button" data-testid="retry-update" onClick={() => store.retryUpdate()}>
            retry
          </button>
        )}
      </div>

      <div className="threads" data-testid="threads" aria-label="Threads">
        {view.threads.kind === "loading" && <p>loading</p>}
        {view.threads.kind === "searching" && <p>searching…</p>}
        {view.threads.kind === "error" && (
          <>
            <p>{`error: ${view.threads.message}`}</p>
            <button type="button" data-testid="retry" onClick={() => store.retry()}>
              retry
            </button>
          </>
        )}
        {view.resultsFor !== undefined && <p data-testid="results-for">{`results for "${view.resultsFor}"`}</p>}
        {view.busy && view.threads.kind === "ok" && <p>searching…</p>}
        {view.threads.kind === "ok" && view.rows.length === 0 && <p>nothing here</p>}
        {view.threads.kind === "ok" && view.rows.length > 0 && (
          <ul>
            {view.rows.map((r) => (
              <li key={r.id}>
                <input
                  type="checkbox"
                  data-testid="check"
                  aria-label={`Select ${r.subject}`}
                  checked={view.checked.includes(r.id)}
                  onChange={() => store.toggle(r.id)}
                />
                <button type="button" data-testid="row" onClick={() => store.openThread(r.id)}>
                  {rowText(r, view.searching)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bulk">
        <p data-testid="selected">{`${view.checked.length} selected`}</p>
        {ACTION_BUTTONS.map((b) => (
          <button
            key={b.name}
            type="button"
            data-testid={b.testId}
            disabled={view.actions[b.name].length === 0}
            onClick={() => store.act(b.name)}
          >
            {b.label}
          </button>
        ))}
      </div>

      {view.last && (
        <div className="last-change">
          <span data-testid="last-change">{view.last.label}</span>
          <button type="button" data-testid="undo" onClick={() => store.undo()}>
            Undo
          </button>
        </div>
      )}
      {view.changeError && (
        <p role="alert" data-testid="change-error">{`change error: ${view.changeError}`}</p>
      )}

      <section data-testid="thread" aria-label="Thread">
        {!view.thread && <p>select a thread</p>}
        {view.thread && (
          <>
            {view.thread.error !== undefined && (
              <>
                <p>{`thread error: ${view.thread.error}`}</p>
                <button type="button" data-testid="retry-thread" onClick={() => store.retryThread()}>
                  retry
                </button>
              </>
            )}
            {view.thread.loading && <p>loading thread</p>}
            {view.thread.subject !== undefined && <h2>{view.thread.subject}</h2>}
            {view.thread.folder !== undefined && <p>{`in ${view.thread.folder}`}</p>}
            {view.thread.messages !== undefined && (
              <ul>
                {view.thread.messages.map((m) => (
                  <li key={m.id} data-testid="message">{`${m.from}: ${m.text}`}</li>
                ))}
              </ul>
            )}
            <div className="thread-actions">
              <button type="button" data-testid="keep-unread" onClick={() => store.keepUnread()}>
                Keep unread
              </button>
              {view.thread.folder === "inbox" && (
                <button type="button" data-testid="archive-open" onClick={() => store.archiveOpen()}>
                  Archive
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
