import { useEffect, useReducer, useState, type CSSProperties, type Dispatch, type FormEvent, type ReactNode } from "react";
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api";
import {
  COLUMNS,
  LABEL,
  WIP_LIMIT,
  initialBoard,
  locate,
  messageOf,
  reduce,
  toBoardCard,
  type Action,
  type BoardCard,
  type BoardState,
  type Column,
  type ColumnState,
} from "./boardState";

type Dir = "left" | "right" | "up" | "down";
type CheckStatus = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready" };
type Item = { key: string; id: number | null; text: string; done: boolean };

/** a local key for a card or item the server has not answered yet */
let keySeq = 0;
const nextKey = (): string => `n${++keySeq}`;

function cardsOf(state: BoardState, column: Column): BoardCard[] {
  const c = state.columns[column];
  return c.status === "ready" ? c.cards : [];
}

/** loads one column when the page opens, and again on each retry (attempt) */
function useLoadColumn(column: Column, attempt: number, dispatch: Dispatch<Action>): void {
  useEffect(() => {
    let alive = true;
    fetchCards(column).then(
      cards => {
        if (alive) dispatch({ type: "loaded", column, cards: cards.map(toBoardCard) });
      },
      (e: unknown) => {
        if (alive) dispatch({ type: "loadFailed", column, message: messageOf(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [column, attempt, dispatch]);
}

export function BoardPage() {
  const [board, dispatch] = useReducer(reduce, initialBoard);
  useLoadColumn("todo", board.attempts.todo, dispatch);
  useLoadColumn("doing", board.attempts.doing, dispatch);
  useLoadColumn("done", board.attempts.done, dispatch);

  const doingFull = cardsOf(board, "doing").length >= WIP_LIMIT;
  const blocked = (to: Column): boolean =>
    board.columns[to].status !== "ready" || (to === "doing" && doingFull);

  function move(column: Column, index: number, dir: Dir) {
    const card = cardsOf(board, column)[index];
    if (card === undefined || card.id === null) return;
    const id = card.id;
    const pos = COLUMNS.indexOf(column);
    let to = column;
    let toIndex = index;
    if (dir === "left" || dir === "right") {
      to = COLUMNS[pos + (dir === "left" ? -1 : 1)];
      toIndex = cardsOf(board, to).length;
    } else {
      toIndex = index + (dir === "up" ? -1 : 1);
    }
    dispatch({ type: "move", id, to, toIndex });
    moveCard(id, to, toIndex).catch((e: unknown) =>
      dispatch({ type: "moveDeclined", id, card, from: column, fromIndex: index, message: `move error: ${messageOf(e)}` }),
    );
  }

  function addNew(title: string) {
    const key = nextKey();
    dispatch({ type: "addStart", key, title });
    addCard("todo", title).then(
      created => dispatch({ type: "addAccepted", key, id: created.id }),
      (e: unknown) => dispatch({ type: "addDeclined", key, message: `add error: ${messageOf(e)}` }),
    );
  }

  function rename(id: number, title: string, previous: string) {
    dispatch({ type: "renameStart", id, title });
    renameCard(id, title).catch((e: unknown) =>
      dispatch({ type: "renameDeclined", id, previous, message: `rename error: ${messageOf(e)}` }),
    );
  }

  function archive(card: BoardCard, column: Column, index: number) {
    const id = card.id;
    if (id === null) return;
    dispatch({ type: "archiveStart", id });
    archiveCard(id).catch((e: unknown) =>
      dispatch({ type: "archiveDeclined", id, card, column, index, message: `archive error: ${messageOf(e)}` }),
    );
  }

  return (
    <div>
      {board.moveError !== null && <p role="alert" data-testid="move-error">{board.moveError}</p>}
      {board.archiveError !== null && <p role="alert" data-testid="archive-error">{board.archiveError}</p>}
      <div style={layoutStyle}>
        <div style={columnsStyle}>
          {COLUMNS.map(column => (
            <ColumnView
              key={column}
              column={column}
              state={board.columns[column]}
              selected={board.selected}
              blocked={blocked}
              onMove={move}
              onSelect={id => dispatch({ type: "select", id })}
              onRetry={() => dispatch({ type: "retry", column })}
            >
              {column === "todo" && (
                <>
                  <TextForm
                    testId="new-card"
                    label="New card title"
                    buttonTestId="add-card"
                    buttonLabel="add"
                    enabled={board.columns.todo.status === "ready"}
                    onSubmit={addNew}
                  />
                  {board.addError !== null && <p role="alert" data-testid="add-error">{board.addError}</p>}
                </>
              )}
            </ColumnView>
          ))}
        </div>
        <Detail board={board} dispatch={dispatch} onRename={rename} onArchive={archive} />
      </div>
    </div>
  );
}

function ColumnView({
  column,
  state,
  selected,
  blocked,
  onMove,
  onSelect,
  onRetry,
  children,
}: {
  column: Column;
  state: ColumnState;
  selected: number | null;
  blocked: (to: Column) => boolean;
  onMove: (column: Column, index: number, dir: Dir) => void;
  onSelect: (id: number) => void;
  onRetry: () => void;
  children?: ReactNode;
}) {
  const cards = state.status === "ready" ? state.cards : null;
  const heading = cards === null ? LABEL[column] : `${LABEL[column]} (${cards.length})`;
  return (
    <section data-testid={`col-${column}`} aria-label={LABEL[column]} style={columnStyle}>
      <h2 data-testid={`head-${column}`} style={headingStyle}>{heading}</h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <div role="alert">
          <p>{`error: ${state.message}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={onRetry}>retry</button>
        </div>
      )}
      {cards !== null && (
        <ul style={listStyle}>
          {cards.map((card, index) => (
            <CardRow
              key={card.key}
              column={column}
              cards={cards}
              index={index}
              selected={selected}
              blocked={blocked}
              onMove={onMove}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

function CardRow({
  column,
  cards,
  index,
  selected,
  blocked,
  onMove,
  onSelect,
}: {
  column: Column;
  cards: BoardCard[];
  index: number;
  selected: number | null;
  blocked: (to: Column) => boolean;
  onMove: (column: Column, index: number, dir: Dir) => void;
  onSelect: (id: number) => void;
}) {
  const card = cards[index];
  const id = card.id;
  if (id === null) {
    return (
      <li style={rowStyle}>
        <span data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  const pos = COLUMNS.indexOf(column);
  const above = index > 0 ? cards[index - 1] : null;
  const below = index < cards.length - 1 ? cards[index + 1] : null;
  return (
    <li style={rowStyle}>
      <button
        type="button"
        data-testid="card"
        aria-pressed={selected === id}
        onClick={() => onSelect(id)}
        style={cardStyle}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <span style={movesStyle}>
        {pos > 0 && (
          <MoveButton dir="left" disabled={blocked(COLUMNS[pos - 1])} onClick={() => onMove(column, index, "left")} />
        )}
        {pos < COLUMNS.length - 1 && (
          <MoveButton dir="right" disabled={blocked(COLUMNS[pos + 1])} onClick={() => onMove(column, index, "right")} />
        )}
        {above !== null && above.id !== null && (
          <MoveButton dir="up" onClick={() => onMove(column, index, "up")} />
        )}
        {below !== null && below.id !== null && (
          <MoveButton dir="down" onClick={() => onMove(column, index, "down")} />
        )}
      </span>
    </li>
  );
}

function MoveButton({ dir, disabled = false, onClick }: { dir: Dir; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid={dir} disabled={disabled} onClick={onClick}>
      {dir}
    </button>
  );
}

function Detail({
  board,
  dispatch,
  onRename,
  onArchive,
}: {
  board: BoardState;
  dispatch: Dispatch<Action>;
  onRename: (id: number, title: string, previous: string) => void;
  onArchive: (card: BoardCard, column: Column, index: number) => void;
}) {
  const selectedId = board.selected;
  const located = selectedId === null ? null : locate(board.columns, selectedId);
  if (selectedId === null || located === null) {
    return (
      <aside style={detailStyle} data-testid="detail">
        <p>select a card</p>
      </aside>
    );
  }
  const { card, column, index } = located;
  return (
    <aside style={detailStyle} data-testid="detail">
      <h2 style={{ marginTop: 0, fontSize: 18 }}>{`#${selectedId} ${card.title}`}</h2>
      <p>{`in ${LABEL[column]}`}</p>
      <TextForm
        key={`rename-${selectedId}`}
        testId="title-input"
        label="Card title"
        buttonTestId="rename"
        buttonLabel="rename"
        onSubmit={title => onRename(selectedId, title, card.title)}
      />
      {board.renameError !== null && <p role="alert">{board.renameError}</p>}
      <button type="button" data-testid="archive" onClick={() => onArchive(card, column, index)}>
        archive
      </button>
      <Checklist key={`checklist-${selectedId}`} cardId={selectedId} itemError={board.itemError} dispatch={dispatch} />
    </aside>
  );
}

function Checklist({
  cardId,
  itemError,
  dispatch,
}: {
  cardId: number;
  itemError: string | null;
  dispatch: Dispatch<Action>;
}) {
  const [status, setStatus] = useState<CheckStatus>({ kind: "loading" });
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    let alive = true;
    fetchChecklist(cardId).then(
      list => {
        if (!alive) return;
        setItems(list.map(i => ({ key: `s${i.id}`, id: i.id, text: i.text, done: i.done })));
        setStatus({ kind: "ready" });
      },
      (e: unknown) => {
        if (alive) setStatus({ kind: "error", message: messageOf(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [cardId]);

  function toggle(item: Item) {
    const itemId = item.id;
    if (itemId === null) return;
    const next = !item.done;
    dispatch({ type: "clearItemError" });
    setItems(prev => prev.map(i => (i.key === item.key ? { ...i, done: next } : i)));
    dispatch({ type: "count", id: cardId, doneDelta: next ? 1 : -1, totalDelta: 0 });
    toggleItem(cardId, itemId, next).catch((e: unknown) => {
      setItems(prev => prev.map(i => (i.key === item.key ? { ...i, done: item.done } : i)));
      dispatch({ type: "count", id: cardId, doneDelta: next ? -1 : 1, totalDelta: 0 });
      dispatch({ type: "itemError", id: cardId, message: `item error: ${messageOf(e)}` });
    });
  }

  function addNewItem(text: string) {
    const key = nextKey();
    dispatch({ type: "clearItemError" });
    setItems(prev => [...prev, { key, id: null, text, done: false }]);
    dispatch({ type: "count", id: cardId, doneDelta: 0, totalDelta: 1 });
    addItem(cardId, text).then(
      created =>
        setItems(prev =>
          prev.map(i => (i.key === key ? { key, id: created.id, text: created.text, done: created.done } : i)),
        ),
      (e: unknown) => {
        setItems(prev => prev.filter(i => i.key !== key));
        dispatch({ type: "count", id: cardId, doneDelta: 0, totalDelta: -1 });
        dispatch({ type: "itemError", id: cardId, message: `item error: ${messageOf(e)}` });
      },
    );
  }

  const ready = status.kind === "ready";
  const doneCount = items.filter(i => i.done).length;
  return (
    <section>
      <div data-testid="checklist">
        {status.kind === "loading" && "loading checklist"}
        {status.kind === "error" && `checklist error: ${status.message}`}
        {status.kind === "ready" && (
          <ul style={listStyle}>
            {items.map(item => (
              <li key={item.key} style={rowStyle}>
                <span data-testid="item">
                  {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                </span>
                {item.id !== null && (
                  <button type="button" data-testid="toggle" onClick={() => toggle(item)}>
                    toggle
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {ready && <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>}
      {ready && (
        <TextForm testId="item-input" label="New checklist item" buttonTestId="add-item" buttonLabel="add" onSubmit={addNewItem} />
      )}
      {itemError !== null && <p role="alert">{itemError}</p>}
    </section>
  );
}

/** a text input and its button; submitting a non-blank value clears the input and passes the trimmed value on */
function TextForm({
  testId,
  label,
  buttonTestId,
  buttonLabel,
  enabled = true,
  onSubmit,
}: {
  testId: string;
  label: string;
  buttonTestId: string;
  buttonLabel: string;
  enabled?: boolean;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = text.trim();
    if (!enabled || value === "") return;
    setText("");
    onSubmit(value);
  }
  return (
    <form onSubmit={submit} style={formStyle}>
      <input
        data-testid={testId}
        aria-label={label}
        value={text}
        disabled={!enabled}
        onChange={e => setText(e.target.value)}
        style={{ flex: "1 1 auto", minWidth: 0 }}
      />
      <button type="submit" data-testid={buttonTestId} disabled={!enabled}>
        {buttonLabel}
      </button>
    </form>
  );
}

const layoutStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" };
const columnsStyle: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 12, flex: "3 1 560px", minWidth: 0 };
const columnStyle: CSSProperties = { flex: "1 1 170px", minWidth: 0, background: "#f4f4f5", borderRadius: 8, padding: 10 };
const headingStyle: CSSProperties = { fontSize: 16, margin: "4px 0 8px" };
const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0 };
const rowStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginBottom: 6 };
const cardStyle: CSSProperties = { textAlign: "left", flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" };
const movesStyle: CSSProperties = { display: "flex", gap: 2 };
const formStyle: CSSProperties = { display: "flex", gap: 6, marginBottom: 8 };
const detailStyle: CSSProperties = { flex: "1 1 260px", minWidth: 0, border: "1px solid #d4d4d8", borderRadius: 8, padding: 12 };
