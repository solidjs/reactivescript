import { useEffect, useReducer, useState, type Dispatch, type FormEvent } from "react";
import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
  type Column,
} from "./api.js";
import {
  COLUMNS,
  COLUMN_NAME,
  INITIAL_BOARD,
  boardReducer,
  errText,
  locate,
  movesFor,
  newKey,
  type Action,
  type CardView,
  type Checklist,
  type ItemView,
  type Move,
  type Status,
} from "./board.js";

function loadColumn(col: Column, dispatch: Dispatch<Action>): void {
  fetchCards(col).then(
    cards => dispatch({ type: "colOk", col, cards }),
    e => dispatch({ type: "colFail", col, message: errText(e) }),
  );
}

function BoardPage() {
  const [board, dispatch] = useReducer(boardReducer, INITIAL_BOARD);
  const [newTitle, setNewTitle] = useState("");
  const selectedId = board.selectedId;

  useEffect(() => {
    for (const col of COLUMNS) loadColumn(col, dispatch);
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    fetchChecklist(selectedId).then(
      items => dispatch({ type: "checklistOk", cardId: selectedId, items }),
      e => dispatch({ type: "checklistFail", cardId: selectedId, message: errText(e) }),
    );
  }, [selectedId]);

  const retry = (col: Column) => {
    dispatch({ type: "colLoading", col });
    loadColumn(col, dispatch);
  };

  const onAdd = (e: FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const key = newKey();
    setNewTitle("");
    dispatch({ type: "addStart", key, title });
    addCard("todo", title).then(
      c => dispatch({ type: "addOk", key, id: c.id }),
      err => dispatch({ type: "addFail", key, message: errText(err) }),
    );
  };

  const onMove = (id: number, m: Move) => {
    if (m.disabled) return;
    dispatch({ type: "moveStart", id, to: m.to, index: m.index });
    moveCard(id, m.to, m.index).then(
      () => {},
      err => dispatch({ type: "moveFail", id, col: m.from, index: m.fromIndex, message: errText(err) }),
    );
  };

  const onRename = (id: number, title: string) => {
    const next = title.trim();
    if (!next) return;
    const prevTitle = locate(board.cols, id)?.card.title ?? next;
    dispatch({ type: "renameStart", id, title: next });
    renameCard(id, next).then(
      () => {},
      err => dispatch({ type: "renameFail", id, prevTitle, message: errText(err) }),
    );
  };

  const onArchive = (id: number) => {
    const found = locate(board.cols, id);
    if (!found) return;
    dispatch({ type: "archiveStart", id });
    archiveCard(id).then(
      () => {},
      err => dispatch({ type: "archiveFail", card: found.card, col: found.col, index: found.index, message: errText(err) }),
    );
  };

  const onToggle = (cardId: number, item: ItemView) => {
    if (item.id === null) return;
    const itemId = item.id;
    const done = !item.done;
    const delta = done ? 1 : -1;
    dispatch({ type: "toggleStart", cardId, itemId, done, delta });
    toggleItem(cardId, itemId, done).then(
      () => {},
      err => dispatch({ type: "toggleFail", cardId, itemId, done: !done, delta: -delta, message: errText(err) }),
    );
  };

  const onAddItem = (cardId: number, text: string) => {
    const t = text.trim();
    if (!t) return;
    const key = newKey();
    dispatch({ type: "itemAddStart", cardId, key, text: t });
    addItem(cardId, t).then(
      item => dispatch({ type: "itemAddOk", cardId, key, item }),
      err => dispatch({ type: "itemAddFail", cardId, key, message: errText(err) }),
    );
  };

  const onArchiveWhenSelected = () => {
    if (selectedId !== null) onArchive(selectedId);
  };

  const renderCard = (col: Column, c: CardView, index: number) => {
    if (c.id === null) {
      return (
        <li key={c.key}>
          <span data-testid="card">{`${c.title} (adding…)`}</span>
        </li>
      );
    }
    const id = c.id;
    return (
      <li key={c.key} style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", margin: "4px 0" }}>
        <button
          type="button"
          data-testid="card"
          aria-pressed={board.selectedId === id}
          onClick={() => dispatch({ type: "select", id })}
        >
          {`#${id} ${c.title} · ${c.done}/${c.total}`}
        </button>
        {movesFor(board, col, index).map(m => (
          <button key={m.dir} type="button" data-testid={m.dir} disabled={m.disabled} onClick={() => onMove(id, m)}>
            {m.dir}
          </button>
        ))}
      </li>
    );
  };

  const renderColumn = (col: Column) => {
    const st = board.cols[col];
    const heading = st.status === "ok" ? `${COLUMN_NAME[col]} (${st.cards.length})` : COLUMN_NAME[col];
    return (
      <section key={col} data-testid={`col-${col}`} style={{ flex: "1 1 240px", minWidth: 0 }}>
        <h2 data-testid={`head-${col}`}>{heading}</h2>
        {st.status === "loading" && <p>loading</p>}
        {st.status === "error" && (
          <>
            <p>{`error: ${st.error}`}</p>
            <button type="button" data-testid={`retry-${col}`} onClick={() => retry(col)}>
              retry
            </button>
          </>
        )}
        <ul style={{ listStyle: "none", padding: 0 }}>{st.cards.map((c, i) => renderCard(col, c, i))}</ul>
        {col === "todo" && (
          <form onSubmit={onAdd}>
            <input data-testid="new-card" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
            <button type="submit" data-testid="add-card">
              add
            </button>
          </form>
        )}
        {col === "todo" && board.addError !== "" && <p data-testid="add-error">{board.addError}</p>}
      </section>
    );
  };

  const selected = selectedId === null ? undefined : locate(board.cols, selectedId);

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>{COLUMNS.map(renderColumn)}</div>
      {board.moveError !== "" && <p data-testid="move-error">{board.moveError}</p>}
      {board.archiveError !== "" && <p data-testid="archive-error">{board.archiveError}</p>}
      <aside data-testid="detail" style={{ marginTop: 16, borderTop: "1px solid #ccc", paddingTop: 8 }}>
        {selectedId !== null && selected ? (
          <Detail
            key={selectedId}
            id={selectedId}
            card={selected.card}
            col={selected.col}
            checklist={board.checklist}
            renameError={board.renameError}
            itemError={board.itemError}
            onRename={onRename}
            onArchive={onArchiveWhenSelected}
            onToggle={onToggle}
            onAddItem={onAddItem}
          />
        ) : (
          <p>select a card</p>
        )}
      </aside>
    </div>
  );
}

