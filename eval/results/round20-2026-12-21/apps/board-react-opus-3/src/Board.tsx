import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import * as api from "./api";
import type { Card, Column, Item } from "./api";
import { messageOf } from "./errors";
import {
  COLUMNS, COLUMN_NAMES, WIP_LIMIT, findCard, foldAdd, foldArchive, foldCount, foldMove, foldRename, isColumn,
  showBoard, showChecklist, type Checklist, type ColState, type Op, type ShownCard, type ShownCol, type ShownItem,
} from "./model";

type CardError = { cardId: number; message: string };

type State = {
  cols: Record<Column, ColState>;
  ops: Op[];
  selected: number | null;
  checklist: Checklist | null;
  moveError: string | null;
  addError: string | null;
  archiveError: string | null;
  renameError: CardError | null;
  itemError: CardError | null;
};

type Result =
  | { kind: "move"; id: number; column: string; index: number }
  | { kind: "add"; id: number; title: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive" }
  | { kind: "toggle"; done: boolean }
  | { kind: "addItem"; item: Item };

type Action =
  | { type: "colLoading"; column: Column }
  | { type: "colLoaded"; column: Column; cards: Card[] }
  | { type: "colFailed"; column: Column; error: string }
  | { type: "colRefreshed"; column: Column; cards: Card[] }
  | { type: "checklistRefreshed"; cardId: number; items: Item[] }
  | { type: "start"; op: Op }
  | { type: "accepted"; opId: number; result: Result }
  | { type: "declined"; opId: number; error: string }
  | { type: "select"; id: number }
  | { type: "checklistLoading"; cardId: number }
  | { type: "checklistLoaded"; cardId: number; items: Item[] }
  | { type: "checklistFailed"; cardId: number; error: string };

const initial: State = {
  cols: { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } },
  ops: [],
  selected: null,
  checklist: null,
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null,
};

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "colLoading":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "loading" } } };
    case "colLoaded":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "ok", cards: a.cards } } };
    case "colFailed":
      return { ...s, cols: { ...s.cols, [a.column]: { status: "error", error: a.error } } };
    case "colRefreshed":
      if (s.cols[a.column].status !== "ok") return s;
      return { ...s, cols: { ...s.cols, [a.column]: { status: "ok", cards: a.cards } } };
    case "checklistRefreshed":
      if (s.selected !== a.cardId || s.checklist?.cardId !== a.cardId || s.checklist.status !== "ok") return s;
      return { ...s, checklist: { cardId: a.cardId, status: "ok", items: a.items } };

    case "start": {
      const op = a.op;
      const next: State = { ...s, ops: [...s.ops, op] };
      switch (op.kind) {
        case "move": next.moveError = null; break;
        case "add": next.addError = null; break;
        case "archive":
          next.archiveError = null;
          if (s.selected === op.id) { next.selected = null; next.checklist = null; next.renameError = null; next.itemError = null; }
          break;
        case "rename": next.renameError = null; break;
        case "toggle": case "addItem": next.itemError = null; break;
      }
      return next;
    }

    case "accepted": {
      const op = s.ops.find(o => o.opId === a.opId);
      if (!op) return s;
      const ops = s.ops.filter(o => o.opId !== a.opId);
      let cols = s.cols;
      let checklist = s.checklist;
      const r = a.result;
      if (op.kind === "move" && r.kind === "move") {
        const column = isColumn(r.column) ? r.column : op.column;
        const index = typeof r.index === "number" ? r.index : op.index;
        cols = foldMove(cols, op.id, column, index);
      } else if (op.kind === "add" && r.kind === "add") {
        cols = foldAdd(cols, { id: r.id, title: r.title ?? op.title, done: 0, total: 0 });
      } else if (op.kind === "rename" && r.kind === "rename") {
        cols = foldRename(cols, op.id, r.title ?? op.title);
      } else if (op.kind === "archive") {
        cols = foldArchive(cols, op.id);
      } else if (op.kind === "toggle" && r.kind === "toggle") {
        const done = typeof r.done === "boolean" ? r.done : op.done;
        let was: boolean | null = null;
        if (checklist && checklist.cardId === op.cardId && checklist.status === "ok") {
          const item = checklist.items.find(i => i.id === op.itemId);
          if (item) was = item.done;
          checklist = { ...checklist, items: checklist.items.map(i => (i.id === op.itemId ? { ...i, done } : i)) };
        }
        if (was === null) cols = foldCount(cols, op.cardId, done ? 1 : -1, 0);
        else if (was !== done) cols = foldCount(cols, op.cardId, done ? 1 : -1, 0);
      } else if (op.kind === "addItem" && r.kind === "addItem") {
        const item: Item = { id: r.item.id, text: r.item.text ?? op.text, done: Boolean(r.item.done) };
        let present = false;
        if (checklist && checklist.cardId === op.cardId && checklist.status === "ok") {
          present = checklist.items.some(i => i.id === item.id);
          if (!present) checklist = { ...checklist, items: [...checklist.items, item] };
        }
        if (!present) cols = foldCount(cols, op.cardId, item.done ? 1 : 0, 1);
      }
      return { ...s, ops, cols, checklist };
    }

    case "declined": {
      const op = s.ops.find(o => o.opId === a.opId);
      if (!op) return s;
      const next: State = { ...s, ops: s.ops.filter(o => o.opId !== a.opId) };
      switch (op.kind) {
        case "move": next.moveError = a.error; break;
        case "add": next.addError = a.error; break;
        case "archive": next.archiveError = a.error; break;
        case "rename":
          if (s.selected === op.id) next.renameError = { cardId: op.id, message: a.error };
          break;
        case "toggle": case "addItem":
          if (s.selected === op.cardId) next.itemError = { cardId: op.cardId, message: a.error };
          break;
      }
      return next;
    }

    case "select":
      if (s.selected === a.id) return s;
      return { ...s, selected: a.id, checklist: { cardId: a.id, status: "loading" }, renameError: null, itemError: null };
    case "checklistLoading":
      if (s.selected !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "loading" } };
    case "checklistLoaded":
      if (s.selected !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "ok", items: a.items } };
    case "checklistFailed":
      if (s.selected !== a.cardId) return s;
      return { ...s, checklist: { cardId: a.cardId, status: "error", error: a.error } };
  }
}

