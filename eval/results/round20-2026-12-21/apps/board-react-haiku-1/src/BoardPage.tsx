import { useEffect, useState, type FormEvent } from "react";
import { addCard, addItem, archiveCard, fetchChecklist, moveCard, renameCard, toggleItem, type Column } from "./api";
import {
  COLUMNS,
  COLUMN_NAMES,
  DIRECTIONS,
  EMPTY_BOARD,
  appendCard,
  destination,
  findCard,
  loadColumn,
  messageOf,
  putCard,
  readyCards,
  relocate,
  setColumn,
  takeCard,
  tempKey,
  updateCard,
  type Board,
  type Direction,
  type LocalCard,
} from "./boardState";

type ChecklistRow = { key: string; id: number | null; text: string; done: boolean };

type Checklist =
  | { cardId: number; status: "error"; message: string }
  | { cardId: number; status: "ready"; items: ChecklistRow[] };

function patchItems(
  prev: Checklist | null,
  cardId: number,
  change: (items: ChecklistRow[]) => ChecklistRow[],
): Checklist | null {
  if (!prev || prev.cardId !== cardId || prev.status !== "ready") return prev;
  return { ...prev, items: change(prev.items) };
}

const pageStyle = { display: "flex", gap: "24px", alignItems: "flex-start", flexWrap: "wrap" } as const;
const columnStyle = { flex: "1 1 220px", minWidth: "200px" } as const;
const listStyle = { listStyle: "none", padding: 0, margin: 0 } as const;
const rowStyle = { display: "flex", gap: "6px", alignItems: "center", marginBottom: "6px" } as const;
const cardStyle = { flex: 1, textAlign: "left" } as const;
const detailStyle = { flex: "1 1 260px", minWidth: "240px", borderLeft: "1px solid #ccc", paddingLeft: "16px" } as const;
const errorStyle = { color: "#b00020" } as const;

