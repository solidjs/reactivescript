import { useEffect, useReducer, useRef, useState, type Dispatch } from "react";
import * as api from "./api";
import type { Column } from "./api";
import {
  COLUMNS,
  COLUMN_NAME,
  WIP_LIMIT,
  boardReducer,
  initialBoard,
  locate,
  viewBoard,
  viewChecklist,
  type BoardAction,
  type BoardState,
  type BoardView,
  type Op,
  type ViewCard,
  type ViewItem,
} from "./model";

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

function requestColumn(dispatch: Dispatch<BoardAction>, col: Column, seq: number, colOk: Record<Column, boolean>) {
  api.fetchCards(col).then(
    cards => {
      colOk[col] = true;
      dispatch({ type: "colLoaded", col, seq, cards });
    },
    (e: unknown) => dispatch({ type: "colFailed", col, seq, message: errorMessage(e) }),
  );
}

function requestChecklist(dispatch: Dispatch<BoardAction>, cardId: number, seq: number) {
  api.fetchChecklist(cardId).then(
    items => dispatch({ type: "checklistLoaded", cardId, seq, items }),
    (e: unknown) => dispatch({ type: "checklistFailed", cardId, seq, message: errorMessage(e) }),
  );
}

type Controller = {
  seq: number; // orders fetches and acceptances
  key: number; // op keys
  temp: number; // ids for cards and items still being added
  writes: number; // writes in the air
  dirtyCols: boolean;
  dirtyChecklists: Set<number>;
  selected: number | null;
  colOk: Record<Column, boolean>; // mirrors which columns show their cards
  alive: boolean;
  started: boolean;
};

type OpBody = Op extends infer O ? (O extends Op ? Omit<O, "key" | "confirmedSeq"> : never) : never;

