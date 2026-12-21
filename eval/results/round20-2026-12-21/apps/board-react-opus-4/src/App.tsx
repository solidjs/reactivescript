import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import type { Column } from "./api";
import {
  BoardStore, COLUMNS, COLUMN_NAMES, deriveView, moveBlocked, moveTarget,
  type BoardState, type BoardView, type Direction, type ViewCard, type ViewSelected,
} from "./boardStore";
import { ArchiveStore, deriveArchive } from "./archiveStore";

type Page = "board" | "archive";

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        <button type="button" role="tab" data-testid="tab-board" aria-selected={page === "board"} onClick={() => setPage("board")}>
          Board
        </button>
        <button type="button" role="tab" data-testid="tab-archive" aria-selected={page === "archive"} onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      <main>{page === "board" ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}

// ---------------------------------------------------------------- board

function BoardPage() {
  const [store] = useState(() => new BoardStore());
  useEffect(() => { store.start(); }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const view = useMemo(() => deriveView(state), [state]);

  return (
    <div className="board-page">
      {state.moveError !== null && <p className="error" role="alert" data-testid="move-error">move error: {state.moveError}</p>}
      {state.archiveError !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {state.archiveError}</p>}
      <div className="board-layout">
        <div className="columns">
          {COLUMNS.map(c => (
            <BoardColumn key={c} column={c} view={view} state={state} store={store} />
          ))}
        </div>
        <section className="detail" data-testid="detail" aria-label="Card detail">
          {view.selected ? (
            <Detail key={view.selected.card.id} selected={view.selected} view={view} state={state} store={store} />
          ) : (
            <p className="muted">select a card</p>
          )}
        </section>
      </div>
    </div>
  );
}

const cardText = (c: ViewCard) => (c.id === null ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`);

function BoardColumn({ column, view, state, store }: { column: Column; view: BoardView; state: BoardState; store: BoardStore }) {
  const col = view.columns[column];
  const name = COLUMN_NAMES[column];
  return (
    <section className="column" data-testid={`col-${column}`} aria-label={name}>
      <h2 data-testid={`head-${column}`}>{col.status === "ok" ? `${name} (${col.cards.length})` : name}</h2>
      {col.status === "loading" && <p className="muted">loading</p>}
      {col.status === "error" && (
        <div className="error">
          <p>error: {col.error}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => store.retry(column)}>retry</button>
        </div>
      )}
      {col.status === "ok" && (
        <ul className="cards">
          {col.cards.map((card, i) => (
            <CardRow key={card.key} card={card} column={column} index={i} view={view} selectedId={view.selected?.card.id ?? null} store={store} />
          ))}
        </ul>
      )}
      {column === "todo" && <AddCard store={store} error={state.addError} />}
    </section>
  );
}

const DIRS: { dir: Direction; label: string }[] = [
  { dir: "left", label: "left" },
  { dir: "right", label: "right" },
  { dir: "up", label: "up" },
  { dir: "down", label: "down" },
];

function CardRow({ card, column, index, view, selectedId, store }: {
  card: ViewCard; column: Column; index: number; view: BoardView; selectedId: number | null; store: BoardStore;
}) {
  const id = card.id;
  return (
    <li className={`card-row${id !== null && id === selectedId ? " selected" : ""}`}>
      <button
        type="button"
        className="card"
        data-testid="card"
        disabled={id === null}
        aria-pressed={id !== null && id === selectedId}
        onClick={() => { if (id !== null) store.select(id); }}
      >
        {cardText(card)}
      </button>
      {id !== null && (
        <span className="moves">
          {DIRS.map(({ dir, label }) => {
            const target = moveTarget(view, column, index, dir);
            if (!target) return null;
            const blocked = target.to !== column && moveBlocked(view, target.to);
            return (
              <button key={dir} type="button" data-testid={dir} disabled={blocked} aria-label={`move #${id} ${label}`} onClick={() => store.move(id, dir)}>
                {label}
              </button>
            );
          })}
        </span>
      )}
    </li>
  );
}

function AddCard({ store, error }: { store: BoardStore; error: string | null }) {
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    store.addCard(t);
    setTitle("");
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input data-testid="new-card" aria-label="New card title" placeholder="New card" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="add-card">add</button>
      {error !== null && <p className="error" role="alert" data-testid="add-error">add error: {error}</p>}
    </form>
  );
}

