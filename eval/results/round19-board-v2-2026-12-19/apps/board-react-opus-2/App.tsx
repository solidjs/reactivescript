import { useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import * as api from "./api";
import type { Archived, Card, Column, Item } from "./api";
import {
  COLUMNS, COLUMN_NAME, WIP_LIMIT, errorText, initialState, loading, nextSeq, reducer, viewBoard, viewChecklist,
  type Action, type Adding, type ItemView, type Loaded, type Op,
} from "./board";
import { css } from "./styles";

type Page = "board" | "archive";

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{css}</style>
      <nav className="tabs" role="tablist">
        <button data-testid="tab-board" role="tab" aria-selected={page === "board"} className={page === "board" ? "tab on" : "tab"} onClick={() => setPage("board")}>
          Board
        </button>
        <button data-testid="tab-archive" role="tab" aria-selected={page === "archive"} className={page === "archive" ? "tab on" : "tab"} onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

// ---------------------------------------------------------------- loading

/** ask a column; `req` 0 is the first load, which the initial state already waits for */
function loadColumn(dispatch: Dispatch<Action>, col: Column, fresh: boolean, req = nextSeq()) {
  if (req !== 0) dispatch({ t: "colFetch", col, req, fresh });
  api.fetchCards(col).then(
    cards => dispatch({ t: "colOk", col, req, cards }),
    e => dispatch({ t: "colFail", col, req, error: errorText(e) }),
  );
}
function loadChecklist(dispatch: Dispatch<Action>, id: number, fresh: boolean) {
  const req = nextSeq();
  dispatch({ t: "listFetch", id, req, fresh });
  api.fetchChecklist(id).then(
    items => dispatch({ t: "listOk", id, req, items }),
    e => dispatch({ t: "listFail", id, req, error: errorText(e) }),
  );
}

// ---------------------------------------------------------------- board page

function BoardPage() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [newTitle, setNewTitle] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    for (const col of COLUMNS) loadColumn(dispatch, col, true, 0);
  }, []);

  const view = viewBoard(state);
  const shown = (c: Column) => view.cols[c].length + (c === "todo" ? view.adding.length : 0);
  const ready = (c: Column) => state.cols[c].status === "ok";
  const doingFull = shown("doing") >= WIP_LIMIT;

  /** send a write: show it at once, then refresh what it touched from the server whatever the answer */
  function send<R>(op: Op, call: () => Promise<R>, refresh: { cols?: Column[]; list?: number }, done?: (r: R) => Partial<Extract<Action, { t: "opDone" }>>) {
    dispatch({ t: "opStart", op });
    const after = () => {
      for (const c of new Set(refresh.cols ?? [])) loadColumn(dispatch, c, false);
      if (refresh.list !== undefined) loadChecklist(dispatch, refresh.list, false);
    };
    call().then(
      r => { dispatch({ t: "opDone", opId: op.opId, ...(done ? done(r) : {}) }); after(); },
      e => { dispatch({ t: "opFail", opId: op.opId, error: errorText(e) }); after(); },
    );
  }

  const columnOf = (id: number): Column | null => COLUMNS.find(c => view.cols[c].some(x => x.id === id)) ?? null;

  function move(card: Card, from: Column, to: Column, index: number) {
    send({ k: "move", opId: nextSeq(), id: card.id, to, index }, () => api.moveCard(card.id, to, index), { cols: [from, to] });
  }

  function add() {
    const title = newTitle.trim();
    if (!title) return;
    setNewTitle("");
    send({ k: "add", opId: nextSeq(), title }, () => api.addCard("todo", title), { cols: ["todo"] }, r => ({ newId: r.id }));
  }

  function select(id: number) {
    if (state.selected === id) return;
    dispatch({ t: "select", id });
    loadChecklist(dispatch, id, true);
  }

  const selectedCol = state.selected === null ? null : columnOf(state.selected);
  const selectedCard = selectedCol === null || state.selected === null ? null : view.cols[selectedCol].find(x => x.id === state.selected) ?? null;

  return (
    <main className="board-page">
      <div className="notices">
        {state.moveError !== null && <p className="error" data-testid="move-error" role="alert">move error: {state.moveError}</p>}
        {state.archiveError !== null && <p className="error" data-testid="archive-error" role="alert">archive error: {state.archiveError}</p>}
      </div>
      <div className="layout">
        <div className="columns">
          {COLUMNS.map((col, ci) => {
            const s = state.cols[col];
            const cards = view.cols[col];
            const left = ci > 0 ? COLUMNS[ci - 1] : null;
            const right = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
            const blocked = (to: Column) => !ready(to) || (to === "doing" && col !== "doing" && doingFull);
            const showCards = s.status === "ok";
            return (
              <section key={col} className="column" data-testid={`col-${col}`}>
                <h2 data-testid={`head-${col}`}>{showCards ? `${COLUMN_NAME[col]} (${shown(col)})` : COLUMN_NAME[col]}</h2>
                {s.status === "loading" && <p className="muted">loading</p>}
                {s.status === "error" && (
                  <div className="error">
                    <span>error: {s.error}</span>{" "}
                    <button data-testid={`retry-${col}`} onClick={() => loadColumn(dispatch, col, true)}>retry</button>
                  </div>
                )}
                {showCards && (
                  <ul className="cards">
                    {cards.map((c, i) => (
                      <li key={c.id} className={state.selected === c.id ? "card-row selected" : "card-row"}>
                        <div
                          data-testid="card" className="card" role="button" tabIndex={0}
                          onClick={() => select(c.id)}
                          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c.id); } }}
                        >{`#${c.id} ${c.title} · ${c.done}/${c.total}`}</div>
                        <div className="moves">
                          {left && <button data-testid="left" aria-label={`move #${c.id} left`} disabled={blocked(left)} onClick={() => move(c, col, left, view.cols[left].length)}>left</button>}
                          {right && <button data-testid="right" aria-label={`move #${c.id} right`} disabled={blocked(right)} onClick={() => move(c, col, right, view.cols[right].length)}>right</button>}
                          {i > 0 && <button data-testid="up" aria-label={`move #${c.id} up`} onClick={() => move(c, col, col, i - 1)}>up</button>}
                          {i < cards.length - 1 && <button data-testid="down" aria-label={`move #${c.id} down`} onClick={() => move(c, col, col, i + 1)}>down</button>}
                        </div>
                      </li>
                    ))}
                    {col === "todo" && view.adding.map((a: Adding) => (
                      <li key={`adding-${a.opId}`} className="card-row pending">
                        <div data-testid="card" className="card">{`${a.title} (adding…)`}</div>
                      </li>
                    ))}
                  </ul>
                )}
                {col === "todo" && (
                  <form className="add" onSubmit={e => { e.preventDefault(); add(); }}>
                    <input data-testid="new-card" aria-label="new card title" placeholder="New card" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
                    <button data-testid="add-card" type="submit">add</button>
                    {state.addError !== null && <p className="error" data-testid="add-error" role="alert">add error: {state.addError}</p>}
                  </form>
                )}
              </section>
            );
          })}
        </div>
        <aside className="detail" data-testid="detail">
          {selectedCard && selectedCol ? (
            <Detail
              key={selectedCard.id}
              card={selectedCard}
              column={selectedCol}
              list={state.lists[selectedCard.id] ?? loading<Item[]>([])}
              items={viewChecklist(state, selectedCard.id)}
              renameError={state.renameError?.id === selectedCard.id ? state.renameError.msg : null}
              itemError={state.itemError?.id === selectedCard.id ? state.itemError.msg : null}
              onRename={title => send({ k: "rename", opId: nextSeq(), id: selectedCard.id, title }, () => api.renameCard(selectedCard.id, title), { cols: [selectedCol] })}
              onArchive={() => send({ k: "archive", opId: nextSeq(), id: selectedCard.id }, () => api.archiveCard(selectedCard.id), { cols: [selectedCol] })}
              onToggle={item => send({ k: "toggle", opId: nextSeq(), cardId: selectedCard.id, itemId: item.id, done: !item.done }, () => api.toggleItem(selectedCard.id, item.id, !item.done), { cols: [selectedCol], list: selectedCard.id })}
              onAddItem={text => send({ k: "addItem", opId: nextSeq(), cardId: selectedCard.id, text }, () => api.addItem(selectedCard.id, text), { cols: [selectedCol], list: selectedCard.id }, r => ({ item: r }))}
              onRetry={() => loadChecklist(dispatch, selectedCard.id, true)}
            />
          ) : (
            <p className="muted">select a card</p>
          )}
        </aside>
      </div>
    </main>
  );
}