export function Board() {
  const [state, dispatch] = useReducer(boardReducer, undefined, initialBoard);
  const ctlRef = useRef<Controller | null>(null);

  const ctl = (): Controller => {
    if (!ctlRef.current) {
      ctlRef.current = { seq: 0, key: 0, temp: 0, writes: 0, dirtyCols: false, dirtyChecklists: new Set(), selected: null, colOk: { todo: false, doing: false, done: false }, alive: false, started: false };
    }
    return ctlRef.current;
  };

  useEffect(() => {
    const c = ctl();
    c.alive = true;
    if (!c.started) {
      c.started = true;
      for (const col of COLUMNS) requestColumn(dispatch, col, ++c.seq, c.colOk);
    }
    return () => {
      c.alive = false;
    };
  }, []);

  const loadColumn = (col: Column, background: boolean) => {
    const c = ctl();
    const seq = ++c.seq;
    if (!background) c.colOk[col] = false;
    dispatch({ type: "colRequest", col, seq, background });
    requestColumn(dispatch, col, seq, c.colOk);
  };

  const loadChecklist = (cardId: number, background: boolean) => {
    const seq = ++ctl().seq;
    dispatch({ type: "checklistRequest", cardId, seq, background });
    requestChecklist(dispatch, cardId, seq);
  };

  /** re-ask what the settled writes touched, once no write of ours is in the air */
  const settle = (checklistOf: number | null) => {
    const c = ctl();
    c.writes--;
    c.dirtyCols = true;
    if (checklistOf !== null) c.dirtyChecklists.add(checklistOf);
    if (c.writes > 0 || !c.alive) return;
    if (c.dirtyCols) {
      c.dirtyCols = false;
      // a column that is loading or failed is left to its own load or retry
      for (const col of COLUMNS) if (c.colOk[col]) loadColumn(col, true);
    }
    if (c.selected !== null && c.dirtyChecklists.has(c.selected)) loadChecklist(c.selected, true);
    c.dirtyChecklists.clear();
  };

  const write = (body: OpBody, call: () => Promise<number | undefined>, checklistOf: number | null = null) => {
    const c = ctl();
    const key = ++c.key;
    c.writes++;
    dispatch({ type: "begin", op: { ...body, key, confirmedSeq: null } as Op });
    call()
      .then(
        realId => dispatch({ type: "confirm", key, seq: ++ctl().seq, realId }),
        (e: unknown) => dispatch({ type: "decline", key, message: errorMessage(e) }),
      )
      .then(() => settle(checklistOf));
  };

  const view = viewBoard(state);
  const doingFull = view.doing.length >= WIP_LIMIT;

  const move = (card: ViewCard, col: Column, index: number, dir: "left" | "right" | "up" | "down") => {
    let target = col;
    let to = index;
    if (dir === "left" || dir === "right") {
      target = COLUMNS[COLUMNS.indexOf(col) + (dir === "left" ? -1 : 1)];
      if (!target || state.cols[target].status !== "ok") return;
      if (target === "doing" && doingFull) return;
      to = view[target].length;
    } else {
      to = index + (dir === "up" ? -1 : 1);
      if (to < 0 || to >= view[col].length) return;
    }
    const id = card.id;
    write({ kind: "move", id, from: col, col: target, index: to }, () => api.moveCard(id, target, to).then(() => undefined));
  };

  const select = (cardId: number) => {
    if (state.selected === cardId) return;
    const c = ctl();
    const seq = ++c.seq;
    c.selected = cardId;
    dispatch({ type: "select", cardId, seq });
    requestChecklist(dispatch, cardId, seq);
  };

  const addCard = (title: string) => {
    const tempId = -++ctl().temp;
    write({ kind: "add", tempId, title, realId: null }, () => api.addCard("todo", title).then(r => r.id));
  };

  const rename = (id: number, title: string) => {
    write({ kind: "rename", id, title }, () => api.renameCard(id, title).then(() => undefined));
  };

  const archive = (id: number) => {
    const c = ctl();
    if (c.selected === id) c.selected = null;
    write({ kind: "archive", id }, () => api.archiveCard(id).then(() => undefined));
  };

  const toggle = (cardId: number, item: ViewItem) => {
    const done = !item.done;
    write({ kind: "toggle", cardId, itemId: item.id, done, prev: item.done }, () => api.toggleItem(cardId, item.id, done).then(() => undefined), cardId);
  };

  const addItem = (cardId: number, text: string) => {
    const tempId = -++ctl().temp;
    write({ kind: "addItem", cardId, tempId, text, realId: null }, () => api.addItem(cardId, text).then(r => r.id), cardId);
  };

  const selectedAt = state.selected === null ? null : locate(view, state.selected);

  return (
    <main className="board">
      <section className="columns-wrap">
        {state.moveError && <p className="error" role="alert" data-testid="move-error">{state.moveError}</p>}
        {state.archiveError && <p className="error" role="alert" data-testid="archive-error">{state.archiveError}</p>}
        <div className="columns">
          {COLUMNS.map(col => (
            <ColumnView
              key={col}
              col={col}
              state={state}
              view={view}
              doingFull={doingFull}
              onRetry={() => loadColumn(col, false)}
              onSelect={select}
              onMove={move}
              onAdd={addCard}
            />
          ))}
        </div>
      </section>
      <aside className="detail" data-testid="detail" aria-live="polite">
        {selectedAt ? (
          <Detail
            key={selectedAt.card.id}
            state={state}
            card={selectedAt.card}
            col={selectedAt.col}
            onRename={rename}
            onArchive={archive}
            onToggle={toggle}
            onAddItem={addItem}
            onRetryChecklist={() => loadChecklist(selectedAt.card.id, false)}
          />
        ) : (
          <p>select a card</p>
        )}
      </aside>
    </main>
  );
}

type ColumnProps = {
  col: Column;
  state: BoardState;
  view: BoardView;
  doingFull: boolean;
  onRetry: () => void;
  onSelect: (id: number) => void;
  onMove: (card: ViewCard, col: Column, index: number, dir: "left" | "right" | "up" | "down") => void;
  onAdd: (title: string) => void;
};