function Detail({ selected, view, state, store }: { selected: ViewSelected; view: BoardView; state: BoardState; store: BoardStore }) {
  const { card, column } = selected;
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const renameError = state.renameError?.cardId === card.id ? state.renameError.message : null;
  const itemError = state.itemError?.cardId === card.id ? state.itemError.message : null;
  const checklist = view.checklist;

  const rename = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (t) store.rename(card.id, t);
  };
  const addItem = (e: FormEvent) => {
    e.preventDefault();
    const t = itemText.trim();
    if (!t) return;
    store.addItem(card.id, t);
    setItemText("");
  };
  const doneCount = checklist ? checklist.items.filter(i => i.done).length : 0;

  return (
    <div>
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p className="muted">{`in ${COLUMN_NAMES[column]}`}</p>
      <form className="inline-form" onSubmit={rename}>
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {renameError !== null && <p className="error" role="alert" data-testid="rename-error">rename error: {renameError}</p>}
      <button type="button" className="danger" data-testid="archive" onClick={() => store.archive(card.id)}>archive</button>

      <section className="checklist" data-testid="checklist" aria-label="Checklist">
        <h3>Checklist</h3>
        {(!checklist || checklist.status === "loading") && <p className="muted">loading checklist</p>}
        {checklist?.status === "error" && <p className="error">checklist error: {checklist.error}</p>}
        {checklist?.status === "ok" && (
          <>
            <ul className="items">
              {checklist.items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">{`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}</span>
                  {item.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => store.toggleItem(card.id, item.id!)}>toggle</button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${checklist.items.length} done`}</p>
          </>
        )}
      </section>
      <form className="inline-form" onSubmit={addItem}>
        <input data-testid="item-input" aria-label="New checklist item" placeholder="New item" value={itemText} onChange={e => setItemText(e.target.value)} />
        <button type="submit" data-testid="add-item">add item</button>
      </form>
      {itemError !== null && <p className="error" role="alert" data-testid="item-error">item error: {itemError}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- archive

function ArchivePage() {
  const [store] = useState(() => new ArchiveStore());
  useEffect(() => { store.start(); }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const view = useMemo(() => deriveArchive(state), [state]);
  return (
    <section className="archive-page" aria-label="Archive">
      <h2>Archive</h2>
      {view.restoreError !== null && <p className="error" role="alert" data-testid="restore-error">restore error: {view.restoreError}</p>}
      <div data-testid="archived">
        {view.status === "loading" && <p className="muted">loading archive</p>}
        {view.status === "error" && (
          <div className="error">
            <p>archive error: {view.error}</p>
            <button type="button" data-testid="retry-archive" onClick={() => store.retry()}>retry</button>
          </div>
        )}
        {view.status === "ok" && (
          <ul className="cards">
            {view.items.map(a => (
              <li key={a.id} className="card-row">
                <span className="card" data-testid="archived-card">{`#${a.id} ${a.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => store.restore(a.id)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

const CSS = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --line: #d8dce3; --text: #1d2330; --muted: #667085; --accent: #2f6fde; --err: #b42318; }
@media (prefers-color-scheme: dark) { :root { --bg: #14161b; --panel: #1d2027; --line: #343944; --text: #e6e8ec; --muted: #9aa3b2; --accent: #6d9cf0; --err: #f97066; } }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 16px; }
.tabs button { border: 0; background: none; padding: 8px 14px; color: var(--muted); border-bottom: 2px solid transparent; cursor: pointer; font: inherit; }
.tabs button[aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); font-weight: 600; }
.board-layout { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 900px) { .board-layout, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
h2 { font-size: 15px; margin: 0 0 8px; } h3 { font-size: 14px; margin: 16px 0 6px; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.card { flex: 1 1 100%; text-align: left; padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: inherit; font: inherit; cursor: pointer; }
.card:disabled { opacity: .65; cursor: default; }
.card-row.selected .card { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.moves { display: flex; gap: 4px; }
button { font: inherit; }
.moves button, .items button, .inline-form button, .danger, .error button, .archive-page li button { padding: 2px 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: .5; }
.inline-form { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.inline-form input { flex: 1; min-width: 0; padding: 4px 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: inherit; font: inherit; }
.inline-form .error { flex-basis: 100%; }
.items li { display: flex; gap: 8px; align-items: center; }
.muted { color: var(--muted); }
.error { color: var(--err); margin: 4px 0; }
.danger { margin-top: 8px; color: var(--err); }
`;
