import { useEffect, useReducer, useRef, useState, type CSSProperties, type Dispatch, type FormEvent, type ReactNode } from "react";
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem, type Column } from "./api";
import {
  boardReducer,
  COLUMNS,
  COLUMN_NAMES,
  displayed,
  errorMessage,
  initialBoard,
  locate,
  moveButtons,
  newUid,
  type Board,
  type BoardAction,
  type BoardCard,
  type MoveButton,
} from "./board";
import { Detail } from "./Detail";

function loadColumn(dispatch: Dispatch<BoardAction>, column: Column): void {
  fetchCards(column).then(
    cards => dispatch({ type: "column-loaded", column, cards }),
    (e: unknown) => dispatch({ type: "column-failed", column, message: errorMessage(e) }),
  );
}

export default function BoardPage() {
  const [board, dispatch] = useReducer(boardReducer, initialBoard);
  const selectedId = board.selected;
  const opened = useRef(false);

  useEffect(() => {
    // one load per visit, even when StrictMode runs the effect twice
    if (opened.current) return;
    opened.current = true;
    for (const column of COLUMNS) loadColumn(dispatch, column);
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    fetchChecklist(selectedId).then(
      items => dispatch({ type: "checklist-loaded", id: selectedId, items }),
      (e: unknown) => dispatch({ type: "checklist-failed", id: selectedId, message: errorMessage(e) }),
    );
  }, [selectedId]);

  function retry(column: Column) {
    dispatch({ type: "column-loading", column });
    loadColumn(dispatch, column);
  }

  function select(id: number) {
    dispatch({ type: "select", id });
  }

  function move(id: number, button: MoveButton) {
    const found = locate(board, id);
    if (!found) return;
    dispatch({ type: "move", id, to: button.to, index: button.index });
    moveCard(id, button.to, button.index).catch((err: unknown) =>
      dispatch({
        type: "move-declined",
        id,
        to: button.to,
        origin: { column: found.column, index: found.index },
        message: errorMessage(err),
      }),
    );
  }

  function addTodo(title: string) {
    const uid = newUid();
    dispatch({ type: "add", uid, title });
    addCard("todo", title).then(
      card => dispatch({ type: "add-accepted", uid, id: card.id }),
      (err: unknown) => dispatch({ type: "add-declined", uid, message: errorMessage(err) }),
    );
  }

  function rename(id: number, title: string) {
    const found = locate(board, id);
    if (!found) return;
    dispatch({ type: "rename", id, title });
    renameCard(id, title).catch((err: unknown) =>
      dispatch({
        type: "rename-declined",
        id,
        attempted: title,
        previous: found.card.title,
        message: errorMessage(err),
      }),
    );
  }

  function archive(id: number) {
    const found = locate(board, id);
    if (!found) return;
    dispatch({ type: "archive", id });
    archiveCard(id).catch((err: unknown) =>
      dispatch({
        type: "archive-declined",
        id,
        card: found.card,
        origin: { column: found.column, index: found.index },
        message: errorMessage(err),
      }),
    );
  }

  function toggle(cardId: number, itemId: number, done: boolean) {
    dispatch({ type: "item-toggle", cardId, itemId, done });
    toggleItem(cardId, itemId, done).catch((err: unknown) =>
      dispatch({ type: "item-toggle-declined", cardId, itemId, attempted: done, message: errorMessage(err) }),
    );
  }

  function addChecklistItem(cardId: number, text: string) {
    const uid = newUid();
    dispatch({ type: "item-add", cardId, uid, text });
    addItem(cardId, text).then(
      item => dispatch({ type: "item-add-accepted", cardId, uid, item }),
      (err: unknown) => dispatch({ type: "item-add-declined", cardId, uid, message: errorMessage(err) }),
    );
  }

  const selected = selectedId === null ? null : locate(board, selectedId);

  return (
    <div style={pageStyle}>
      <div style={columnsStyle}>
        {COLUMNS.map(column => (
          <ColumnView
            key={column}
            column={column}
            board={board}
            onMove={move}
            onSelect={select}
            onRetry={retry}
          >
            {column === "todo" && <AddCardForm enabled={board.cols.todo.status === "ok"} onAdd={addTodo} />}
          </ColumnView>
        ))}
      </div>
      {board.moveError !== null && <p data-testid="move-error">{`move error: ${board.moveError}`}</p>}
      {board.addError !== null && <p data-testid="add-error">{`add error: ${board.addError}`}</p>}
      {board.archiveError !== null && <p data-testid="archive-error">{`archive error: ${board.archiveError}`}</p>}
      <aside>
        {selectedId !== null && selected ? (
          <Detail
            key={selectedId}
            id={selectedId}
            card={displayed(board, selected.card)}
            column={selected.column}
            checklist={board.checklist}
            renameError={board.renameError}
            itemError={board.itemError}
            onRename={title => rename(selectedId, title)}
            onToggle={(itemId, done) => toggle(selectedId, itemId, done)}
            onAddItem={text => addChecklistItem(selectedId, text)}
            onArchive={() => archive(selectedId)}
          />
        ) : (
          <section data-testid="detail" style={detailStyle}>
            <p>select a card</p>
          </section>
        )}
      </aside>
    </div>
  );
}

