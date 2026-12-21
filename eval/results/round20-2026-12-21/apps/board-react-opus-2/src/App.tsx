import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import type { Column } from "./api";
import { BoardStore, COLUMNS, COLUMN_NAMES, WIP_LIMIT, boardView, type BoardView, type CardView, type ItemView } from "./boardStore";
import { ArchiveStore, archiveView } from "./archiveStore";
import { CSS } from "./styles";

type Page = "board" | "archive";

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={page === "board"} data-testid="tab-board" onClick={() => setPage("board")}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={page === "archive"} data-testid="tab-archive" onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

// ---------------------------------------------------------------- board

function BoardPage() {
  const [store] = useState(() => new BoardStore());
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.start();
  }, [store]);
  const view = boardView(state);
  const doingFull = (view.cols.doing?.length ?? 0) >= WIP_LIMIT;

  return (
    <main className="board-page">
      <div className="notices">
        {state.moveError && <p className="error" role="alert" data-testid="move-error">move error: {state.moveError}</p>}
        {state.archiveError && <p className="error" role="alert" data-testid="archive-error">archive error: {state.archiveError}</p>}
      </div>
      <div className="board">
        <div className="columns">
          {COLUMNS.map(column => (
            <ColumnView
              key={column}
              column={column}
              view={view}
              status={state.cols[column].status}
              error={state.cols[column].error}
              selectedId={state.selectedId}
              doingFull={doingFull}
              store={store}
              addError={column === "todo" ? state.addError : ""}
            />
          ))}
        </div>
        <Detail
          key={state.selectedId ?? "none"}
          store={store}
          view={view}
          checkStatus={state.check?.status ?? null}
          checkError={state.check?.error ?? ""}
          renameError={state.renameError}
          itemError={state.itemError}
        />
      </div>
    </main>
  );
}

function ColumnView(props: {
  column: Column;
  view: BoardView;
  status: "loading" | "error" | "ok";
  error: string;
  selectedId: number | null;
  doingFull: boolean;
  store: BoardStore;
  addError: string;
}) {
  const { column, view, status, error, selectedId, doingFull, store, addError } = props;
  const cards = view.cols[column];
  const ci = COLUMNS.indexOf(column);
  const left = ci > 0 ? COLUMNS[ci - 1] : null;
  const right = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
  const canInto = (to: Column | null) =>
    to !== null && view.cols[to] !== null && !(to === "doing" && doingFull);

  return (
    <section className="column" data-testid={`col-${column}`} aria-label={COLUMN_NAMES[column]}>
      <h2 data-testid={`head-${column}`}>
        {cards ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column]}
      </h2>
      {status === "loading" && !cards && <p className="muted">loading</p>}
      {status === "error" && !cards && (
        <div className="error">
          <span>error: {error}</span>{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={() => store.retry(column)}>retry</button>
        </div>
      )}
      {cards && (
        <ul className="cards">
          {cards.map((card, i) => (
            <CardRow
              key={card.key}
              card={card}
              selected={card.id !== null && card.id === selectedId}
              showLeft={left !== null}
              showRight={right !== null}
              showUp={i > 0}
              showDown={i < cards.length - 1}
              leftEnabled={canInto(left)}
              rightEnabled={canInto(right)}
              store={store}
            />
          ))}
        </ul>
      )}
      {column === "todo" && <NewCard store={store} disabled={!cards} error={addError} />}
    </section>
  );
}

function CardRow(props: {
  card: CardView;
  selected: boolean;
  showLeft: boolean;
  showRight: boolean;
  showUp: boolean;
  showDown: boolean;
  leftEnabled: boolean;
  rightEnabled: boolean;
  store: BoardStore;
}) {
  const { card, selected, store } = props;
  const id = card.id;
  if (id === null) {
    return (
      <li className="card-row pending">
        <div className="card" data-testid="card">{card.title} (adding…)</div>
      </li>
    );
  }
  return (
    <li className={selected ? "card-row selected" : "card-row"}>
      <div
        className="card"
        data-testid="card"
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={() => store.select(id)}
        onKeyDown={e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            store.select(id);
          }
        }}
      >
        #{id} {card.title} · {card.done}/{card.total}
      </div>
      <div className="moves">
        {props.showLeft && (
          <button type="button" data-testid="left" aria-label="move left" disabled={!props.leftEnabled} onClick={() => store.move(id, "left")}>left</button>
        )}
        {props.showRight && (
          <button type="button" data-testid="right" aria-label="move right" disabled={!props.rightEnabled} onClick={() => store.move(id, "right")}>right</button>
        )}
        {props.showUp && (
          <button type="button" data-testid="up" aria-label="move up" onClick={() => store.move(id, "up")}>up</button>
        )}
        {props.showDown && (
          <button type="button" data-testid="down" aria-label="move down" onClick={() => store.move(id, "down")}>down</button>
        )}
      </div>
    </li>
  );
}