type DetailProps = {
  card: Card;
  column: Column;
  list: Loaded<Item[]>;
  items: ItemView[];
  renameError: string | null;
  itemError: string | null;
  onRename: (title: string) => void;
  onArchive: () => void;
  onToggle: (item: Item) => void;
  onAddItem: (text: string) => void;
  onRetry: () => void;
};

function Detail({ card, column, list, items, renameError, itemError, onRename, onArchive, onToggle, onAddItem, onRetry }: DetailProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const done = items.filter(x => x.done).length;
  return (
    <div className="detail-body">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p className="muted">{`in ${COLUMN_NAME[column]}`}</p>
      <form className="row" onSubmit={e => { e.preventDefault(); const t = title.trim(); if (t) onRename(t); }}>
        <input data-testid="title-input" aria-label="new title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button data-testid="rename" type="submit">rename</button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}
      <button data-testid="archive" className="danger" onClick={onArchive}>archive</button>
      <div data-testid="checklist" className="checklist">
        {list.status === "loading" && <p className="muted">loading checklist</p>}
        {list.status === "error" && (
          <p className="error">checklist error: {list.error} <button data-testid="retry-checklist" onClick={onRetry}>retry</button></p>
        )}
        {list.status === "ok" && (
          <>
            <ul className="items">
              {items.map(it => (
                <li key={it.key} className={it.adding ? "pending" : undefined}>
                  <span data-testid="item">{`[${it.done ? "x" : " "}] ${it.text}${it.adding ? " (adding…)" : ""}`}</span>
                  {!it.adding && <button data-testid="toggle" onClick={() => onToggle(it)}>toggle</button>}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${done}/${items.length} done`}</p>
            <form className="row" onSubmit={e => { e.preventDefault(); const t = text.trim(); if (t) { setText(""); onAddItem(t); } }}>
              <input data-testid="item-input" aria-label="new item" placeholder="New item" value={text} onChange={e => setText(e.target.value)} />
              <button data-testid="add-item" type="submit">add item</button>
            </form>
          </>
        )}
      </div>
      {itemError !== null && <p className="error" role="alert">item error: {itemError}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- archive page

type ArchiveState = { list: Loaded<Archived[]>; restoring: number[]; error: string | null };

function loadArchive(setState: Dispatch<SetStateAction<ArchiveState>>, req: number) {
  api.fetchArchived().then(
    data => setState(s => (s.list.req === req ? { ...s, list: { status: "ok", data, error: "", req } } : s)),
    e => setState(s => (s.list.req !== req || s.list.status === "ok" ? s : { ...s, list: { ...s.list, status: "error", error: errorText(e) } })),
  );
}

function ArchivePage() {
  const [state, setState] = useState<ArchiveState>({ list: loading([]), restoring: [], error: null });
  const started = useRef(false);

  function reload(fresh: boolean) {
    const req = nextSeq();
    setState(s => ({ ...s, list: fresh || s.list.status !== "ok" ? { status: "loading", data: [], error: "", req } : { ...s.list, req } }));
    loadArchive(setState, req);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadArchive(setState, 0);
  }, []);

  function restore(id: number) {
    setState(s => ({ ...s, restoring: [...s.restoring, id], error: null }));
    api.restoreCard(id).then(
      () => { setState(s => ({ ...s, restoring: s.restoring.filter(x => x !== id), list: { ...s.list, data: s.list.data.filter(x => x.id !== id) } })); reload(false); },
      e => { setState(s => ({ ...s, restoring: s.restoring.filter(x => x !== id), error: errorText(e) })); reload(false); },
    );
  }

  const rows = state.list.data.filter(x => !state.restoring.includes(x.id));
  return (
    <main className="archive-page">
      {state.error !== null && <p className="error" data-testid="restore-error" role="alert">restore error: {state.error}</p>}
      <div data-testid="archived" className="archived">
        {state.list.status === "loading" && <p className="muted">loading archive</p>}
        {state.list.status === "error" && (
          <p className="error">archive error: {state.list.error} <button data-testid="retry-archive" onClick={() => reload(true)}>retry</button></p>
        )}
        {state.list.status === "ok" && (
          rows.length ? (
            <ul className="cards">
              {rows.map(a => (
                <li key={a.id} className="card-row">
                  <span data-testid="archived-card" className="card">{`#${a.id} ${a.title}`}</span>
                  <button data-testid="restore" onClick={() => restore(a.id)}>restore</button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">nothing archived</p>
        )}
      </div>
    </main>
  );
}
