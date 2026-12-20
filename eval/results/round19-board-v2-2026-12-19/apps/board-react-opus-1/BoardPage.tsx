import { useEffect, useReducer, useRef, useState } from "react";
import * as api from "./api.js";
import type { Column } from "./api";
import { boardReducer, initBoard, shown, type BoardAction } from "./board";
import { COLUMNS, COLUMN_NAMES, WIP_LIMIT, errorMessage, locate, type Answer, type Op, type View, type ViewCard } from "./model";
import Detail from "./Detail";

let counter = 0;
const nextId = () => ++counter;

type Dispatch = (a: BoardAction) => void;

function loadColumn(dispatch: Dispatch, column: Column, seq: number) {
  api.fetchCards(column).then(
    cards => dispatch({ type: "colLoaded", column, seq, cards }),
    e => dispatch({ type: "colFailed", column, seq, message: errorMessage(e) }),
  );
}

export default function BoardPage() {
  const [state, dispatch] = useReducer(boardReducer, undefined, initBoard);
  const [newTitle, setNewTitle] = useState("");

  // The columns, asked when the page opens.
  useEffect(() => {
    for (const column of COLUMNS) loadColumn(dispatch, column, 0);
  }, []);

  // Writes in the air, and the latest selection, for asking the server again once every write is answered:
  // others work on the board too.
  const live = useRef({ pending: 0, epoch: 0, checklist: null as { cardId: number; seq: number } | null });

  const refreshAll = () => {
    const { epoch, checklist } = live.current;
    for (const column of COLUMNS) {
      api.fetchCards(column).then(cards => dispatch({ type: "colRefreshed", column, epoch, cards }), () => {});
    }
    if (checklist) {
      const { cardId, seq } = checklist;
      api.fetchChecklist(cardId).then(items => dispatch({ type: "checklistRefreshed", cardId, seq, epoch, items }), () => {});
    }
  };

  /** sends a write and records the server's answer */
  const send = (op: Op) => {
    live.current.pending++;
    live.current.epoch++;
    if (op.kind === "archive" && live.current.checklist?.cardId === op.id) live.current.checklist = null;
    dispatch({ type: "start", op });
    let call: Promise<Answer>;
    switch (op.kind) {
      case "move": call = api.moveCard(op.id, op.to, op.index).then(() => undefined); break;
      case "add": call = api.addCard("todo", op.title).then(card => ({ card })); break;
      case "rename": call = api.renameCard(op.id, op.title).then(() => undefined); break;
      case "archive": call = api.archiveCard(op.id).then(() => undefined); break;
      case "toggle": call = api.toggleItem(op.cardId, op.itemId, op.done).then(() => undefined); break;
      case "addItem": call = api.addItem(op.cardId, op.text).then(item => ({ item })); break;
    }
    const settled = () => {
      live.current.pending--;
      if (live.current.pending === 0) refreshAll();
    };
    call.then(
      answer => { dispatch({ type: "accepted", key: op.key, answer }); settled(); },
      e => { dispatch({ type: "declined", key: op.key, message: errorMessage(e) }); settled(); },
    );
  };

  const view = shown(state);
  const doingCount = view.cols.doing.status === "ok" ? view.cols.doing.cards.length : 0;
  const doingFull = doingCount >= WIP_LIMIT;

  const retry = (column: Column) => {
    const seq = nextId();
    dispatch({ type: "colLoading", column, seq });
    loadColumn(dispatch, column, seq);
  };

  const select = (id: number) => {
    if (state.selected === id) return;
    const seq = nextId();
    live.current.checklist = { cardId: id, seq };
    dispatch({ type: "select", id, seq });
    api.fetchChecklist(id).then(
      items => dispatch({ type: "checklistLoaded", cardId: id, seq, items }),
      e => dispatch({ type: "checklistFailed", cardId: id, seq, message: errorMessage(e) }),
    );
  };

  const move = (id: number, dir: "left" | "right" | "up" | "down") => {
    const at = locate(view, id);
    if (!at) return;
    const i = COLUMNS.indexOf(at.column);
    let to: Column = at.column;
    let index: number;
    if (dir === "up" || dir === "down") {
      index = at.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= at.count) return;
    } else {
      const j = i + (dir === "left" ? -1 : 1);
      if (j < 0 || j >= COLUMNS.length) return;
      to = COLUMNS[j];
      const target = view.cols[to];
      if (target.status !== "ok") return;
      if (to === "doing" && doingFull) return;
      index = target.cards.filter(c => c.temp === undefined).length;
    }
    send({ kind: "move", key: nextId(), id, to, index });
  };

  const add = () => {
    const title = newTitle.trim();
    if (!title || view.cols.todo.status !== "ok") return;
    setNewTitle("");
    send({ kind: "add", key: nextId(), title });
  };

  const selectedAt = state.selected === null ? null : locate(view, state.selected);

  return (
    <div>
      <div className="board">
        {COLUMNS.map(column => (
          <ColumnView
            key={column}
            column={column}
            view={view}
            selected={state.selected}
            doingFull={doingFull}
            onRetry={() => retry(column)}
            onSelect={select}
            onMove={move}
          >
            {column === "todo" && (
              <form className="adder" onSubmit={e => { e.preventDefault(); add(); }}>
                <input data-testid="new-card" aria-label="New card title" placeholder="New card" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
                <button type="submit" data-testid="add-card">Add</button>
              </form>
            )}
          </ColumnView>
        ))}
      </div>
      {state.moveError !== null && <p className="error" role="alert" data-testid="move-error">move error: {state.moveError}</p>}
      {state.addError !== null && <p className="error" role="alert" data-testid="add-error">add error: {state.addError}</p>}
      {state.archiveError !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {state.archiveError}</p>}
      {selectedAt ? (
        <Detail
          key={selectedAt.card.id}
          card={selectedAt.card}
          column={selectedAt.column}
          checklist={view.checklist?.cardId === selectedAt.card.id ? view.checklist : null}
          renameError={state.renameError?.cardId === selectedAt.card.id ? state.renameError.message : null}
          itemError={state.itemError?.cardId === selectedAt.card.id ? state.itemError.message : null}
          onRename={title => send({ kind: "rename", key: nextId(), id: selectedAt.card.id, title })}
          onArchive={() => send({ kind: "archive", key: nextId(), id: selectedAt.card.id })}
          onToggle={(itemId, done) => send({ kind: "toggle", key: nextId(), cardId: selectedAt.card.id, itemId, done, delta: done ? 1 : -1 })}
          onAddItem={text => send({ kind: "addItem", key: nextId(), cardId: selectedAt.card.id, text })}
        />
      ) : (
        <section className="detail" data-testid="detail">select a card</section>
      )}
    </div>
  );
}

