import { useEffect, useState, useSyncExternalStore } from "react";
import type { Row } from "./api.js";
import {
  BULK_KINDS,
  bulkIds,
  checkedRows,
  createMailStore,
  folderLabel,
  listNote,
  statusOf,
  viewOf,
  visibleRows,
} from "./mailStore";
import type { Bulk } from "./mailStore";

const BUTTON: Record<Bulk, string> = {
  "mark-read": "Mark read",
  "mark-unread": "Mark unread",
  archive: "Archive",
  "to-inbox": "Move to inbox",
};

const rowText = (r: Row, found: boolean): string =>
  `${r.unread ? "● " : ""}${r.from} · ${r.subject}${found ? ` · in ${r.folder}` : ""}`;

export default function App() {
  const [store] = useState(createMailStore);
  const s = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);

  const searching = s.input.trim() !== "";
  const rows = visibleRows(s);
  const checked = checkedRows(s);
  const note = listNote(s);
  const status = statusOf(s);
  const openId = s.thread.id;
  const open = openId === null ? undefined : viewOf(s, openId);
  const answered = s.search.answered;

  return (
    <main>
      <nav>
        <button data-testid="folder-inbox" aria-pressed={s.folder === "inbox"} onClick={() => store.openFolder("inbox")}>
          {folderLabel(s, "inbox")}
        </button>
        <button data-testid="folder-archive" aria-pressed={s.folder === "archive"} onClick={() => store.openFolder("archive")}>
          {folderLabel(s, "archive")}
        </button>
      </nav>

      <div>
        <input
          type="search"
          data-testid="search"
          aria-label="search"
          value={s.input}
          onChange={e => store.setInput(e.target.value)}
        />
        {searching && s.search.busy && <span>searching…</span>}
      </div>
      {searching && answered !== null && s.search.error === undefined && (
        <p data-testid="results-for">{`results for "${answered}"`}</p>
      )}

      <p data-testid="status">{status.text}</p>
      {status.retry && (
        <button data-testid="retry-update" onClick={() => store.retryUpdate()}>
          Retry
        </button>
      )}

      <section data-testid="threads">
        {note && <p>{note.text}</p>}
        {note?.retry === "list" && (
          <button data-testid="retry" onClick={() => store.retry()}>
            Retry
          </button>
        )}
        {note?.retry === "search" && (
          <button data-testid="retry" onClick={() => store.retrySearch()}>
            Retry
          </button>
        )}
        {!note && rows.length === 0 && <p>nothing here</p>}
        {!note && rows.length > 0 && (
          <ul>
            {rows.map(r => (
              <li key={r.id}>
                <input
                  type="checkbox"
                  data-testid="check"
                  aria-label={`select ${r.subject}`}
                  checked={s.selected.has(r.id)}
                  onChange={() => store.toggle(r.id)}
                />
                <button data-testid="row" onClick={() => store.openRow(r.id)}>
                  {rowText(r, searching)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div>
        <span data-testid="selected">{`${checked.length} selected`}</span>
        {BULK_KINDS.map(k => (
          <button key={k} data-testid={k} disabled={bulkIds(s, k).length === 0} onClick={() => store.bulk(k)}>
            {BUTTON[k]}
          </button>
        ))}
      </div>
      {s.lastChange && (
        <p>
          <span data-testid="last-change">{s.lastChange.label}</span>{" "}
          <button data-testid="undo" onClick={() => store.undo()}>
            Undo
          </button>
        </p>
      )}
      {s.changeError !== undefined && <p data-testid="change-error">{`change error: ${s.changeError}`}</p>}

      <section data-testid="thread">
        {openId === null ? (
          <p>select a thread</p>
        ) : s.thread.messages === undefined ? (
          s.thread.error !== undefined ? (
            <>
              <p>{`thread error: ${s.thread.error}`}</p>
              <button data-testid="retry-thread" onClick={() => store.retryThread()}>
                Retry
              </button>
            </>
          ) : (
            <p>loading thread</p>
          )
        ) : (
          <>
            {open && <h2>{open.subject}</h2>}
            {open && <p>{`in ${open.folder}`}</p>}
            <ol>
              {s.thread.messages.map(m => (
                <li key={m.id} data-testid="message">
                  {`${m.from}: ${m.text}`}
                </li>
              ))}
            </ol>
            <button data-testid="keep-unread" onClick={() => store.keepUnread()}>
              Keep unread
            </button>
            {open?.folder === "inbox" && (
              <button data-testid="archive-open" onClick={() => store.archiveOpen()}>
                Archive
              </button>
            )}
          </>
        )}
      </section>
    </main>
  );
}