export default function Board() {
  const [state, dispatch] = useReducer(reducer, initial);
  const colGen = useRef<Record<Column, number>>({ todo: 0, doing: 0, done: 0 });
  const checklistGen = useRef(0);
  const nextId = useRef(1);

  const loadColumn = useCallback((column: Column) => {
    const my = ++colGen.current[column];
    api.fetchCards(column).then(
      cards => { if (colGen.current[column] === my) dispatch({ type: "colLoaded", column, cards }); },
      (err: unknown) => { if (colGen.current[column] === my) dispatch({ type: "colFailed", column, error: messageOf(err) }); },
    );
  }, []);

  useEffect(() => {
    const gens = colGen.current;
    for (const c of COLUMNS) loadColumn(c);
    return () => { for (const c of COLUMNS) gens[c]++; };
  }, [loadColumn]);

  // What the latest render saw, for callbacks that settle later.
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; });
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const ref = checklistGen;
    return () => { mounted.current = false; ref.current++; };
  }, []);

  // After a declined write the screen may be out of step with the shared server (someone else may have changed it),
  // so the parts it touched are asked again, quietly, once none of this page's writes are still out.
  const outstanding = useRef(0);
  const acceptSeq = useRef(0);
  const dirtyCols = useRef(new Set<Column>());
  const dirtyChecklist = useRef(new Set<number>());

  const resync = () => {
    if (!mounted.current || outstanding.current > 0) return;
    const s = stateRef.current;
    const cols = [...dirtyCols.current];
    const lists = [...dirtyChecklist.current];
    dirtyCols.current.clear();
    dirtyChecklist.current.clear();
    for (const column of cols) {
      if (s.cols[column].status !== "ok") continue;
      const my = ++colGen.current[column];
      const seq = acceptSeq.current;
      api.fetchCards(column).then(
        cards => {
          if (colGen.current[column] !== my) return;
          if (acceptSeq.current !== seq) { dirtyCols.current.add(column); resync(); return; }
          dispatch({ type: "colRefreshed", column, cards });
        },
        () => { /* keep what is shown; the next write will try again */ },
      );
    }
    for (const cardId of lists) {
      const cl = s.checklist;
      if (s.selected !== cardId || !cl || cl.cardId !== cardId || cl.status !== "ok") continue;
      const my = ++checklistGen.current;
      const seq = acceptSeq.current;
      api.fetchChecklist(cardId).then(
        items => {
          if (checklistGen.current !== my) return;
          if (acceptSeq.current !== seq) { dirtyChecklist.current.add(cardId); resync(); return; }
          dispatch({ type: "checklistRefreshed", cardId, items });
        },
        () => { /* keep what is shown */ },
      );
    }
  };

  const columnOf = (id: number): Column[] => {
    const at = findCard(showBoard(stateRef.current.cols, []), id);
    return at ? [at.column] : [...COLUMNS];
  };

  const markDirty = (op: Op) => {
    switch (op.kind) {
      case "add":
        dirtyCols.current.add("todo");
        break;
      case "move": case "rename": case "archive":
        for (const c of COLUMNS) dirtyCols.current.add(c);
        break;
      case "toggle": case "addItem":
        for (const c of columnOf(op.cardId)) dirtyCols.current.add(c);
        dirtyChecklist.current.add(op.cardId);
        break;
    }
  };

  const retryColumn = (column: Column) => {
    dispatch({ type: "colLoading", column });
    loadColumn(column);
  };

  const loadChecklist = (cardId: number) => {
    const my = ++checklistGen.current;
    api.fetchChecklist(cardId).then(
      items => { if (checklistGen.current === my) dispatch({ type: "checklistLoaded", cardId, items }); },
      (err: unknown) => { if (checklistGen.current === my) dispatch({ type: "checklistFailed", cardId, error: messageOf(err) }); },
    );
  };

  /** Sends a write: it shows at once, then is folded in when accepted or dropped when declined. */
  const run = <T,>(op: Op, send: () => Promise<T>, toResult: (v: T) => Result) => {
    dispatch({ type: "start", op });
    outstanding.current++;
    const declined = (err: unknown) => {
      outstanding.current--;
      dispatch({ type: "declined", opId: op.opId, error: messageOf(err) });
      markDirty(op);
      resync();
    };
    let sent: Promise<T>;
    try {
      sent = send();
    } catch (err) {
      declined(err);
      return;
    }
    sent.then(
      v => {
        outstanding.current--;
        acceptSeq.current++;
        dispatch({ type: "accepted", opId: op.opId, result: toResult(v) });
        resync();
      },
      declined,
    );
  };
  const newId = () => nextId.current++;

  const shown = showBoard(state.cols, state.ops);
  const doing = shown.doing;
  const wipFull = doing.status !== "ok" || doing.cards.length >= WIP_LIMIT;

  const move = (id: number, column: Column, index: number) => {
    run({ kind: "move", opId: newId(), id, column, index }, () => api.moveCard(id, column, index),
      v => ({ kind: "move", id: v?.id ?? id, column: v?.column ?? column, index: v?.index ?? index }));
  };

  const add = (title: string) => {
    const opId = newId();
    run({ kind: "add", opId, tempId: -opId, title }, () => api.addCard("todo", title),
      v => ({ kind: "add", id: v.id, title: v.title }));
  };

  const select = (id: number) => {
    if (state.selected === id) return;
    dispatch({ type: "select", id });
    loadChecklist(id);
  };

  const retryChecklist = (cardId: number) => {
    dispatch({ type: "checklistLoading", cardId });
    loadChecklist(cardId);
  };

  const rename = (id: number, title: string) => {
    run({ kind: "rename", opId: newId(), id, title }, () => api.renameCard(id, title),
      v => ({ kind: "rename", id, title: v?.title ?? title }));
  };

  const archive = (id: number) => {
    checklistGen.current++;
    run({ kind: "archive", opId: newId(), id }, () => api.archiveCard(id), () => ({ kind: "archive" }));
  };

  const toggle = (cardId: number, itemId: number, done: boolean) => {
    run({ kind: "toggle", opId: newId(), cardId, itemId, done }, () => api.toggleItem(cardId, itemId, done),
      v => ({ kind: "toggle", done: typeof v?.done === "boolean" ? v.done : done }));
  };

  const addItem = (cardId: number, text: string) => {
    const opId = newId();
    run({ kind: "addItem", opId, cardId, tempId: -opId, text }, () => api.addItem(cardId, text),
      v => ({ kind: "addItem", item: v }));
  };

  const selected = state.selected === null ? null : findCard(shown, state.selected);
  const checklist = state.checklist;
  let items: ShownItem[] | null = null;
  if (selected && checklist && checklist.cardId === selected.card.id && checklist.status === "ok") {
    items = showChecklist(checklist.items, state.ops, selected.card.id);
  }

  return (
    <section className="board-page">
      {state.moveError !== null && <p className="error" role="alert" data-testid="move-error">move error: {state.moveError}</p>}
      {state.archiveError !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {state.archiveError}</p>}
      <div className="board">
        <div className="columns">
          {COLUMNS.map((column, ci) => (
            <ColumnView
              key={column}
              column={column}
              col={shown[column]}
              selectedId={state.selected}
              onRetry={() => retryColumn(column)}
              onSelect={select}
              buttons={(card, index, count) => {
                const left = ci > 0 ? COLUMNS[ci - 1] : null;
                const right = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
                const blocked = (target: Column) => {
                  const t = shown[target];
                  if (t.status !== "ok") return true;
                  return target === "doing" && wipFull;
                };
                const bottomOf = (target: Column) => {
                  const t = shown[target];
                  return t.status === "ok" ? t.cards.length : 0;
                };
                return (
                  <>
                    {left && (
                      <button type="button" data-testid="left" aria-label={`move #${card.id} left`} disabled={blocked(left)}
                        onClick={() => move(card.id, left, bottomOf(left))}>left</button>
                    )}
                    {right && (
                      <button type="button" data-testid="right" aria-label={`move #${card.id} right`} disabled={blocked(right)}
                        onClick={() => move(card.id, right, bottomOf(right))}>right</button>
                    )}
                    {index > 0 && (
                      <button type="button" data-testid="up" aria-label={`move #${card.id} up`}
                        onClick={() => move(card.id, column, index - 1)}>up</button>
                    )}
                    {index < count - 1 && (
                      <button type="button" data-testid="down" aria-label={`move #${card.id} down`}
                        onClick={() => move(card.id, column, index + 1)}>down</button>
                    )}
                  </>
                );
              }}
              footer={column === "todo" ? (
                <NewCard canAdd={shown.todo.status === "ok"} error={state.addError} onAdd={add} />
              ) : null}
            />
          ))}
        </div>
        <aside className="detail" data-testid="detail">
          {selected ? (
            <Detail
              key={selected.card.id}
              card={selected.card}
              column={selected.column}
              checklist={checklist}
              items={items}
              renameError={state.renameError?.cardId === selected.card.id ? state.renameError.message : null}
              itemError={state.itemError?.cardId === selected.card.id ? state.itemError.message : null}
              onRename={title => rename(selected.card.id, title)}
              onArchive={() => archive(selected.card.id)}
              onToggle={(itemId, done) => toggle(selected.card.id, itemId, done)}
              onAddItem={text => addItem(selected.card.id, text)}
              onRetryChecklist={() => retryChecklist(selected.card.id)}
            />
          ) : (
            <p>select a card</p>
          )}
        </aside>
      </div>
    </section>
  );
}

