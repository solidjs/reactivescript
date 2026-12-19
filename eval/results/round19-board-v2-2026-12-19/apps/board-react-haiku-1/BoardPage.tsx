import { useEffect, useReducer, useState, type Dispatch, type FormEvent, type ReactNode } from "react";
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
  type Column,
} from "./api.js";
import { errorMessage } from "./errorMessage";
import {
  COLUMNS,
  COLUMN_NAME,
  boardReducer,
  initialBoard,
  locate,
  planMove,
  type Action,
  type Board,
  type CardView,
  type Checklist,
  type ColumnState,
  type Cols,
  type Dir,
  type ItemView,
  type Plan,
} from "./boardState";

const DIRS: readonly Dir[] = ["left", "right", "up", "down"];

let keySeq = 0;
/** keys for cards and items added on this page, which exist before the server answers */
function nextKey(): string {
  keySeq += 1;
  return `n${keySeq}`;
}

function loadColumn(dispatch: Dispatch<Action>, column: Column): void {
  fetchCards(column).then(
    cards => dispatch({ type: "columnLoaded", column, cards }),
    (e: unknown) => dispatch({ type: "columnFailed", column, message: errorMessage(e) }),
  );
}

function loadChecklist(dispatch: Dispatch<Action>, cardId: number): void {
  fetchChecklist(cardId).then(
    items => dispatch({ type: "checklistLoaded", cardId, items }),
    (e: unknown) => dispatch({ type: "checklistFailed", cardId, message: errorMessage(e) }),
  );
}

function startMove(dispatch: Dispatch<Action>, id: number, from: { column: Column; index: number }, plan: Plan): void {
  dispatch({ type: "moveStart", id, to: plan.column, index: plan.index });
  moveCard(id, plan.column, plan.serverIndex).catch((e: unknown) =>
    dispatch({ type: "moveRollback", id, column: from.column, index: from.index, message: errorMessage(e) }),
  );
}

function startArchive(dispatch: Dispatch<Action>, board: Board): void {
  const id = board.selected;
  if (id === null) return;
  const found = locate(board.cols, id);
  if (!found) return;
  dispatch({ type: "archiveStart", id });
  archiveCard(id).catch((e: unknown) =>
    dispatch({
      type: "archiveRollback",
      column: found.column,
      index: found.index,
      card: found.card,
      message: errorMessage(e),
    }),
  );
}

function startRename(dispatch: Dispatch<Action>, id: number, previous: string, title: string): void {
  dispatch({ type: "renameStart", id, title });
  renameCard(id, title).catch((e: unknown) =>
    dispatch({ type: "renameRollback", id, title: previous, message: errorMessage(e) }),
  );
}

function startAdd(dispatch: Dispatch<Action>, title: string): void {
  const key = nextKey();
  dispatch({ type: "addStart", key, title });
  addCard("todo", title).then(
    card => dispatch({ type: "addAccepted", key, id: card.id }),
    (e: unknown) => dispatch({ type: "addRollback", key, message: errorMessage(e) }),
  );
}

function startToggle(dispatch: Dispatch<Action>, cardId: number, itemId: number, done: boolean): void {
  dispatch({ type: "toggleStart", cardId, itemId, done });
  toggleItem(cardId, itemId, done).catch((e: unknown) =>
    dispatch({ type: "toggleRollback", cardId, itemId, done, message: errorMessage(e) }),
  );
}

function startItemAdd(dispatch: Dispatch<Action>, cardId: number, text: string): void {
  const key = nextKey();
  dispatch({ type: "itemAddStart", cardId, key, text });
  addItem(cardId, text).then(
    item => dispatch({ type: "itemAdded", cardId, key, item }),
    (e: unknown) => dispatch({ type: "itemAddRollback", cardId, key, message: errorMessage(e) }),
  );
}