function NewCard({ store, disabled, error }: { store: BoardStore; disabled: boolean; error: string }) {
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t || disabled) return;
    setTitle("");
    store.add(t);
  };
  return (
    <form className="new-card" onSubmit={submit}>
      <input
        data-testid="new-card"
        aria-label="new card title"
        placeholder="New card"
        value={title}
        maxLength={200}
        onChange={e => setTitle(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={disabled}>add</button>
      {error && <p className="error" role="alert" data-testid="add-error">add error: {error}</p>}
    </form>
  );
}

function Detail(props: {
  store: BoardStore;
  view: BoardView;
  checkStatus: "loading" | "error" | "ok" | null;
  checkError: string;
  renameError: string;
  itemError: string;
}) {
  const { store, view, checkStatus, checkError, renameError, itemError } = props;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const sel = view.selected;
  if (!sel || sel.card.id === null) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }
  const id = sel.card.id;
  const items = view.items;

  const onRename = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle("");
    store.rename(id, t);
  };
  const onAddItem = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !items) return;
    setText("");
    store.addItem(id, t);
  };

  return (
    <aside className="detail" data-testid="detail">
      <h2>#{id} {sel.card.title}</h2>
      <p className="muted">in {COLUMN_NAMES[sel.column]}</p>
      <form className="row" onSubmit={onRename}>
        <input data-testid="title-input" aria-label="new title" placeholder="New title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {renameError && <p className="error" role="alert">rename error: {renameError}</p>}
      <button type="button" className="danger" data-testid="archive" onClick={() => store.archive(id)}>archive</button>

      <div className="checklist" data-testid="checklist">
        {checkStatus === "error" && !items && <p className="error">checklist error: {checkError}</p>}
        {checkStatus !== "error" && !items && <p className="muted">loading checklist</p>}
        {items && (
          <>
            <ul className="items">
              {items.map(item => (
                <ItemRow key={item.key} item={item} onToggle={itemId => store.toggle(id, itemId)} />
              ))}
            </ul>
            <p data-testid="progress">{items.filter(i => i.done).length}/{items.length} done</p>
          </>
        )}
      </div>
      {itemError && <p className="error" role="alert">item error: {itemError}</p>}
      <form className="row" onSubmit={onAddItem}>
        <input data-testid="item-input" aria-label="new checklist item" placeholder="New item" value={text} maxLength={200} onChange={e => setText(e.target.value)} />
        <button type="submit" data-testid="add-item" disabled={!items}>add item</button>
      </form>
    </aside>
  );
}

function ItemRow({ item, onToggle }: { item: ItemView; onToggle: (itemId: number) => void }) {
  const itemId = item.id;
  return (
    <li className="item-row">
      <span data-testid="item">
        {item.done ? "[x]" : "[ ]"} {item.text}{item.adding ? " (adding…)" : ""}
      </span>
      {itemId !== null && (
        <button type="button" data-testid="toggle" aria-pressed={item.done} onClick={() => onToggle(itemId)}>toggle</button>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- archive

function ArchivePage() {
  const [store] = useState(() => new ArchiveStore());
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    store.start();
  }, [store]);
  const rows = archiveView(state);

  return (
    <main className="archive-page">
      <h2>Archive</h2>
      {state.restoreError && <p className="error" role="alert" data-testid="restore-error">restore error: {state.restoreError}</p>}
      <div data-testid="archived">
        {state.list.status === "loading" && !rows && <p className="muted">loading archive</p>}
        {state.list.status === "error" && !rows && <p className="error">archive error: {state.list.error}</p>}
        {rows && (
          <ul className="archived-list">
            {rows.map(card => (
              <li key={card.id} className="item-row">
                <span data-testid="archived-card">#{card.id} {card.title}</span>
                <button type="button" data-testid="restore" onClick={() => store.restore(card.id)}>restore</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