type ColumnViewProps = {
  column: Column;
  board: Board;
  onMove: (id: number, button: MoveButton) => void;
  onSelect: (id: number) => void;
  onRetry: (column: Column) => void;
  children?: ReactNode;
};

function ColumnView({ column, board, onMove, onSelect, onRetry, children }: ColumnViewProps) {
  const state = board.cols[column];
  const name = COLUMN_NAMES[column];
  return (
    <section data-testid={`col-${column}`} style={columnStyle}>
      <h2 data-testid={`head-${column}`} style={headingStyle}>
        {state.status === "ok" ? `${name} (${state.cards.length})` : name}
      </h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <>
          <p>{`error: ${state.error}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => onRetry(column)}>
            retry
          </button>
        </>
      )}
      {state.status === "ok" && (
        <ul style={listStyle}>
          {state.cards.map(raw => {
            const card = displayed(board, raw);
            return (
              <CardRow
                key={card.uid}
                card={card}
                selected={card.id !== null && card.id === board.selected}
                buttons={card.id === null ? [] : moveButtons(board, card.id)}
                onMove={onMove}
                onSelect={onSelect}
              />
            );
          })}
        </ul>
      )}
      {children}
    </section>
  );
}

type CardRowProps = {
  card: BoardCard;
  selected: boolean;
  buttons: MoveButton[];
  onMove: (id: number, button: MoveButton) => void;
  onSelect: (id: number) => void;
};

function CardRow({ card, selected, buttons, onMove, onSelect }: CardRowProps) {
  const id = card.id;
  if (id === null) {
    return (
      <li style={rowStyle}>
        <span data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  return (
    <li style={rowStyle}>
      <button
        type="button"
        data-testid="card"
        aria-pressed={selected}
        onClick={() => onSelect(id)}
        style={cardStyle}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      {buttons.map(b => (
        <button
          key={b.dir}
          type="button"
          data-testid={b.dir}
          disabled={b.disabled}
          onClick={() => onMove(id, b)}
        >
          {b.dir}
        </button>
      ))}
    </li>
  );
}

function AddCardForm({ enabled, onAdd }: { enabled: boolean; onAdd: (title: string) => void }) {
  const [draft, setDraft] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.trim();
    if (!title || !enabled) return;
    setDraft("");
    onAdd(title);
  }
  return (
    <form onSubmit={submit} style={formStyle}>
      <input
        data-testid="new-card"
        aria-label="New card title"
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={!enabled}>
        add
      </button>
    </form>
  );
}

const pageStyle: CSSProperties = { display: "grid", gap: 16 };
const columnsStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 };
const columnStyle: CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: 12, minWidth: 0 };
const headingStyle: CSSProperties = { fontSize: 18, margin: "0 0 8px" };
const listStyle: CSSProperties = { listStyle: "none", padding: 0, margin: "0 0 8px" };
const rowStyle: CSSProperties = { display: "flex", flexWrap: "nowrap", gap: 4, alignItems: "center", marginBottom: 6 };
const cardStyle: CSSProperties = { flex: "1 1 auto", minWidth: 0, cursor: "pointer", padding: "4px 0" };
const formStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };
const detailStyle: CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: 12 };