export function BoardPage() {
  const [board, dispatch] = useReducer(boardReducer, initialBoard);
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
    for (const column of COLUMNS) loadColumn(dispatch, column);
  }, []);

  const selectedId = board.selected;
  const selected = selectedId === null ? undefined : locate(board.cols, selectedId);

  function select(id: number) {
    if (board.selected === id && board.checklist?.status !== "error") return;
    dispatch({ type: "select", id });
    loadChecklist(dispatch, id);
  }

  function retry(column: Column) {
    dispatch({ type: "columnLoading", column });
    loadColumn(dispatch, column);
  }

  function submitAdd(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || board.cols.todo.status !== "ready") return;
    setNewTitle("");
    startAdd(dispatch, title);
  }

  return (
    <div className="page">
      {board.moveError !== null && (
        <p role="alert" data-testid="move-error">{`move error: ${board.moveError}`}</p>
      )}
      {board.archiveError !== null && (
        <p role="alert" data-testid="archive-error">{`archive error: ${board.archiveError}`}</p>
      )}
      <div className="board">
        <div className="columns">
          {COLUMNS.map(column => (
            <BoardColumn
              key={column}
              column={column}
              state={board.cols[column]}
              cols={board.cols}
              selectedId={selectedId}
              onRetry={() => retry(column)}
              onSelect={select}
              onMove={(id, from, plan) => startMove(dispatch, id, from, plan)}
            >
              {column === "todo" && (
                <>
                  <form onSubmit={submitAdd} className="inline-form">
                    <input
                      data-testid="new-card"
                      aria-label="New card title"
                      value={newTitle}
                      onChange={e => setNewTitle(e.target.value)}
                    />
                    <button
                      type="submit"
                      data-testid="add-card"
                      disabled={board.cols.todo.status !== "ready" || !newTitle.trim()}
                    >
                      add
                    </button>
                  </form>
                  {board.addError !== null && (
                    <p role="alert" data-testid="add-error">{`add error: ${board.addError}`}</p>
                  )}
                </>
              )}
            </BoardColumn>
          ))}
        </div>
        <section data-testid="detail" aria-label="Selected card" className="detail">
          {selectedId !== null && selected !== undefined ? (
            <CardDetail
              key={selected.card.key}
              id={selectedId}
              title={selected.card.title}
              column={selected.column}
              checklist={board.checklist}
              renameError={board.renameError}
              itemError={board.itemError}
              dispatch={dispatch}
              onArchive={() => startArchive(dispatch, board)}
            />
          ) : (
            <p>select a card</p>
          )}
        </section>
      </div>
    </div>
  );
}

type BoardColumnProps = {
  column: Column;
  state: ColumnState;
  cols: Cols;
  selectedId: number | null;
  onRetry: () => void;
  onSelect: (id: number) => void;
  onMove: (id: number, from: { column: Column; index: number }, plan: Plan) => void;
  children?: ReactNode;
};