export function BoardPage() {
  const [board, setBoard] = useState<Board>(EMPTY_BOARD);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [itemInput, setItemInput] = useState("");
  const [itemError, setItemError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    for (const column of COLUMNS) {
      loadColumn(column).then((state) => {
        if (live) setBoard((prev) => setColumn(prev, column, state));
      });
    }
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    const cardId = selectedId;
    let live = true;
    fetchChecklist(cardId).then(
      (items) => {
        if (live) {
          setChecklist({
            cardId,
            status: "ready",
            items: items.map((item) => ({ key: `item-${item.id}`, id: item.id, text: item.text, done: item.done })),
          });
        }
      },
      (e: unknown) => {
        if (live) setChecklist({ cardId, status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [selectedId]);

  const selected = selectedId === null ? null : findCard(board, (c) => c.id === selectedId);
  const shown = checklist && selectedId !== null && checklist.cardId === selectedId ? checklist : null;

  function retry(column: Column) {
    setBoard((prev) => setColumn(prev, column, { status: "loading" }));
    loadColumn(column).then((state) => setBoard((prev) => setColumn(prev, column, state)));
  }

  function move(card: LocalCard, dir: Direction) {
    if (card.id === null) return;
    const id = card.id;
    const from = findCard(board, (c) => c.key === card.key);
    if (!from) return;
    const dest = destination(board, from, dir);
    if (!dest || !dest.open) return;
    const { column, index } = dest;
    setMoveError(null);
    setBoard((prev) => relocate(prev, card.key, column, index));
    moveCard(id, column, index).catch((e: unknown) => {
      setBoard((prev) => relocate(prev, card.key, from.column, from.index));
      setMoveError(messageOf(e));
    });
  }

  function select(card: LocalCard) {
    if (card.id === null || card.id === selectedId) return;
    setSelectedId(card.id);
    setChecklist(null);
    setTitleInput("");
    setItemInput("");
    setRenameError(null);
    setItemError(null);
  }

  function addNewCard(event: FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title || board.todo.status !== "ready") return;
    const key = tempKey("card");
    setAddError(null);
    setNewTitle("");
    setBoard((prev) => appendCard(prev, "todo", { key, id: null, title, done: 0, total: 0 }));
    addCard("todo", title).then(
      (created) =>
        setBoard((prev) =>
          updateCard(prev, (c) => c.key === key, (c) => ({ ...c, key: `card-${created.id}`, id: created.id })),
        ),
      (e: unknown) => {
        setBoard((prev) => takeCard(prev, key));
        setAddError(messageOf(e));
      },
    );
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    const title = titleInput.trim();
    if (!selected || !title || selected.card.id === null) return;
    const id = selected.card.id;
    const previous = selected.card.title;
    setRenameError(null);
    setBoard((prev) => updateCard(prev, (c) => c.id === id, (c) => ({ ...c, title })));
    renameCard(id, title).catch((e: unknown) => {
      setBoard((prev) => updateCard(prev, (c) => c.id === id, (c) => ({ ...c, title: previous })));
      setRenameError(messageOf(e));
    });
  }

  function archive() {
    if (!selected || selected.card.id === null) return;
    const { card, column, index } = selected;
    const id = card.id as number;
    setArchiveError(null);
    setSelectedId(null);
    setChecklist(null);
    setBoard((prev) => takeCard(prev, card.key));
    archiveCard(id).catch((e: unknown) => {
      setBoard((prev) => putCard(prev, column, index, card));
      setArchiveError(messageOf(e));
    });
  }

  function toggle(item: ChecklistRow) {
    if (selectedId === null || item.id === null) return;
    const cardId = selectedId;
    const itemId = item.id;
    const key = item.key;
    const nowDone = !item.done;
    const delta = nowDone ? 1 : -1;
    setItemError(null);
    setChecklist((prev) => patchItems(prev, cardId, (items) => items.map((i) => (i.key === key ? { ...i, done: nowDone } : i))));
    setBoard((prev) => updateCard(prev, (c) => c.id === cardId, (c) => ({ ...c, done: c.done + delta })));
    toggleItem(cardId, itemId, nowDone).catch((e: unknown) => {
      setChecklist((prev) => patchItems(prev, cardId, (items) => items.map((i) => (i.key === key ? { ...i, done: !nowDone } : i))));
      setBoard((prev) => updateCard(prev, (c) => c.id === cardId, (c) => ({ ...c, done: c.done - delta })));
      setItemError(messageOf(e));
    });
  }

  function addNewItem(event: FormEvent) {
    event.preventDefault();
    const text = itemInput.trim();
    if (selectedId === null || shown?.status !== "ready" || !text) return;
    const cardId = selectedId;
    const key = tempKey("item");
    setItemError(null);
    setItemInput("");
    setChecklist((prev) => patchItems(prev, cardId, (items) => [...items, { key, id: null, text, done: false }]));
    setBoard((prev) => updateCard(prev, (c) => c.id === cardId, (c) => ({ ...c, total: c.total + 1 })));
    addItem(cardId, text).then(
      (created) =>
        setChecklist((prev) =>
          patchItems(prev, cardId, (items) =>
            items.map((i) => (i.key === key ? { key: `item-${created.id}`, id: created.id, text: created.text, done: created.done } : i)),
          ),
        ),
      (e: unknown) => {
        setChecklist((prev) => patchItems(prev, cardId, (items) => items.filter((i) => i.key !== key)));
        setBoard((prev) => updateCard(prev, (c) => c.id === cardId, (c) => ({ ...c, total: c.total - 1 })));
        setItemError(messageOf(e));
      },
    );
  }

  function renderColumn(column: Column) {
    const state = board[column];
    const heading = state.status === "ready" ? `${COLUMN_NAMES[column]} (${state.cards.length})` : COLUMN_NAMES[column];
    return (
      <div key={column} data-testid={`col-${column}`} style={columnStyle}>
        <h2 data-testid={`head-${column}`}>{heading}</h2>
        {state.status === "loading" && <p data-testid="loading">loading</p>}
        {state.status === "error" && (
          <div>
            <p style={errorStyle}>{`error: ${state.message}`}</p>
            <button type="button" data-testid={`retry-${column}`} onClick={() => retry(column)}>
              retry
            </button>
          </div>
        )}
        {state.status === "ready" && (
          <ul style={listStyle}>
            {state.cards.map((card, index) => {
              const pending = card.id === null;
              return (
                <li key={card.key} style={rowStyle}>
                  {pending ? (
                    <div data-testid="card" style={cardStyle}>{`${card.title} (adding…)`}</div>
                  ) : (
                    <button
                      type="button"
                      data-testid="card"
                      aria-pressed={selectedId === card.id}
                      style={cardStyle}
                      onClick={() => select(card)}
                    >
                      {`#${card.id} ${card.title} · ${card.done}/${card.total}`}
                    </button>
                  )}
                  {!pending &&
                    DIRECTIONS.map((dir) => {
                      const dest = destination(board, { column, index }, dir);
                      if (!dest) return null;
                      return (
                        <button
                          key={dir}
                          type="button"
                          data-testid={dir}
                          disabled={!dest.open}
                          onClick={() => move(card, dir)}
                        >
                          {dir}
                        </button>
                      );
                    })}
                </li>
              );
            })}
          </ul>
        )}
        {column === "todo" && (
          <form onSubmit={addNewCard} style={{ marginTop: "8px" }}>
            <input
              data-testid="new-card"
              aria-label="New card title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <button type="submit" data-testid="add-card" disabled={state.status !== "ready"}>
              add card
            </button>
          </form>
        )}
      </div>
    );
  }

  const doneCount = shown?.status === "ready" ? shown.items.filter((i) => i.done).length : 0;

  return (
    <div>
      <div style={pageStyle}>
        <div style={{ display: "flex", gap: "24px", flex: "2 1 520px", alignItems: "flex-start", flexWrap: "wrap" }}>
          {COLUMNS.map((column) => renderColumn(column))}
        </div>
        <aside data-testid="detail" style={detailStyle}>
          {!selected ? (
            <p>select a card</p>
          ) : (
            <>
              <h2>{`#${selected.card.id} ${selected.card.title}`}</h2>
              <p>{`in ${COLUMN_NAMES[selected.column]}`}</p>
              <form onSubmit={rename}>
                <input
                  data-testid="title-input"
                  aria-label="New title"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                />
                <button type="submit" data-testid="rename">
                  rename
                </button>
              </form>
              {renameError && <p role="alert" style={errorStyle}>{`rename error: ${renameError}`}</p>}
              <button type="button" data-testid="archive" onClick={archive}>
                archive
              </button>
              <section data-testid="checklist" aria-label="Checklist">
                {shown === null && <p>loading checklist</p>}
                {shown?.status === "error" && <p style={errorStyle}>{`checklist error: ${shown.message}`}</p>}
                {shown?.status === "ready" && (
                  <ul style={listStyle}>
                    {shown.items.map((item) => (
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
              </section>
              {shown?.status === "ready" && <p data-testid="progress">{`${doneCount}/${shown.items.length} done`}</p>}
              <form onSubmit={addNewItem}>
                <input
                  data-testid="item-input"
                  aria-label="New checklist item"
                  value={itemInput}
                  onChange={(e) => setItemInput(e.target.value)}
                />
                <button type="submit" data-testid="add-item" disabled={shown?.status !== "ready"}>
                  add item
                </button>
              </form>
              {itemError && <p role="alert" style={errorStyle}>{`item error: ${itemError}`}</p>}
            </>
          )}
        </aside>
      </div>
      {moveError && <p role="alert" data-testid="move-error" style={errorStyle}>{`move error: ${moveError}`}</p>}
      {addError && <p role="alert" data-testid="add-error" style={errorStyle}>{`add error: ${addError}`}</p>}
      {archiveError && (
        <p role="alert" data-testid="archive-error" style={errorStyle}>{`archive error: ${archiveError}`}</p>
      )}
    </div>
  );
}