type DetailProps = {
  id: number;
  card: CardView;
  col: Column;
  checklist: Checklist | null;
  renameError: string;
  itemError: string;
  onRename: (id: number, title: string) => void;
  onArchive: () => void;
  onToggle: (cardId: number, item: ItemView) => void;
  onAddItem: (cardId: number, text: string) => void;
};

/** the selected card's detail; keyed by the card, so its inputs start empty for each selection */
function Detail({ id, card, col, checklist, renameError, itemError, onRename, onArchive, onToggle, onAddItem }: DetailProps) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const cl = checklist && checklist.cardId === id ? checklist : null;
  const items = cl?.items ?? [];
  const doneCount = items.filter(i => i.done).length;

  return (
    <>
      <h2>{`#${id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAME[col]}`}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          if (title.trim()) {
            onRename(id, title);
            setTitle("");
          }
        }}
      >
        <input data-testid="title-input" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      <button type="button" data-testid="archive" onClick={onArchive}>
        archive
      </button>
      {renameError !== "" && <p>{renameError}</p>}
      <section data-testid="checklist">
        {(!cl || cl.status === "loading") && "loading checklist"}
        {cl?.status === "error" && <p>{`checklist error: ${cl.error}`}</p>}
        {cl?.status === "ok" && (
          <>
            <ul style={{ listStyle: "none", padding: 0 }}>
              {items.map(it => (
                <li key={it.key} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <span data-testid="item">
                    {it.id === null ? `[ ] ${it.text} (adding…)` : `${it.done ? "[x]" : "[ ]"} ${it.text}`}
                  </span>
                  {it.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => onToggle(id, it)}>
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
            <form
              onSubmit={e => {
                e.preventDefault();
                if (itemText.trim()) {
                  onAddItem(id, itemText);
                  setItemText("");
                }
              }}
            >
              <input data-testid="item-input" value={itemText} onChange={e => setItemText(e.target.value)} />
              <button type="submit" data-testid="add-item">
                add
              </button>
            </form>
          </>
        )}
      </section>
      {itemError !== "" && <p>{itemError}</p>}
    </>
  );
}

type ArchiveRow = { id: number; title: string };
type ArchiveState = { status: Status; error: string; rows: ArchiveRow[]; restoreError: string };
type ArchiveAction =
  | { type: "loaded"; rows: ArchiveRow[] }
  | { type: "failed"; message: string }
  | { type: "restoreStart"; id: number }
  | { type: "restoreFail"; row: ArchiveRow; index: number; message: string };

const ARCHIVE_INITIAL: ArchiveState = { status: "loading", error: "", rows: [], restoreError: "" };

function archiveReducer(s: ArchiveState, a: ArchiveAction): ArchiveState {
  switch (a.type) {
    case "loaded":
      return { status: "ok", error: "", rows: a.rows, restoreError: "" };
    case "failed":
      return { ...s, status: "error", error: a.message };
    case "restoreStart":
      return { ...s, rows: s.rows.filter(r => r.id !== a.id), restoreError: "" };
    case "restoreFail": {
      if (s.rows.some(r => r.id === a.row.id)) return { ...s, restoreError: `restore error: ${a.message}` };
      const rows = [...s.rows];
      rows.splice(Math.min(Math.max(a.index, 0), rows.length), 0, a.row);
      return { ...s, rows, restoreError: `restore error: ${a.message}` };
    }
  }
}

function ArchivePage() {
  const [st, dispatch] = useReducer(archiveReducer, ARCHIVE_INITIAL);

  useEffect(() => {
    fetchArchived().then(
      rows => dispatch({ type: "loaded", rows }),
      e => dispatch({ type: "failed", message: errText(e) }),
    );
  }, []);

  const restore = (row: ArchiveRow, index: number) => {
    dispatch({ type: "restoreStart", id: row.id });
    restoreCard(row.id).then(
      () => {},
      e => dispatch({ type: "restoreFail", row, index, message: errText(e) }),
    );
  };

  return (
    <section data-testid="archived">
      {st.status === "loading" && <p>loading archive</p>}
      {st.status === "error" && <p>{`archive error: ${st.error}`}</p>}
      {st.status === "ok" && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {st.rows.map((r, i) => (
            <li key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", margin: "4px 0" }}>
              <span data-testid="archived-card">{`#${r.id} ${r.title}`}</span>
              <button type="button" data-testid="restore" onClick={() => restore(r, i)}>
                restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {st.restoreError !== "" && <p>{st.restoreError}</p>}
    </section>
  );
}

export default function App() {
  const [tab, setTab] = useState<"board" | "archive">("board");
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 960, margin: "0 auto", padding: 16 }}>
      <h1>Sprint board</h1>
      <nav style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
          Archive
        </button>
      </nav>
      <main>{tab === "board" ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}
