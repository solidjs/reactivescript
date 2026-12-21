import { useEffect, useReducer, useState, type Dispatch, type FormEvent } from "react";
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem, type Column } from "./api.js";
import {
  COLUMNS,
  LABEL,
  boardReducer,
  errorMessage,
  initialBoard,
  locateCard,
  moveTarget,
  type Action,
  type BoardCard,
  type BoardState,
  type Dir,
  type ListItem,
  type Move,
} from "./board.js";

const DIRS: Dir[] = ["left", "right", "up", "down"];

/** a key for a card or item that the server has not answered yet */
const newUid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2)}`;

function loadColumn(column: Column, dispatch: Dispatch<Action>) {
  fetchCards(column).then(
    cards => dispatch({ type: "columnLoaded", column, cards }),
    e => dispatch({ type: "columnFailed", column, error: errorMessage(e) }),
  );
}

export default function BoardPage() {
  const [board, dispatch] = useReducer(boardReducer, initialBoard);
  const [newTitle, setNewTitle] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const [itemDraft, setItemDraft] = useState("");

  useEffect(() => {
    for (const column of COLUMNS) loadColumn(column, dispatch);
  }, []);

  function onMove(card: BoardCard, from: { column: Column; index: number }, dir: Dir) {
    if (card.id === null) return;
    const target = moveTarget(board, from, dir);
    if (!target || target.disabled) return;
    const move: Move = { uid: card.uid, from, to: target.to };
    dispatch({ type: "moveStarted", move });
    moveCard(card.id, target.to.column, target.to.index).then(
      () => {},
      e => dispatch({ type: "moveFailed", move, error: errorMessage(e) }),
    );
  }

  function submitNewCard(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || board.columns.todo.status !== "ready") return;
    const uid = newUid("new");
    setNewTitle("");
    dispatch({ type: "addStarted", uid, title });
    addCard("todo", title).then(
      card => dispatch({ type: "addAccepted", uid, id: card.id }),
      err => dispatch({ type: "addFailed", uid, error: errorMessage(err) }),
    );
  }

  function select(card: BoardCard) {
    if (card.id === null || board.selectedId === card.id) return;
    const id = card.id;
    setRenameDraft("");
    dispatch({ type: "selected", id });
    fetchChecklist(id).then(
      items => dispatch({ type: "checklistLoaded", cardId: id, items }),
      err => dispatch({ type: "checklistFailed", cardId: id, error: errorMessage(err) }),
    );
  }

  function submitRename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const id = board.selectedId;
    const title = renameDraft.trim();
    const hit = id === null ? null : locateCard(board, c => c.id === id);
    if (id === null || !hit || !title) return;
    const oldTitle = hit.card.title;
    setRenameDraft("");
    dispatch({ type: "renameStarted", id, title });
    renameCard(id, title).then(
      () => {},
      err => dispatch({ type: "renameFailed", id, oldTitle, error: errorMessage(err) }),
    );
  }

  function archive(id: number) {
    const hit = locateCard(board, c => c.id === id);
    if (!hit) return;
    const at = { column: hit.column, index: hit.index };
    const card = hit.card;
    dispatch({ type: "archiveStarted", id });
    archiveCard(id).then(
      () => {},
      err => dispatch({ type: "archiveFailed", card, at, error: errorMessage(err) }),
    );
  }

  function toggle(item: ListItem) {
    const cl = board.checklist;
    if (!cl || cl.status !== "ready" || item.id === null) return;
    const cardId = cl.cardId;
    const itemId = item.id;
    const done = !item.done;
    const delta = done ? 1 : -1;
    dispatch({ type: "toggled", cardId, itemId, done, delta, error: "" });
    toggleItem(cardId, itemId, done).then(
      () => {},
      err => dispatch({ type: "toggled", cardId, itemId, done: item.done, delta: -delta, error: errorMessage(err) }),
    );
  }

  function submitItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cl = board.checklist;
    const text = itemDraft.trim();
    if (!cl || cl.status !== "ready" || !text) return;
    const cardId = cl.cardId;
    const uid = newUid("pending");
    setItemDraft("");
    dispatch({ type: "itemStarted", cardId, uid, text });
    addItem(cardId, text).then(
      item => dispatch({ type: "itemAccepted", cardId, uid, item }),
      err => dispatch({ type: "itemFailed", cardId, uid, error: errorMessage(err) }),
    );
  }

  function renderCard(column: Column, card: BoardCard, index: number) {
    const from = { column, index };
    const isSelected = card.id !== null && card.id === board.selectedId;
    return (
      <li key={card.uid} className="card-row">
        {card.id === null ? (
          <div data-testid="card" className="card">{`${card.title} (adding…)`}</div>
        ) : (
          <button
            type="button"
            data-testid="card"
            className={isSelected ? "card selected" : "card"}
            aria-pressed={isSelected}
            onClick={() => select(card)}
          >
            {`#${card.id} ${card.title} · ${card.done}/${card.total}`}
          </button>
        )}
        {card.id !== null && (
          <div className="moves">
            {DIRS.map(dir => {
              const target = moveTarget(board, from, dir);
              if (!target) return null;
              return (
                <button
                  key={dir}
                  type="button"
                  data-testid={dir}
                  disabled={target.disabled}
                  onClick={() => onMove(card, from, dir)}
                >
                  {dir}
                </button>
              );
            })}
          </div>
        )}
      </li>
    );
  }

  function renderColumn(column: Column) {
    const col = board.columns[column];
    const heading = col.status === "ready" ? `${LABEL[column]} (${col.cards.length})` : LABEL[column];
    return (
      <section key={column} data-testid={`col-${column}`} className="column" aria-label={LABEL[column]}>
        <h2 data-testid={`head-${column}`}>{heading}</h2>
        {column === "todo" && (
          <form onSubmit={submitNewCard} className="row">
            <input
              data-testid="new-card"
              aria-label="New card title"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
            />
            <button type="submit" data-testid="add-card" disabled={col.status !== "ready"}>add</button>
          </form>
        )}
        {col.status === "loading" && <p>loading</p>}
        {col.status === "error" && (
          <div>
            <p role="alert">{`error: ${col.error}`}</p>
            <button
              type="button"
              data-testid={`retry-${column}`}
              onClick={() => {
                dispatch({ type: "columnLoading", column });
                loadColumn(column, dispatch);
              }}
            >
              retry
            </button>
          </div>
        )}
        {col.status === "ready" && <ul>{col.cards.map((card, i) => renderCard(column, card, i))}</ul>}
      </section>
    );
  }

  function renderChecklist(cl: BoardState["checklist"]) {
    if (!cl || cl.status === "loading") return <p>loading checklist</p>;
    if (cl.status === "error") return <p role="alert">{`checklist error: ${cl.error}`}</p>;
    const done = cl.items.filter(it => it.done).length;
    return (
      <>
        <ul>
          {cl.items.map(item => (
            <li key={item.uid} className="item-row">
              <div data-testid="item">
                {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
              </div>
              {item.id !== null && (
                <button type="button" data-testid="toggle" onClick={() => toggle(item)}>toggle</button>
              )}
            </li>
          ))}
        </ul>
        <p data-testid="progress">{`${done}/${cl.items.length} done`}</p>
      </>
    );
  }

  function renderDetail() {
    const id = board.selectedId;
    const hit = id === null ? null : locateCard(board, c => c.id === id);
    if (id === null || !hit) return <p>select a card</p>;
    return (
      <>
        <h2>{`#${id} ${hit.card.title}`}</h2>
        <p>{`in ${LABEL[hit.column]}`}</p>
        <form onSubmit={submitRename} className="row">
          <input
            data-testid="title-input"
            aria-label="New title"
            value={renameDraft}
            onChange={e => setRenameDraft(e.target.value)}
          />
          <button type="submit" data-testid="rename">rename</button>
        </form>
        {board.renameError && <p role="alert">{`rename error: ${board.renameError}`}</p>}
        <button type="button" data-testid="archive" onClick={() => archive(id)}>archive</button>
        <section data-testid="checklist">{renderChecklist(board.checklist)}</section>
        <form onSubmit={submitItem} className="row">
          <input
            data-testid="item-input"
            aria-label="New checklist item"
            value={itemDraft}
            onChange={e => setItemDraft(e.target.value)}
          />
          <button type="submit" data-testid="add-item" disabled={board.checklist?.status !== "ready"}>add item</button>
        </form>
        {board.itemError && <p role="alert">{`item error: ${board.itemError}`}</p>}
      </>
    );
  }

  return (
    <div className="board">
      {board.moveError && <p role="alert" data-testid="move-error">{`move error: ${board.moveError}`}</p>}
      {board.addError && <p role="alert" data-testid="add-error">{`add error: ${board.addError}`}</p>}
      {board.archiveError && <p role="alert" data-testid="archive-error">{`archive error: ${board.archiveError}`}</p>}
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap", flex: "1 1 480px" }}>
          {COLUMNS.map(renderColumn)}
        </div>
        <aside data-testid="detail" style={{ flex: "0 1 300px" }}>{renderDetail()}</aside>
      </div>
    </div>
  );
}
