import { useEffect, useState, useSyncExternalStore } from "react";
import type { Column } from "./api";
import { BoardStore, COLUMNS, COLUMN_NAMES, WIP_LIMIT, boardView, checklistView } from "./boardStore";
import type { BoardState, VCard } from "./boardStore";
import { ArchiveStore, archiveView } from "./archiveStore";

type Page = "board" | "archive";

const styles = `
.app { font-family: system-ui, sans-serif; padding: 16px; color: #1d1d1f; background: #fff; min-height: 100vh; box-sizing: border-box; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-selected="true"] { font-weight: 600; text-decoration: underline; }
.board { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
.column { flex: 1 1 200px; min-width: 0; border: 1px solid #ccc; border-radius: 6px; padding: 8px; }
.column h2 { font-size: 1rem; margin: 0 0 8px; }
.cards { list-style: none; margin: 0; padding: 0; }
.cards li, .items li, .archived li { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-bottom: 6px; }
.card { flex: 1 1 auto; cursor: pointer; padding: 4px 6px; border-radius: 4px; background: #f3f3f5; }
.card.selected { outline: 2px solid #3b6fd8; }
.card.adding { opacity: .6; cursor: default; }
.detail { flex: 1 1 260px; border: 1px solid #ccc; border-radius: 6px; padding: 8px; }
.error { color: #b00020; }
.items { list-style: none; padding: 0; }
input { max-width: 100%; }
`;

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{styles}</style>
      <nav className="tabs" role="tablist">
        <button data-testid="tab-board" role="tab" aria-selected={page === "board"} onClick={() => setPage("board")}>
          Board
        </button>
        <button data-testid="tab-archive" role="tab" aria-selected={page === "archive"} onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

function BoardPage() {
  const [store] = useState(() => new BoardStore());
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const view = boardView(s);

  let selected: { card: VCard; column: Column } | null = null;
  if (s.selectedId !== null) {
    for (const c of COLUMNS) {
      if (s.cols[c].status !== "ok") continue;
      const card = view[c].find(x => x.id === s.selectedId);
      if (card) selected = { card, column: c };
    }
  }
  const doingFull = s.cols.doing.status !== "ok" || view.doing.length >= WIP_LIMIT;

  return (
    <div className="board">
      {COLUMNS.map((c, ci) => (
        <ColumnView
          key={c}
          column={c}
          state={s}
          cards={view[c]}
          view={view}
          leftTo={ci > 0 ? COLUMNS[ci - 1] : null}
          rightTo={ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null}
          doingFull={doingFull}
          store={store}
        />
      ))}
      <div className="side">
        {s.moveError !== null && (
          <p className="error" data-testid="move-error" role="alert">
            move error: {s.moveError}
          </p>
        )}
        {s.archiveError !== null && (
          <p className="error" data-testid="archive-error" role="alert">
            archive error: {s.archiveError}
          </p>
        )}
      </div>
      <Detail key={`${s.epoch}`} state={s} selected={selected} store={store} />
    </div>
  );
}