function ColumnView(props: {
  column: Column;
  col: ShownCol;
  selectedId: number | null;
  onRetry: () => void;
  onSelect: (id: number) => void;
  buttons: (card: ShownCard, index: number, count: number) => React.ReactNode;
  footer: React.ReactNode;
}) {
  const { column, col } = props;
  const name = COLUMN_NAMES[column];
  return (
    <div className="column" data-testid={`col-${column}`}>
      <h2 data-testid={`head-${column}`}>{col.status === "ok" ? `${name} (${col.cards.length})` : name}</h2>
      {col.status === "loading" && <p>loading</p>}
      {col.status === "error" && (
        <p className="error">
          error: {col.error}{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={props.onRetry}>retry</button>
        </p>
      )}
      {col.status === "ok" && (
        <ul className="cards">
          {col.cards.map((card, index) => (
            <li key={card.id} className="card-row">
              {card.adding ? (
                <div className="card adding" data-testid="card">{`${card.title} (adding…)`}</div>
              ) : (
                <>
                  <button type="button" className="card" data-testid="card" aria-pressed={props.selectedId === card.id}
                    onClick={() => props.onSelect(card.id)}>
                    {`#${card.id} ${card.title} · ${card.done}/${card.total}`}
                  </button>
                  <span className="moves">{props.buttons(card, index, col.cards.length)}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {props.footer}
    </div>
  );
}

function NewCard(props: { canAdd: boolean; error: string | null; onAdd: (title: string) => void }) {
  const [title, setTitle] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t || !props.canAdd) return;
    setTitle("");
    props.onAdd(t);
  };
  return (
    <form className="new-card" onSubmit={submit}>
      <input data-testid="new-card" aria-label="new card title" value={title} maxLength={200}
        onChange={e => setTitle(e.target.value)} placeholder="New card" />
      <button type="submit" data-testid="add-card" disabled={!props.canAdd}>add</button>
      {props.error !== null && <p className="error" role="alert" data-testid="add-error">add error: {props.error}</p>}
    </form>
  );
}

function Detail(props: {
  card: ShownCard;
  column: Column;
  checklist: Checklist | null;
  items: ShownItem[] | null;
  renameError: string | null;
  itemError: string | null;
  onRename: (title: string) => void;
  onArchive: () => void;
  onToggle: (itemId: number, done: boolean) => void;
  onAddItem: (text: string) => void;
  onRetryChecklist: () => void;
}) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const { card, checklist, items } = props;

  const submitRename = (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    props.onRename(t);
  };
  const submitItem = (e: React.FormEvent) => {
    e.preventDefault();
    const t = itemText.trim();
    if (!t || !items) return;
    setItemText("");
    props.onAddItem(t);
  };

  const doneCount = items ? items.filter(i => i.done).length : 0;

  return (
    <div className="detail-body">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAMES[props.column]}`}</p>

      <form onSubmit={submitRename}>
        <input data-testid="title-input" aria-label="new title" value={title} maxLength={200}
          onChange={e => setTitle(e.target.value)} placeholder="New title" />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {props.renameError !== null && <p className="error" role="alert">rename error: {props.renameError}</p>}

      <button type="button" data-testid="archive" onClick={props.onArchive}>archive</button>

      <div data-testid="checklist" className="checklist">
        {checklist?.status === "loading" && <p>loading checklist</p>}
        {checklist?.status === "error" && (
          <p className="error">
            checklist error: {checklist.error}{" "}
            <button type="button" data-testid="retry-checklist" onClick={props.onRetryChecklist}>retry</button>
          </p>
        )}
        {items && (
          <>
            <ul>
              {items.map(item => (
                <li key={item.id}>
                  <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${item.adding ? " (adding…)" : ""}`}</span>
                  {!item.adding && (
                    <>
                      {" "}
                      <button type="button" data-testid="toggle" onClick={() => props.onToggle(item.id, !item.done)}>toggle</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
          </>
        )}
      </div>

      <form onSubmit={submitItem}>
        <input data-testid="item-input" aria-label="new checklist item" value={itemText} maxLength={200}
          onChange={e => setItemText(e.target.value)} placeholder="New item" />
        <button type="submit" data-testid="add-item" disabled={!items}>add item</button>
      </form>
      {props.itemError !== null && <p className="error" role="alert">item error: {props.itemError}</p>}
    </div>
  );
}
