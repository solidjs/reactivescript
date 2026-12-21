import { useEffect, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import type { Column } from "./api.js";
import { BoardStore, COLS, COL_NAME, WIP_LIMIT } from "./boardStore";
import type { BoardView, Dir, ViewCard, ViewColumn } from "./boardStore";
import { ArchiveStore } from "./archiveStore";
import type { Store } from "./store";
import { CSS } from "./styles";

/** One store per mounted page: leaving the page discards it, coming back starts afresh. */
function usePageStore<S extends Store<unknown>>(create: () => S): [S, ReturnType<S["getSnapshot"]>] {
  const [store] = useState(create);
  useEffect(() => {
    store.start();
    return () => store.dispose();
  }, [store]);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot) as ReturnType<S["getSnapshot"]>;
  return [store, view];
}

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <header className="top">
        <h1>Sprint board</h1>
        <nav className="tabs" role="tablist" aria-label="Pages">
          <button
            type="button"
            role="tab"
            data-testid="tab-board"
            aria-selected={tab === "board"}
            onClick={() => setTab("board")}
          >
            Board
          </button>
          <button
            type="button"
            role="tab"
            data-testid="tab-archive"
            aria-selected={tab === "archive"}
            onClick={() => setTab("archive")}
          >
            Archive
          </button>
        </nav>
      </header>
      <main>{tab === "board" ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}

// ---- board ---------------------------------------------------------------------------------------------------------

function BoardPage() {
  const [store, view] = usePageStore(() => new BoardStore());
  return (
    <div className="board">
      {view.moveError !== null && (
        <p className="error" role="alert" data-testid="move-error">
          move error: {view.moveError}
        </p>
      )}
      {view.archiveError !== null && (
        <p className="error" role="alert" data-testid="archive-error">
          archive error: {view.archiveError}
        </p>
      )}
      <div className="layout">
        <div className="columns">
          {COLS.map(c => (
            <ColumnView key={c} store={store} view={view} col={c} />
          ))}
        </div>
        <Detail key={view.selected?.id ?? "none"} store={store} view={view} />
      </div>
    </div>
  );
}

