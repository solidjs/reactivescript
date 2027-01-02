import { useEffect, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import type { Folder, Row } from "./api.js";
import { createMailStore, type Store } from "./store.js";

const TITLE: Record<Folder, string> = { inbox: "Inbox", archive: "Archive" };

const rowLabel = (r: Row, found: boolean): string =>
  `${r.unread ? "● " : ""}${r.from} · ${r.subject}${found ? ` · in ${r.folder}` : ""}`;

const layout: CSSProperties = { display: "flex", gap: 24, fontFamily: "system-ui, sans-serif", padding: 16 };
const column: CSSProperties = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 };
const rowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, listStyle: "none", padding: "4px 0" };
const openStyle: CSSProperties = { flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, padding: 4, cursor: "pointer", font: "inherit" };

export default function App() {
  const [store] = useState<Store>(createMailStore);
  useEffect(() => store.start(), [store]);
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);

  const listText =
    s.listState === "loading" ? "loading" : s.listState === "error" ? `error: ${s.listError}` : s.rows.length === 0 ? "nothing here" : null;

  const threadText =
    s.openState === "none" ? "select a thread" : s.openState === "loading" ? "loading thread" : s.openState === "error" ? `thread error: ${s.openError}` : null;

  return (
    <main style={layout}>
      <nav style={column} aria-label="Folders">
        <div style={{ display: "flex", gap: 8 }}>
          {(["inbox", "archive"] as const).map(f => (
            <button
              key={f}
              data-testid={`folder-${f}`}
              aria-pressed={s.folder === f}
              onClick={() => store.openFolder(f)}
            >
              {s.counts ? `${TITLE[f]} (${s.counts[f]})` : TITLE[f]}
            </button>
          ))}
        </div>

        <div data-testid="status">{s.statusText}</div>
        {s.statusRetry && (
          <button data-testid="retry-update" onClick={store.retryUpdate}>
            Retry update
          </button>
        )}

        <input
          data-testid="search"
          type="search"
          aria-label="Search threads"
          placeholder="Search"
          value={s.typed}
          onChange={e => store.setTyped(e.target.value)}
        />
        {s.resultsFor !== null && <p data-testid="results-for">{`results for "${s.resultsFor}"`}</p>}
        {s.searching && <span>searching…</span>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span data-testid="selected">{`${s.selectedCount} selected`}</span>
          <button data-testid="mark-read" disabled={!s.enabled.read} onClick={() => store.bulk("read")}>
            Mark read
          </button>
          <button data-testid="mark-unread" disabled={!s.enabled.unread} onClick={() => store.bulk("unread")}>
            Mark unread
          </button>
          <button data-testid="archive" disabled={!s.enabled.archive} onClick={() => store.bulk("archive")}>
            Archive
          </button>
          <button data-testid="to-inbox" disabled={!s.enabled.inbox} onClick={() => store.bulk("inbox")}>
            Move to inbox
          </button>
        </div>

        {s.lastChange !== null && (
          <div>
            <span data-testid="last-change">{s.lastChange}</span>{" "}
            <button data-testid="undo" onClick={store.undo}>
              Undo
            </button>
          </div>
        )}
        {s.changeError !== null && <p data-testid="change-error">{`change error: ${s.changeError}`}</p>}

        <div data-testid="threads">
          {listText ?? (
            <ul style={{ margin: 0, padding: 0 }}>
              {s.rows.map(r => (
                <li key={r.id} style={rowStyle}>
                  <input
                    type="checkbox"
                    data-testid="check"
                    aria-label={`select ${r.subject}`}
                    checked={s.checked.includes(r.id)}
                    onChange={() => store.toggle(r.id)}
                  />
                  <button type="button" data-testid="row" style={openStyle} onClick={() => store.open(r.id)}>
                    {rowLabel(r, s.rowsFromSearch)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {s.listState === "error" && (
          <button data-testid="retry" onClick={store.retry}>
            Retry
          </button>
        )}
      </nav>

      <section style={column} aria-label="Thread">
        <div data-testid="thread">
          {threadText ?? (
            <>
              {s.openRow && <h2>{s.openRow.subject}</h2>}
              {s.openRow && <p>{`in ${s.openRow.folder}`}</p>}
              <ol style={{ paddingLeft: 20 }}>
                {s.openMessages.map(m => (
                  <li key={m.id} data-testid="message">{`${m.from}: ${m.text}`}</li>
                ))}
              </ol>
            </>
          )}
        </div>
        {s.openState === "error" && (
          <button data-testid="retry-thread" onClick={store.retryThread}>
            Retry
          </button>
        )}
        {s.openId !== null && (
          <div style={{ display: "flex", gap: 8 }}>
            <button data-testid="keep-unread" onClick={store.keepUnread}>
              Keep unread
            </button>
            {s.openRow?.folder === "inbox" && (
              <button data-testid="archive-open" onClick={store.archiveOpen}>
                Archive
              </button>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