function ColumnView(props: {
  column: Column;
  state: BoardState;
  cards: VCard[];
  view: Record<Column, VCard[]>;
  leftTo: Column | null;
  rightTo: Column | null;
  doingFull: boolean;
  store: BoardStore;
}) {
  const { column, state, cards, view, leftTo, rightTo, doingFull, store } = props;
  const col = state.cols[column];
  const [title, setTitle] = useState("");
  const name = COLUMN_NAMES[column];

  const canMoveTo = (to: Column) => state.cols[to].status === "ok" && !(to === "doing" && doingFull);

  const add = () => {
    const t = title.trim();
    if (!t) return;
    setTitle("");
    store.addCard(t);
  };

  return (
    <section className="column" data-testid={`col-${column}`}>
      <h2 data-testid={`head-${column}`}>{col.status === "ok" ? `${name} (${cards.length})` : name}</h2>
      {col.status === "loading" && <p>loading</p>}
      {col.status === "error" && (
        <p className="error">
          error: {col.error}{" "}
          <button data-testid={`retry-${column}`} onClick={() => store.retry(column)}>
            retry
          </button>
        </p>
      )}
      {col.status === "ok" && (
        <ul className="cards">
          {cards.map((card, i) => {
            const id = card.id;
            return (
              <li key={card.key}>
                {id === null || card.adding ? (
                  <div className="card adding" data-testid="card">
                    {card.title} (adding…)
                  </div>
                ) : (
                  <>
                    <div
                      className={`card${state.selectedId === id ? " selected" : ""}`}
                      data-testid="card"
                      role="button"
                      tabIndex={0}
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
                    {leftTo && (
                      <button data-testid="left" aria-label="left" disabled={!canMoveTo(leftTo)} onClick={() => store.move(id, leftTo, view[leftTo].length)}>
                        left
                      </button>
                    )}
                    {rightTo && (
                      <button data-testid="right" aria-label="right" disabled={!canMoveTo(rightTo)} onClick={() => store.move(id, rightTo, view[rightTo].length)}>
                        right
                      </button>
                    )}
                    {i > 0 && (
                      <button data-testid="up" aria-label="up" onClick={() => store.move(id, column, i - 1)}>
                        up
                      </button>
                    )}
                    {i < cards.length - 1 && (
                      <button data-testid="down" aria-label="down" onClick={() => store.move(id, column, i + 1)}>
                        down
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {column === "todo" && (
        <form
          onSubmit={e => {
            e.preventDefault();
            add();
          }}
        >
          <input data-testid="new-card" aria-label="new card title" value={title} onChange={e => setTitle(e.target.value)} />
          <button data-testid="add-card" type="submit">
            add
          </button>
          {state.addError !== null && (
            <p className="error" data-testid="add-error" role="alert">
              add error: {state.addError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

function Detail(props: { state: BoardState; selected: { card: VCard; column: Column } | null; store: BoardStore }) {
  const { state, selected, store } = props;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  if (!selected || selected.card.id === null) {
    return (
      <aside className="detail" data-testid="detail">
        <p>select a card</p>
      </aside>
    );
  }
  const { card, column } = selected;
  const id = selected.card.id;
  const cl = state.checklist && state.checklist.cardId === id ? state.checklist : null;
  const items = checklistView(state);
  const done = items.filter(i => i.done).length;
  const renameError = state.renameError && state.renameError.epoch === state.epoch ? state.renameError.message : null;
  const itemError = state.itemError && state.itemError.epoch === state.epoch ? state.itemError.message : null;

  const rename = () => {
    const t = title.trim();
    if (!t) return;
    store.rename(id, t);
  };
  const addItem = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    store.addItem(id, t);
  };

  return (
    <aside className="detail" data-testid="detail">
      <h2>
        #{id} {card.title}
      </h2>
      <p>in {COLUMN_NAMES[column]}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          rename();
        }}
      >
        <input data-testid="title-input" aria-label="new title" value={title} onChange={e => setTitle(e.target.value)} />
        <button data-testid="rename" type="submit">
          rename
        </button>
      </form>
      {renameError !== null && (
        <p className="error" role="alert">
          rename error: {renameError}
        </p>
      )}
      <button data-testid="archive" onClick={() => store.archive(id)}>
        archive
      </button>
      <div data-testid="checklist">
        {(!cl || cl.status === "loading") && <p>loading checklist</p>}
        {cl && cl.status === "error" && <p className="error">checklist error: {cl.error}</p>}
        {cl && cl.status === "ok" && (
          <>
            <ul className="items">
              {items.map(item => {
                const itemId = item.id;
                return (
                  <li key={item.key}>
                    <span data-testid="item">
                      {item.done ? "[x]" : "[ ]"} {item.text}
                      {item.adding ? " (adding…)" : ""}
                    </span>
                    {itemId !== null && !item.adding && (
                      <button data-testid="toggle" onClick={() => store.toggle(id, itemId, item.done)}>
                        toggle
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">
              {done}/{items.length} done
            </p>
          </>
        )}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault();
          addItem();
        }}
      >
        <input data-testid="item-input" aria-label="new item" value={text} onChange={e => setText(e.target.value)} />
        <button data-testid="add-item" type="submit">
          add item
        </button>
      </form>
      {itemError !== null && (
        <p className="error" role="alert">
          item error: {itemError}
        </p>
      )}
    </aside>
  );
}

function ArchivePage() {
  const [store] = useState(() => new ArchiveStore());
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const s = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const rows = archiveView(s);
  return (
    <div>
      <div data-testid="archived">
        {s.status === "loading" && <p>loading archive</p>}
        {s.status === "error" && (
          <p className="error">
            archive error: {s.error}{" "}
            <button data-testid="retry-archive" onClick={() => store.retry()}>
              retry
            </button>
          </p>
        )}
        {s.status === "ok" && (
          <ul className="archived">
            {rows.map(a => (
              <li key={a.id}>
                <span data-testid="archived-card">
                  #{a.id} {a.title}
                </span>
                <button data-testid="restore" onClick={() => store.restore(a.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {s.restoreError !== null && (
        <p className="error" data-testid="restore-error" role="alert">
          restore error: {s.restoreError}
        </p>
      )}
    </div>
  );
}
