import { useEffect, useReducer, useRef, useState, type Dispatch, type ReactNode } from "react";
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
import {
  COLUMNS,
  COLUMN_NAMES,
  DIRS,
  boardReducer,
  initialBoard,
  locate,
  messageOf,
  moveOptions,
  type BoardAction,
  type BoardState,
  type Entry,
  type ListItem,
  type MoveOptions,
  type Place,
} from "./boardState";

function fetchColumn(column: Column, dispatch: Dispatch<BoardAction>, live: () => boolean) {
  fetchCards(column).then(
    cards => {
      if (live()) dispatch({ type: "columnLoaded", column, cards });
    },
    (e: unknown) => {
      if (live()) dispatch({ type: "columnFailed", column, message: messageOf(e) });
    },
  );
}

type OnMove = (id: number, from: Place, to: Column, index: number) => void;

function CardRow({
  column,
  index,
  entry,
  board,
  selected,
  onSelect,
  onMove,
}: {
  column: Column;
  index: number;
  entry: Entry;
  board: BoardState;
  selected: boolean;
  onSelect: (id: number) => void;
  onMove: OnMove;
}) {
  const id = entry.id;
  const pending = id === null;
  const options: MoveOptions = id === null ? {} : moveOptions(board.columns, { column, index });
  const label = pending
    ? `${entry.title} (adding…)`
    : `#${entry.id} ${entry.title} · ${entry.done}/${entry.total}`;

  return (
    <li className="card-row">
      <button
        type="button"
        className="card"
        data-testid="card"
        aria-pressed={selected}
        disabled={pending}
        onClick={() => {
          if (id !== null) onSelect(id);
        }}
      >
        {label}
      </button>
      {id !== null && (
        <div className="moves">
          {DIRS.map(dir => {
            const opt = options[dir];
            if (!opt) return null;
            return (
              <button
                key={dir}
                type="button"
                data-testid={dir}
                disabled={!opt.enabled}
                onClick={() => onMove(id, { column, index }, opt.to, opt.index)}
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

function BoardColumn({
  column,
  board,
  selectedId,
  onSelect,
  onMove,
  onRetry,
  children,
}: {
  column: Column;
  board: BoardState;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onMove: OnMove;
  onRetry: (column: Column) => void;
  children?: ReactNode;
}) {
  const name = COLUMN_NAMES[column];
  const state = board.columns[column];
  return (
    <section className="column" data-testid={`col-${column}`} aria-label={name}>
      <h2 data-testid={`head-${column}`}>
        {state.status === "ready" ? `${name} (${state.cards.length})` : name}
      </h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <div>
          <p role="alert">{`error: ${state.message}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => onRetry(column)}>
            retry
          </button>
        </div>
      )}
      {state.status === "ready" && (
        <ul className="cards">
          {state.cards.map((entry, index) => (
            <CardRow
              key={entry.key}
              column={column}
              index={index}
              entry={entry}
              board={board}
              selected={entry.id !== null && entry.id === selectedId}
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

function Detail({
  board,
  titleInput,
  onTitleInput,
  itemInput,
  onItemInput,
  onRename,
  onArchive,
  onToggle,
  onAddItem,
}: {
  board: BoardState;
  titleInput: string;
  onTitleInput: (v: string) => void;
  itemInput: string;
  onItemInput: (v: string) => void;
  onRename: () => void;
  onArchive: () => void;
  onToggle: (item: ListItem) => void;
  onAddItem: () => void;
}) {
  const found = board.selectedId === null ? null : locate(board.columns, board.selectedId);
  const cl = board.checklist;
  const ready = cl !== null && cl.status === "ready";

  return (
    <aside className="detail" data-testid="detail" aria-label="Selected card">
      {!found ? (
        <p>select a card</p>
      ) : (
        <>
          <h2>{`#${found.entry.id} ${found.entry.title}`}</h2>
          <p>{`in ${COLUMN_NAMES[found.column]}`}</p>

          <form
            onSubmit={e => {
              e.preventDefault();
              onRename();
            }}
          >
            <input
              data-testid="title-input"
              aria-label="Card title"
              value={titleInput}
              onChange={e => onTitleInput(e.target.value)}
            />
            <button type="submit" data-testid="rename">
              rename
            </button>
          </form>
          {board.errors.rename && <p role="alert">{board.errors.rename}</p>}

          <button type="button" data-testid="archive" onClick={onArchive}>
            archive
          </button>

          <section data-testid="checklist" aria-label="Checklist">
            {cl?.status === "loading" && <p>loading checklist</p>}
            {cl?.status === "error" && <p role="alert">{`checklist error: ${cl.message}`}</p>}
            {cl?.status === "ready" && (
              <ul>
                {cl.items.map(item => (
                  <li key={item.key}>
                    <span data-testid="item">
                      {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                    </span>
                    {item.id !== null && (
                      <button type="button" data-testid="toggle" onClick={() => onToggle(item)}>
                        toggle
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {cl?.status === "ready" && (
            <p data-testid="progress">
              {`${cl.items.filter(i => i.done).length}/${cl.items.length} done`}
            </p>
          )}

          <form
            onSubmit={e => {
              e.preventDefault();
              onAddItem();
            }}
          >
            <input
              data-testid="item-input"
              aria-label="New checklist item"
              value={itemInput}
              disabled={!ready}
              onChange={e => onItemInput(e.target.value)}
            />
            <button type="submit" data-testid="add-item" disabled={!ready}>
              add item
            </button>
          </form>
          {board.errors.item && <p role="alert">{board.errors.item}</p>}
        </>
      )}
    </aside>
  );
}

export default function BoardPage() {
  const [board, dispatch] = useReducer(boardReducer, initialBoard);
  const [newTitle, setNewTitle] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [itemInput, setItemInput] = useState("");
  const counter = useRef(0);

  useEffect(() => {
    let live = true;
    for (const column of COLUMNS) fetchColumn(column, dispatch, () => live);
    return () => {
      live = false;
    };
  }, []);

  function retry(column: Column) {
    dispatch({ type: "columnLoading", column });
    fetchColumn(column, dispatch, () => true);
  }

  function select(id: number) {
    if (id === board.selectedId) return;
    counter.current += 1;
    const token = counter.current;
    setTitleInput("");
    setItemInput("");
    dispatch({ type: "select", id, token });
    fetchChecklist(id).then(
      items => dispatch({ type: "checklistLoaded", token, items }),
      (e: unknown) => dispatch({ type: "checklistFailed", token, message: messageOf(e) }),
    );
  }

  function moveTo(id: number, from: Place, to: Column, index: number) {
    dispatch({ type: "clearError", field: "move" });
    dispatch({ type: "move", id, column: to, index });
    moveCard(id, to, index).catch((e: unknown) => {
      dispatch({ type: "move", id, column: from.column, index: from.index });
      dispatch({ type: "setError", field: "move", message: `move error: ${messageOf(e)}` });
    });
  }

  function addToTodo() {
    const title = newTitle.trim();
    if (!title || board.columns.todo.status !== "ready") return;
    counter.current += 1;
    const key = `add-${counter.current}`;
    dispatch({ type: "clearError", field: "add" });
    dispatch({ type: "addPending", key, title });
    setNewTitle("");
    addCard("todo", title).then(
      card => dispatch({ type: "addAccepted", key, id: card.id }),
      (e: unknown) => {
        dispatch({ type: "removeByKey", key });
        dispatch({ type: "setError", field: "add", message: `add error: ${messageOf(e)}` });
      },
    );
  }

  function rename() {
    const id = board.selectedId;
    const title = titleInput.trim();
    if (id === null || !title) return;
    const found = locate(board.columns, id);
    if (!found) return;
    dispatch({ type: "clearError", field: "rename" });
    dispatch({ type: "rename", id, title });
    renameCard(id, title).catch((e: unknown) =>
      dispatch({ type: "renameFailed", id, title: found.entry.title, message: `rename error: ${messageOf(e)}` }),
    );
  }

  function archive() {
    const id = board.selectedId;
    if (id === null) return;
    const found = locate(board.columns, id);
    if (!found) return;
    dispatch({ type: "archive", id });
    archiveCard(id).catch((e: unknown) =>
      dispatch({ type: "archiveFailed", found, message: `archive error: ${messageOf(e)}` }),
    );
  }

  function toggle(item: ListItem) {
    const cl = board.checklist;
    if (!cl || cl.status !== "ready" || item.id === null) return;
    const cardId = cl.cardId;
    const itemId = item.id;
    const done = !item.done;
    dispatch({ type: "clearError", field: "item" });
    dispatch({ type: "toggle", cardId, itemId, done });
    toggleItem(cardId, itemId, done).catch((e: unknown) =>
      dispatch({ type: "toggle", cardId, itemId, done: !done, failure: `item error: ${messageOf(e)}` }),
    );
  }

  function addItemToSelected() {
    const cl = board.checklist;
    const text = itemInput.trim();
    if (!cl || cl.status !== "ready" || !text) return;
    const cardId = cl.cardId;
    counter.current += 1;
    const key = `item-add-${counter.current}`;
    dispatch({ type: "clearError", field: "item" });
    dispatch({ type: "addItemPending", cardId, key, text });
    setItemInput("");
    addItem(cardId, text).then(
      item => dispatch({ type: "addItemAccepted", cardId, key, item }),
      (e: unknown) => dispatch({ type: "addItemFailed", cardId, key, message: `item error: ${messageOf(e)}` }),
    );
  }

  const todo = board.columns.todo;
  const addForm = (
    <form
      className="add"
      onSubmit={e => {
        e.preventDefault();
        addToTodo();
      }}
    >
      <input
        data-testid="new-card"
        aria-label="New card title"
        value={newTitle}
        disabled={todo.status !== "ready"}
        onChange={e => setNewTitle(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={todo.status !== "ready"}>
        add
      </button>
      {board.errors.add && <p role="alert" data-testid="add-error">{board.errors.add}</p>}
    </form>
  );

  return (
    <div className="board-page">
      {board.errors.move && <p role="alert" data-testid="move-error">{board.errors.move}</p>}
      {board.errors.archive && <p role="alert" data-testid="archive-error">{board.errors.archive}</p>}
      <div className="board-body">
        <div className="columns">
          {COLUMNS.map(column => (
            <BoardColumn
              key={column}
              column={column}
              board={board}
              selectedId={board.selectedId}
              onSelect={select}
              onMove={moveTo}
              onRetry={retry}
            >
              {column === "todo" ? addForm : null}
            </BoardColumn>
          ))}
        </div>
        <Detail
          board={board}
          titleInput={titleInput}
          onTitleInput={setTitleInput}
          itemInput={itemInput}
          onItemInput={setItemInput}
          onRename={rename}
          onArchive={archive}
          onToggle={toggle}
          onAddItem={addItemToSelected}
        />
      </div>
    </div>
  );
}
