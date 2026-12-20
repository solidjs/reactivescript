import { useEffect, useReducer, useRef, useState } from "react";
import * as api from "./api.js";
import type { Column } from "./api.js";
import { boardReducer, boardView, initialBoard } from "./boardState";
import type { Action, BoardState, ErrorField } from "./boardState";
import { COLUMNS, COLUMN_NAMES, WIP_LIMIT, findCard, message, nextId } from "./model";
import type { Op, VCard } from "./model";
import { Detail } from "./Detail";

type Dispatch = (a: Action) => void;

function loadColumn(dispatch: Dispatch, col: Column, background: boolean) {
  const req = nextId();
  dispatch({ type: "colStart", col, req, background });
  api.fetchCards(col).then(
    cards => dispatch({ type: "colLoaded", col, req, cards }),
    (e: unknown) => dispatch({ type: "colFailed", col, req, error: message(e) }),
  );
}

function loadList(dispatch: Dispatch, cardId: number, req: number) {
  api.fetchChecklist(cardId).then(
    items => dispatch({ type: "listLoaded", req, items }),
    (e: unknown) => dispatch({ type: "listFailed", req, error: message(e) }),
  );
}

export default function Board() {
  const [state, dispatch] = useReducer(boardReducer, undefined, initialBoard);
  const [newTitle, setNewTitle] = useState("");
  const latest = useRef<BoardState>(state);
  useEffect(() => {
    latest.current = state;
  });

  useEffect(() => {
    let live = true;
    for (const col of COLUMNS) {
      api.fetchCards(col).then(
        cards => { if (live) dispatch({ type: "colLoaded", col, req: 0, cards }); },
        (e: unknown) => { if (live) dispatch({ type: "colFailed", col, req: 0, error: message(e) }); },
      );
    }
    return () => { live = false; };
  }, []);

  /** Brings the shown data back in line with the server (other people change it too) after a write settles. */
  const refresh = (cardId: number | null) => {
    const s = latest.current;
    for (const col of COLUMNS) if (s.cols[col].status === "ok") loadColumn(dispatch, col, true);
    if (cardId !== null && s.list && s.list.cardId === cardId && s.list.status === "ok") {
      const req = nextId();
      dispatch({ type: "listStart", cardId, req });
      loadList(dispatch, cardId, req);
    }
  };

  /** Shows a write at once, sends it, then settles it. */
  const write = <T,>(
    op: Op,
    clear: ErrorField,
    send: () => Promise<T>,
    onOk: (r: T) => Partial<Op> | undefined,
    errorPrefix: string,
    opts: { deselect?: boolean; cardId?: number; list?: boolean } = {},
  ) => {
    dispatch({ type: "write", op, clear, deselect: opts.deselect });
    let promise: Promise<T>;
    try {
      promise = send();
    } catch (e) {
      promise = Promise.reject(e);
    }
    promise.then(
      r => {
        dispatch({ type: "settle", seq: op.seq, ok: true, patch: onOk(r) });
        refresh(opts.list && opts.cardId !== undefined ? opts.cardId : null);
      },
      (e: unknown) => {
        dispatch({ type: "settle", seq: op.seq, ok: false, error: { field: clear, message: `${errorPrefix}: ${message(e)}`, cardId: opts.cardId } });
        refresh(opts.list && opts.cardId !== undefined ? opts.cardId : null);
      },
    );
  };

  const view = boardView(state);
  const doingCount = view.cols.doing.length;

  const retry = (col: Column) => loadColumn(dispatch, col, false);

  const move = (card: VCard, to: Column, index: number) => {
    if (card.id === null) return;
    const id = card.id;
    const op: Op = { kind: "move", seq: nextId(), accepted: false, id, to, index };
    write(op, "moveError", () => api.moveCard(id, to, index), () => undefined, "move error");
  };

  const addCard = () => {
    const title = newTitle.trim();
    if (!title) return;
    setNewTitle("");
    const op: Op = { kind: "add", seq: nextId(), accepted: false, title, id: null };
    write(op, "addError", () => api.addCard("todo", title), r => ({ id: r.id, title: r.title }), "add error");
  };

  const select = (id: number) => {
    if (state.selected === id) return;
    const req = nextId();
    dispatch({ type: "select", id, req });
    loadList(dispatch, id, req);
  };

  const rename = (id: number, title: string) => {
    const op: Op = { kind: "rename", seq: nextId(), accepted: false, id, title };
    write(op, "renameError", () => api.renameCard(id, title), () => undefined, "rename error", { cardId: id });
  };

  const archive = (id: number) => {
    const op: Op = { kind: "archive", seq: nextId(), accepted: false, id };
    write(op, "archiveError", () => api.archiveCard(id), () => undefined, "archive error", { deselect: true });
  };

  const toggle = (cardId: number, itemId: number, done: boolean) => {
    const op: Op = { kind: "toggle", seq: nextId(), accepted: false, cardId, itemId, done, delta: done ? 1 : -1 };
    write(op, "itemError", () => api.toggleItem(cardId, itemId, done), () => undefined, "item error", { cardId, list: true });
  };

  const addItem = (cardId: number, text: string) => {
    const op: Op = { kind: "addItem", seq: nextId(), accepted: false, cardId, text, item: null };
    write(op, "itemError", () => api.addItem(cardId, text), r => ({ item: r }), "item error", { cardId, list: true });
  };

  const selectedAt = state.selected !== null ? findCard(view.cols, state.selected) : null;
  const list = state.list && state.selected !== null && state.list.cardId === state.selected ? state.list : null;
  const shownItems = view.list && list && view.list.cardId === list.cardId ? view.list.items : [];

  return (
    <div className="board-page">
      <div className="board">
        {COLUMNS.map((col, ci) => {
          const c = state.cols[col];
          const cards = view.cols[col];
          const ok = c.status === "ok";
          const canEnter = (target: Column) =>
            state.cols[target].status === "ok" && (target !== "doing" || doingCount < WIP_LIMIT);
          return (
            <section key={col} className="column" data-testid={`col-${col}`} aria-label={COLUMN_NAMES[col]}>
              <h2 data-testid={`head-${col}`}>{ok ? `${COLUMN_NAMES[col]} (${cards.length})` : COLUMN_NAMES[col]}</h2>
              {c.status === "loading" && <p className="status">loading</p>}
              {c.status === "error" && (
                <p className="status error">
                  <span>{`error: ${c.error}`}</span>{" "}
                  <button type="button" data-testid={`retry-${col}`} onClick={() => retry(col)}>retry</button>
                </p>
              )}
              {ok && (
                <ul className="cards">
                  {cards.map((card, i) => {
                    const left = ci > 0 ? COLUMNS[ci - 1] : null;
                    const right = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
                    const isSel = card.id !== null && card.id === state.selected;
                    return (
                      <li key={card.key} className={isSel ? "card-row selected" : "card-row"}>
                        {card.id === null ? (
                          <span data-testid="card" className="card pending">{`${card.title} (adding…)`}</span>
                        ) : (
                          <span
                            data-testid="card"
                            className="card"
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSel}
                            onClick={() => select(card.id!)}
                            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(card.id!); } }}
                          >{`#${card.id} ${card.title} · ${card.done}/${card.total}`}</span>
                        )}
                        {card.id !== null && (
                          <span className="moves">
                            {left && (
                              <button type="button" data-testid="left" disabled={!canEnter(left)}
                                onClick={() => move(card, left, view.cols[left].length)}>left</button>
                            )}
                            {right && (
                              <button type="button" data-testid="right" disabled={!canEnter(right)}
                                onClick={() => move(card, right, view.cols[right].length)}>right</button>
                            )}
                            {i > 0 && (
                              <button type="button" data-testid="up" onClick={() => move(card, col, i - 1)}>up</button>
                            )}
                            {i < cards.length - 1 && (
                              <button type="button" data-testid="down" onClick={() => move(card, col, i + 1)}>down</button>
                            )}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {col === "todo" && (
                <form className="add-card" onSubmit={e => { e.preventDefault(); addCard(); }}>
                  <input data-testid="new-card" aria-label="New card title" placeholder="New card" value={newTitle}
                    onChange={e => setNewTitle(e.target.value)} />
                  <button type="submit" data-testid="add-card">add</button>
                </form>
              )}
              {col === "todo" && state.addError !== null && <p className="error" data-testid="add-error">{state.addError}</p>}
            </section>
          );
        })}
      </div>
      {state.moveError !== null && <p className="error" data-testid="move-error">{state.moveError}</p>}
      {state.archiveError !== null && <p className="error" data-testid="archive-error">{state.archiveError}</p>}
      {selectedAt && selectedAt.card.id !== null ? (
        <Detail
          key={selectedAt.card.id}
          card={{ id: selectedAt.card.id, title: selectedAt.card.title }}
          column={selectedAt.col}
          list={list}
          items={shownItems}
          renameError={state.renameError && state.renameError.cardId === state.selected ? state.renameError.message : null}
          itemError={state.itemError && state.itemError.cardId === state.selected ? state.itemError.message : null}
          onRename={rename}
          onArchive={archive}
          onToggle={toggle}
          onAddItem={addItem}
        />
      ) : (
        <aside className="detail" data-testid="detail"><p>select a card</p></aside>
      )}
    </div>
  );
}