function ColumnView({ col, state, view, doingFull, onRetry, onSelect, onMove, onAdd }: ColumnProps) {
  const load = state.cols[col];
  const cards = view[col];
  const ci = COLUMNS.indexOf(col);
  const left = COLUMNS[ci - 1] as Column | undefined;
  const right = COLUMNS[ci + 1] as Column | undefined;
  const blocked = (target: Column) => state.cols[target].status !== "ok" || (target === "doing" && doingFull);
  return (
    <section className="column" data-testid={`col-${col}`} aria-labelledby={`head-${col}`}>
      <h2 id={`head-${col}`} data-testid={`head-${col}`}>
        {load.status === "ok" ? `${COLUMN_NAME[col]} (${cards.length})` : COLUMN_NAME[col]}
      </h2>
      {load.status === "loading" && <p>loading</p>}
      {load.status === "error" && (
        <p className="error" role="alert">
          <span>error: {load.error}</span>{" "}
          <button type="button" data-testid={`retry-${col}`} onClick={onRetry}>
            retry
          </button>
        </p>
      )}
      {load.status === "ok" && (
        <ul className="cards">
          {cards.map((card, i) => (
            <li key={card.adding ? `adding${card.id}` : card.id}>
              {card.adding ? (
                <span className="card adding" data-testid="card" aria-busy="true">
                  {card.title} (adding…)
                </span>
              ) : (
                <>
                  <button type="button" className="card" data-testid="card" aria-pressed={state.selected === card.id} onClick={() => onSelect(card.id)}>
                    #{card.id} {card.title} · {card.done}/{card.total}
                  </button>
                  {left && (
                    <button type="button" data-testid="left" disabled={blocked(left)} onClick={() => onMove(card, col, i, "left")}>
                      left
                    </button>
                  )}
                  {right && (
                    <button type="button" data-testid="right" disabled={blocked(right)} onClick={() => onMove(card, col, i, "right")}>
                      right
                    </button>
                  )}
                  {i > 0 && (
                    <button type="button" data-testid="up" onClick={() => onMove(card, col, i, "up")}>
                      up
                    </button>
                  )}
                  {i < cards.length - 1 && (
                    <button type="button" data-testid="down" onClick={() => onMove(card, col, i, "down")}>
                      down
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard disabled={load.status !== "ok"} error={state.addError} onAdd={onAdd} />}
    </section>
  );
}

function AddCard({ disabled, error, onAdd }: { disabled: boolean; error: string | null; onAdd: (title: string) => void }) {
  const [title, setTitle] = useState("");
  const submit = () => {
    const t = title.trim();
    if (!t || disabled) return;
    setTitle("");
    onAdd(t);
  };
  return (
    <form className="add" onSubmit={e => { e.preventDefault(); submit(); }}>
      <input data-testid="new-card" aria-label="New card title" placeholder="New card" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="add-card" disabled={disabled}>
        add
      </button>
      {error && <p className="error" role="alert" data-testid="add-error">{error}</p>}
    </form>
  );
}

type DetailProps = {
  state: BoardState;
  card: ViewCard;
  col: Column;
  onRename: (id: number, title: string) => void;
  onArchive: (id: number) => void;
  onToggle: (cardId: number, item: ViewItem) => void;
  onAddItem: (cardId: number, text: string) => void;
  onRetryChecklist: () => void;
};

function Detail({ state, card, col, onRename, onArchive, onToggle, onAddItem, onRetryChecklist }: DetailProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const cl = state.checklist;
  const items = viewChecklist(state);
  const renameError = state.renameError?.cardId === card.id ? state.renameError.message : null;
  const itemError = state.itemError?.cardId === card.id ? state.itemError.message : null;

  const rename = () => {
    const t = title.trim();
    if (t) onRename(card.id, t);
  };
  const addItem = () => {
    const t = text.trim();
    if (!t || cl?.status !== "ok") return;
    setText("");
    onAddItem(card.id, t);
  };

  return (
    <>
      <h2>
        #{card.id} {card.title}
      </h2>
      <p>in {COLUMN_NAME[col]}</p>
      <form className="add" onSubmit={e => { e.preventDefault(); rename(); }}>
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {renameError && <p className="error" role="alert">{renameError}</p>}
      <p>
        <button type="button" data-testid="archive" onClick={() => onArchive(card.id)}>
          archive
        </button>
      </p>
      <div data-testid="checklist">
        {(!cl || cl.status === "loading") && <p>loading checklist</p>}
        {cl?.status === "error" && (
          <p className="error" role="alert">
            <span>checklist error: {cl.error}</span>{" "}
            <button type="button" data-testid="retry-checklist" onClick={onRetryChecklist}>
              retry
            </button>
          </p>
        )}
        {cl?.status === "ok" && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.adding ? `adding${item.id}` : item.id}>
                  <span data-testid="item" aria-busy={item.adding || undefined}>
                    {item.done ? "[x]" : "[ ]"} {item.text}
                    {item.adding ? " (adding…)" : ""}
                  </span>
                  {!item.adding && (
                    <button type="button" data-testid="toggle" onClick={() => onToggle(card.id, item)}>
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
        <form className="add" onSubmit={e => { e.preventDefault(); addItem(); }}>
          <input data-testid="item-input" aria-label="New item" placeholder="New item" value={text} onChange={e => setText(e.target.value)} />
          <button type="submit" data-testid="add-item" disabled={cl?.status !== "ok"}>
            add item
          </button>
        </form>
      </div>
      {itemError && <p className="error" role="alert">{itemError}</p>}
    </>
  );
}