type ColumnProps = {
  column: Column;
  view: View;
  selected: number | null;
  doingFull: boolean;
  onRetry: () => void;
  onSelect: (id: number) => void;
  onMove: (id: number, dir: "left" | "right" | "up" | "down") => void;
  children?: React.ReactNode;
};

function ColumnView({ column, view, selected, doingFull, onRetry, onSelect, onMove, children }: ColumnProps) {
  const s = view.cols[column];
  const name = COLUMN_NAMES[column];
  const i = COLUMNS.indexOf(column);
  const left = i > 0 ? COLUMNS[i - 1] : null;
  const right = i < COLUMNS.length - 1 ? COLUMNS[i + 1] : null;
  const canReach = (to: Column | null) => to !== null && view.cols[to].status === "ok" && !(to === "doing" && doingFull);
  return (
    <section className="column" data-testid={`col-${column}`} aria-label={name}>
      <h2 data-testid={`head-${column}`}>{s.status === "ok" ? `${name} (${s.cards.length})` : name}</h2>
      {s.status === "loading" && <p>loading</p>}
      {s.status === "error" && (
        <p className="error">
          error: {s.message} <button type="button" data-testid={`retry-${column}`} onClick={onRetry}>Retry</button>
        </p>
      )}
      {s.status === "ok" && (
        <div>
          {s.cards.map((card, idx) => (
            <CardRow
              key={card.temp === undefined ? `c${card.id}` : `t${card.temp}`}
              card={card}
              selected={card.temp === undefined && card.id === selected}
              left={left !== null ? !canReach(left) : null}
              right={right !== null ? !canReach(right) : null}
              up={idx > 0}
              down={idx < s.cards.filter(c => c.temp === undefined).length - 1}
              onSelect={onSelect}
              onMove={onMove}
            />
          ))}
        </div>
      )}
      {children}
    </section>
  );
}

type CardRowProps = {
  card: ViewCard;
  selected: boolean;
  /** null: not shown; otherwise whether it is disabled */
  left: boolean | null;
  right: boolean | null;
  up: boolean;
  down: boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, dir: "left" | "right" | "up" | "down") => void;
};

function CardRow({ card, selected, left, right, up, down, onSelect, onMove }: CardRowProps) {
  if (card.temp !== undefined) {
    return (
      <div className="row">
        <span className="card pending" data-testid="card">{card.title} (adding…)</span>
      </div>
    );
  }
  const id = card.id;
  return (
    <div className="row">
      <span
        className={selected ? "card selected" : "card"}
        data-testid="card"
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={() => onSelect(id)}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); } }}
      >
        #{id} {card.title} · {card.done}/{card.total}
      </span>
      {left !== null && <button type="button" data-testid="left" aria-label="Move left" disabled={left} onClick={() => onMove(id, "left")}>←</button>}
      {right !== null && <button type="button" data-testid="right" aria-label="Move right" disabled={right} onClick={() => onMove(id, "right")}>→</button>}
      {up && <button type="button" data-testid="up" aria-label="Move up" onClick={() => onMove(id, "up")}>↑</button>}
      {down && <button type="button" data-testid="down" aria-label="Move down" onClick={() => onMove(id, "down")}>↓</button>}
    </div>
  );
}