function BoardColumn({ column, state, cols, selectedId, onRetry, onSelect, onMove, children }: BoardColumnProps) {
  const name = COLUMN_NAME[column];
  return (
    <section data-testid={`col-${column}`} aria-label={name} className="column">
      <h2 data-testid={`head-${column}`}>{state.status === "ready" ? `${name} (${state.cards.length})` : name}</h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <div>
          <p role="alert">{`error: ${state.message}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={onRetry}>
            retry
          </button>
        </div>
      )}
      {state.status === "ready" && (
        <ul className="cards">
          {state.cards.map((card, index) => (
            <CardRow
              key={card.key}
              card={card}
              column={column}
              index={index}
              cols={cols}
              selected={card.id !== null && card.id === selectedId}
              onSelect={onSelect}
              onMove={onMove}
            />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

type CardRowProps = {
  card: CardView;
  column: Column;
  index: number;
  cols: Cols;
  selected: boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, from: { column: Column; index: number }, plan: Plan) => void;
};

function CardRow({ card, column, index, cols, selected, onSelect, onMove }: CardRowProps) {
  const id = card.id;
  if (id === null) {
    return (
      <li className="card-row">
        <div data-testid="card" className="card pending">{`${card.title} (adding…)`}</div>
      </li>
    );
  }
  const from = { column, index };
  return (
    <li className="card-row">
      <button
        type="button"
        data-testid="card"
        aria-pressed={selected}
        className="card"
        onClick={() => onSelect(id)}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <div className="moves">
        {DIRS.map(dir => {
          const plan = planMove(cols, column, index, dir);
          if (plan === null) return null;
          return (
            <button
              key={dir}
              type="button"
              data-testid={dir}
              disabled={plan.disabled}
              onClick={() => onMove(id, from, plan)}
            >
              {dir}
            </button>
          );
        })}
      </div>
    </li>
  );
}

type CardDetailProps = {
  id: number;
  title: string;
  column: Column;
  checklist: Checklist | null;
  renameError: Board["renameError"];
  itemError: Board["itemError"];
  dispatch: Dispatch<Action>;
  onArchive: () => void;
};

function CardDetail({ id, title, column, checklist, renameError, itemError, dispatch, onArchive }: CardDetailProps) {
  const [titleDraft, setTitleDraft] = useState("");
  const cl = checklist !== null && checklist.cardId === id ? checklist : null;
  const shownRenameError = renameError !== null && renameError.cardId === id ? renameError.message : null;
  const shownItemError = itemError !== null && itemError.cardId === id ? itemError.message : null;

  function submitRename(e: FormEvent) {
    e.preventDefault();
    const next = titleDraft.trim();
    if (!next) return;
    setTitleDraft("");
    startRename(dispatch, id, title, next);
  }

  return (
    <>
      <h2>{`#${id} ${title}`}</h2>
      <p>{`in ${COLUMN_NAME[column]}`}</p>
      <form onSubmit={submitRename} className="inline-form">
        <input
          data-testid="title-input"
          aria-label="Card title"
          value={titleDraft}
          onChange={e => setTitleDraft(e.target.value)}
        />
        <button type="submit" data-testid="rename" disabled={!titleDraft.trim()}>
          rename
        </button>
      </form>
      {shownRenameError !== null && <p role="alert">{`rename error: ${shownRenameError}`}</p>}
      <button type="button" data-testid="archive" onClick={onArchive}>
        archive
      </button>
      <section data-testid="checklist" aria-label="Checklist">
        {cl?.status === "loading" && <p>loading checklist</p>}
        {cl?.status === "error" && <p role="alert">{`checklist error: ${cl.message}`}</p>}
        {cl?.status === "ready" && <ReadyChecklist cardId={id} items={cl.items} dispatch={dispatch} />}
      </section>
      {shownItemError !== null && <p role="alert">{`item error: ${shownItemError}`}</p>}
    </>
  );
}

function ReadyChecklist({ cardId, items, dispatch }: { cardId: number; items: ItemView[]; dispatch: Dispatch<Action> }) {
  const [draft, setDraft] = useState("");
  const doneCount = items.filter(i => i.done).length;

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    startItemAdd(dispatch, cardId, text);
  }

  return (
    <>
      <ul className="items">
        {items.map(item => (
          <ItemRow key={item.key} cardId={cardId} item={item} dispatch={dispatch} />
        ))}
      </ul>
      <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
      <form onSubmit={submit} className="inline-form">
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          value={draft}
          onChange={e => setDraft(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={!draft.trim()}>
          add
        </button>
      </form>
    </>
  );
}

function ItemRow({ cardId, item, dispatch }: { cardId: number; item: ItemView; dispatch: Dispatch<Action> }) {
  const { id: itemId, text, done } = item;
  return (
    <li className="item-row">
      <span data-testid="item">{itemId === null ? `[ ] ${text} (adding…)` : `${done ? "[x]" : "[ ]"} ${text}`}</span>
      {itemId !== null && (
        <button type="button" data-testid="toggle" onClick={() => startToggle(dispatch, cardId, itemId, !done)}>
          toggle
        </button>
      )}
    </li>
  );
}
