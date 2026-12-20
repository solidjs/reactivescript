import { useEffect, useState, useSyncExternalStore } from "react";
import type { Column } from "./api";
import { BoardStore, COLUMNS, COLUMN_NAMES, type BoardView, type ShownCard, type ShownDetail } from "./boardStore";

const DIRS = ["left", "right", "up", "down"] as const;
type Dir = (typeof DIRS)[number];

export function BoardPage() {
  const [store] = useState(() => new BoardStore());
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);

  return (
    <div className="board-page">
      {view.moveError && (
        <p className="error" role="alert" data-testid="move-error">
          move error: {view.moveError}
        </p>
      )}
      {view.archiveError && (
        <p className="error" role="alert" data-testid="archive-error">
          archive error: {view.archiveError}
        </p>
      )}
      <div className="board">
        {COLUMNS.map(c => (
          <ColumnView key={c} column={c} view={view} store={store} />
        ))}
      </div>
      <DetailPanel key={view.detail?.id ?? "none"} detail={view.detail} store={store} />
    </div>
  );
}

function ColumnView({ column, view, store }: { column: Column; view: BoardView; store: BoardStore }) {
  const col = view.cols[column];
  const name = COLUMN_NAMES[column];
  return (
    <section className="column" data-testid={`col-${column}`}>
      <h2 data-testid={`head-${column}`}>{col.status === "ready" ? `${name} (${col.cards.length})` : name}</h2>
      {col.status === "loading" && <p>loading</p>}
      {col.status === "error" && (
        <div className="error">
          <span>error: {col.error}</span>{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={() => store.retry(column)}>
            retry
          </button>
        </div>
      )}
      {col.status === "ready" && (
        <ul className="rows">
          {col.cards.map(k => (
            <CardRow key={k.key} card={k} column={column} view={view} store={store} />
          ))}
        </ul>
      )}
      {column === "todo" && <AddCard store={store} error={view.addError} />}
    </section>
  );
}

/** Mirrors BoardStore.target for rendering: whether the button is shown, and whether it is enabled. */
function buttonState(card: ShownCard, column: Column, dir: Dir, view: BoardView): "hidden" | "disabled" | "enabled" {
  const cards = view.cols[column].cards;
  const index = cards.indexOf(card);
  if (dir === "up") return index > 0 ? "enabled" : "hidden";
  if (dir === "down") return index < cards.length - 1 ? "enabled" : "hidden";
  const ci = COLUMNS.indexOf(column) + (dir === "left" ? -1 : 1);
  if (ci < 0 || ci >= COLUMNS.length) return "hidden";
  const target = COLUMNS[ci];
  if (view.cols[target].status !== "ready") return "disabled";
  if (target === "doing" && view.cols.doing.cards.length >= 3) return "disabled";
  return "enabled";
}

function CardRow({ card, column, view, store }: { card: ShownCard; column: Column; view: BoardView; store: BoardStore }) {
  const id = card.id;
  if (id === null) {
    return (
      <li className="row pending">
        <span data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  const selected = view.detail?.id === id;
  return (
    <li className={selected ? "row selected" : "row"}>
      <span
        data-testid="card"
        className="card"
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
      >{`#${id} ${card.title} · ${card.done}/${card.total}`}</span>
      <span className="moves">
        {DIRS.map(dir => {
          const s = buttonState(card, column, dir, view);
          if (s === "hidden") return null;
          return (
            <button key={dir} type="button" data-testid={dir} disabled={s === "disabled"} onClick={() => store.move(id, dir)}>
              {dir}
            </button>
          );
        })}
      </span>
    </li>
  );
}

function AddCard({ store, error }: { store: BoardStore; error: string }) {
  const [title, setTitle] = useState("");
  const submit = () => {
    const t = title.trim();
    if (!t) return;
    store.addCard(t);
    setTitle("");
  };
  return (
    <form
      className="add"
      onSubmit={e => {
        e.preventDefault();
        submit();
      }}
    >
      <input data-testid="new-card" aria-label="New card title" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="add-card">
        add
      </button>
      {error && (
        <p className="error" role="alert" data-testid="add-error">
          add error: {error}
        </p>
      )}
    </form>
  );
}

function DetailPanel({ detail, store }: { detail: ShownDetail | null; store: BoardStore }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  if (!detail) {
    return (
      <aside className="detail" data-testid="detail">
        <p>select a card</p>
      </aside>
    );
  }
  const list = detail.list;
  const done = list.items.filter(i => i.done).length;
  return (
    <aside className="detail" data-testid="detail">
      <h2>{`#${detail.id} ${detail.title}`}</h2>
      <p>in {COLUMN_NAMES[detail.column]}</p>
      <form
        className="add"
        onSubmit={e => {
          e.preventDefault();
          const t = title.trim();
          if (t) store.rename(t);
        }}
      >
        <input data-testid="title-input" aria-label="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {detail.renameError && (
        <p className="error" role="alert">
          rename error: {detail.renameError}
        </p>
      )}
      <button type="button" data-testid="archive" onClick={() => store.archive()}>
        archive
      </button>
      <div data-testid="checklist" className="checklist">
        {list.status === "loading" && <p>loading checklist</p>}
        {list.status === "error" && <p className="error">checklist error: {list.error}</p>}
        {list.status === "ready" && (
          <>
            <ul className="rows">
              {list.items.map(i => {
                const itemId = i.id;
                return (
                  <li key={i.key} className="row">
                    <span data-testid="item">{`[${i.done ? "x" : " "}] ${i.text}${itemId === null ? " (adding…)" : ""}`}</span>
                    {itemId !== null && (
                      <button type="button" data-testid="toggle" onClick={() => store.toggle(itemId)}>
                        toggle
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">{`${done}/${list.items.length} done`}</p>
          </>
        )}
      </div>
      <form
        className="add"
        onSubmit={e => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          store.addItem(t);
          setText("");
        }}
      >
        <input data-testid="item-input" aria-label="New checklist item" value={text} onChange={e => setText(e.target.value)} />
        <button type="submit" data-testid="add-item">
          add item
        </button>
      </form>
      {detail.itemError && (
        <p className="error" role="alert">
          item error: {detail.itemError}
        </p>
      )}
    </aside>
  );
}