function ColumnView({ store, view, col }: { store: BoardStore; view: BoardView; col: Column }) {
  const data: ViewColumn = view.cols[col];
  const name = COL_NAME[col];
  const realCount = data.cards.filter(c => c.id !== null).length;
  return (
    <section className="column" data-testid={`col-${col}`} aria-label={name}>
      <h2 data-testid={`head-${col}`}>{data.status === "ok" ? `${name} (${data.cards.length})` : name}</h2>
      {data.status === "loading" && <p className="muted">loading</p>}
      {data.status === "error" && (
        <div className="error">
          <span>error: {data.error}</span>{" "}
          <button type="button" data-testid={`retry-${col}`} onClick={() => store.retry(col)}>
            retry
          </button>
        </div>
      )}
      {data.status === "ok" && (
        <ul className="cards">
          {data.cards.map((card, i) => (
            <CardRow
              key={card.key}
              store={store}
              view={view}
              col={col}
              card={card}
              index={i}
              realCount={realCount}
            />
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard store={store} view={view} />}
    </section>
  );
}

function CardRow(props: {
  store: BoardStore;
  view: BoardView;
  col: Column;
  card: ViewCard;
  index: number;
  realCount: number;
}) {
  const { store, view, col, card, index, realCount } = props;
  if (card.id === null) {
    return (
      <li className="card pending">
        <span className="card-text" data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  const id = card.id;
  const ci = COLS.indexOf(col);
  const left = COLS[ci - 1];
  const right = COLS[ci + 1];
  const blocked = (to: Column | undefined) =>
    to === undefined ||
    view.cols[to].status !== "ok" ||
    (to === "doing" && view.cols.doing.cards.length >= WIP_LIMIT);
  const button = (dir: Dir, label: string, title: string, disabled: boolean) => (
    <button
      type="button"
      className="move"
      data-testid={dir}
      title={title}
      disabled={disabled}
      onClick={() => store.move(id, dir)}
    >
      {label}
    </button>
  );
  const selected = view.selected?.id === id;
  return (
    <li className={selected ? "card selected" : "card"}>
      <button type="button" className="card-text" data-testid="card" aria-pressed={selected} onClick={() => store.select(id)}>
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <span className="moves">
        {left !== undefined && button("left", "left", `Move to ${COL_NAME[left]}`, blocked(left))}
        {right !== undefined && button("right", "right", `Move to ${COL_NAME[right]}`, blocked(right))}
        {index > 0 && button("up", "up", "Move up", false)}
        {index < realCount - 1 && button("down", "down", "Move down", false)}
      </span>
    </li>
  );
}

function AddCard({ store, view }: { store: BoardStore; view: BoardView }) {
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t || view.cols.todo.status !== "ok") return;
    store.addCard(t);
    setTitle("");
  };
  return (
    <form className="add" onSubmit={submit}>
      <input
        data-testid="new-card"
        aria-label="New card title"
        placeholder="New card"
        value={title}
        onChange={e => setTitle(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={view.cols.todo.status !== "ok"}>
        add
      </button>
      {view.addError !== null && (
        <p className="error" role="alert" data-testid="add-error">
          add error: {view.addError}
        </p>
      )}
    </form>
  );
}

function Detail({ store, view }: { store: BoardStore; view: BoardView }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const sel = view.selected;
  if (!sel) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }
  const list = view.checklist;
  const rename = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (t) store.rename(t);
  };
  const addItem = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || list?.status !== "ok") return;
    store.addItem(t);
    setText("");
  };
  return (
    <aside className="detail" data-testid="detail">
      <h2>{`#${sel.id} ${sel.title}`}</h2>
      <p className="muted">{`in ${COL_NAME[sel.col]}`}</p>
      <form className="row" onSubmit={rename}>
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {view.renameError !== null && (
        <p className="error" role="alert" data-testid="rename-error">
          rename error: {view.renameError}
        </p>
      )}
      <button type="button" className="danger" data-testid="archive" onClick={() => store.archive()}>
        archive
      </button>
      <h3>Checklist</h3>
      <div data-testid="checklist">
        {(!list || list.status === "loading") && <p className="muted">loading checklist</p>}
        {list?.status === "error" && <p className="error">checklist error: {list.error}</p>}
        {list?.status === "ok" && (
          <>
            <ul className="items">
              {list.items.map(item => (
                <li key={item.key} className={item.id === null ? "pending" : undefined}>
                  <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`}</span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() => store.toggle(item.id as number)}
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${list.done}/${list.total} done`}</p>
          </>
        )}
      </div>
      <form className="row" onSubmit={addItem}>
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          placeholder="New item"
          value={text}
          onChange={e => setText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={list?.status !== "ok"}>
          add item
        </button>
      </form>
      {view.itemError !== null && (
        <p className="error" role="alert" data-testid="item-error">
          item error: {view.itemError}
        </p>
      )}
    </aside>
  );
}

// ---- archive -------------------------------------------------------------------------------------------------------

function ArchivePage() {
  const [store, view] = usePageStore(() => new ArchiveStore());
  return (
    <div className="archive">
      <h2>Archived cards</h2>
      {view.restoreError !== null && (
        <p className="error" role="alert" data-testid="restore-error">
          restore error: {view.restoreError}
        </p>
      )}
      <section data-testid="archived">
        {view.status === "loading" && <p className="muted">loading archive</p>}
        {view.status === "error" && <p className="error">archive error: {view.error}</p>}
        {view.status === "ok" && (
          <ul className="cards">
            {view.cards.map(c => (
              <li key={c.id} className="card">
                <span className="card-text" data-testid="archived-card">{`#${c.id} ${c.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => store.restore(c.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
        {view.status === "ok" && view.cards.length === 0 && <p className="muted">nothing archived</p>}
      </section>
    </div>
  );
}
