import { useEffect, useState, useSyncExternalStore } from "react";
import type { Column } from "./api.js";
import {
  BoardStore,
  COLUMNS,
  COLUMN_NAMES,
  WIP_LIMIT,
  boardView,
  itemsView,
  locate,
  moveAllowed,
  moveTarget,
  type BoardState,
  type BoardView,
  type CardView,
  type Direction,
} from "./boardStore";

const DIRECTIONS: { dir: Direction; label: string }[] = [
  { dir: "left", label: "Move to the bottom of the previous column" },
  { dir: "up", label: "Move up" },
  { dir: "down", label: "Move down" },
  { dir: "right", label: "Move to the bottom of the next column" },
];

export default function Board() {
  const [store] = useState(() => new BoardStore());
  useEffect(() => {
    store.start();
    return store.stop;
  }, [store]);
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const view = boardView(s);

  return (
    <div className="board-page">
      <div className="board-main">
        <div className="errors" aria-live="polite">
          {s.moveError !== null && (
            <p className="error" data-testid="move-error">
              move error: {s.moveError}
            </p>
          )}
          {s.archiveError !== null && (
            <p className="error" data-testid="archive-error">
              archive error: {s.archiveError}
            </p>
          )}
        </div>
        <div className="columns">
          {COLUMNS.map(c => (
            <ColumnView key={c} column={c} s={s} view={view} store={store} />
          ))}
        </div>
      </div>
      <Detail key={s.selected ?? "none"} s={s} view={view} store={store} />
    </div>
  );
}

function ColumnView({ column, s, view, store }: { column: Column; s: BoardState; view: BoardView; store: BoardStore }) {
  const col = s.cols[column];
  const cards = view[column];
  const name = COLUMN_NAMES[column];
  const wipFull = view.doing.length >= WIP_LIMIT;
  return (
    <section className="column" data-testid={`col-${column}`} aria-labelledby={`head-${column}`}>
      <h2 id={`head-${column}`} data-testid={`head-${column}`}>
        {col.status === "ready" ? `${name} (${cards.length})` : name}
      </h2>
      {column === "doing" && col.status === "ready" && (
        <p className={wipFull ? "wip full" : "wip"}>limit {WIP_LIMIT}</p>
      )}
      {col.status === "loading" && <p className="muted">loading</p>}
      {col.status === "error" && (
        <div className="error-box">
          <p className="error">error: {col.error}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => store.retry(column)}>
            retry
          </button>
        </div>
      )}
      {col.status === "ready" && (
        <ul className="cards">
          {cards.map((card, index) => (
            <CardRow
              key={card.key}
              card={card}
              column={column}
              index={index}
              s={s}
              view={view}
              store={store}
            />
          ))}
        </ul>
      )}
      {column === "todo" && <AddCard store={store} />}
      {column === "todo" && s.addError !== null && (
        <p className="error" data-testid="add-error">
          add error: {s.addError}
        </p>
      )}
    </section>
  );
}

function CardRow({ card, column, index, s, view, store }: {
  card: CardView;
  column: Column;
  index: number;
  s: BoardState;
  view: BoardView;
  store: BoardStore;
}) {
  const id = card.id;
  if (id === null) {
    return (
      <li className="card-row pending">
        <div className="card" data-testid="card" aria-busy="true">
          {card.title} (adding…)
        </div>
      </li>
    );
  }
  const selected = s.selected === id;
  return (
    <li className={selected ? "card-row selected" : "card-row"}>
      <button
        type="button"
        className="card"
        data-testid="card"
        aria-pressed={selected}
        onClick={() => store.select(id)}
      >
        #{id} {card.title} · {card.done}/{card.total}
      </button>
      <span className="moves">
        {DIRECTIONS.map(({ dir, label }) => {
          const to = moveTarget(view, column, index, dir);
          if (!to) return null;
          return (
            <button
              key={dir}
              type="button"
              className="move"
              data-testid={dir}
              title={label}
              disabled={!moveAllowed(s, view, column, to.column)}
              onClick={() => store.move(id, dir)}
            >
              {dir}
            </button>
          );
        })}
      </span>
    </li>
  );
}

function AddCard({ store }: { store: BoardStore }) {
  const [title, setTitle] = useState("");
  const submit = () => {
    const t = title.trim();
    if (!t) return;
    setTitle("");
    store.add(t);
  };
  return (
    <form
      className="inline-form"
      onSubmit={e => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        data-testid="new-card"
        aria-label="New card title"
        placeholder="New card"
        maxLength={200}
        value={title}
        onChange={e => setTitle(e.target.value)}
      />
      <button type="submit" data-testid="add-card">
        Add
      </button>
    </form>
  );
}

function Detail({ s, view, store }: { s: BoardState; view: BoardView; store: BoardStore }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const id = s.selected;
  const at = id === null ? null : locate(view, id);
  if (id === null || !at) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }
  const card = view[at.column][at.index];
  const cl = s.checklist?.cardId === id ? s.checklist : null;
  const base = s.lists.get(id);
  const items = cl?.status === "ready" && base ? itemsView(base, s.itemOps, id) : null;

  const rename = () => {
    const t = title.trim();
    if (!t) return;
    store.rename(id, t);
  };
  const addItem = () => {
    const t = text.trim();
    if (!t || !items) return;
    setText("");
    store.addItem(id, t);
  };

  return (
    <aside className="detail" data-testid="detail">
      <h2>
        #{id} {card.title}
      </h2>
      <p className="muted">in {COLUMN_NAMES[at.column]}</p>
      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          rename();
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          maxLength={200}
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          Rename
        </button>
      </form>
      {s.renameError !== null && <p className="error">rename error: {s.renameError}</p>}
      <button type="button" className="danger" data-testid="archive" onClick={() => store.archive(id)}>
        Archive
      </button>

      <h3>Checklist</h3>
      <div data-testid="checklist">
        {(!cl || cl.status === "loading") && <p className="muted">loading checklist</p>}
        {cl?.status === "error" && <p className="error">checklist error: {cl.error}</p>}
        {items && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.key} className={item.id === null ? "item-row pending" : "item-row"}>
                  <span data-testid="item" className={item.done ? "item done" : "item"}>
                    {item.done ? "[x]" : "[ ]"} {item.text}
                    {item.id === null ? " (adding…)" : ""}
                  </span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      aria-label={`toggle ${item.text}`}
                      onClick={() => store.toggle(id, item.id as number)}
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">
              {items.filter(i => i.done).length}/{items.length} done
            </p>
          </>
        )}
      </div>
      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          addItem();
        }}
      >
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          placeholder="New item"
          maxLength={200}
          value={text}
          onChange={e => setText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={!items}>
          Add item
        </button>
      </form>
      {s.itemError !== null && <p className="error">item error: {s.itemError}</p>}
    </aside>
  );
}
