import { useEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, Dispatch } from "react";
import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api.js";
import type { Column } from "./api.js";
import {
  COLUMNS,
  COLUMN_NAMES,
  canMoveInto,
  initialBoard,
  locate,
  messageOf,
  newKey,
  newLoadId,
  planMove,
  reduce,
} from "./boardState.js";
import type { Action, Cols, CardView, Dir, ItemView, Move, Spot } from "./boardState.js";

const DIRS: Dir[] = ["left", "right", "up", "down"];

function loadColumn(col: Column, dispatch: Dispatch<Action>) {
  fetchCards(col).then(
    cards => dispatch({ type: "columnLoaded", col, cards }),
    (error: unknown) => dispatch({ type: "columnFailed", col, message: messageOf(error) }),
  );
}

function CardRow({
  cols,
  card,
  onSelect,
  onMove,
}: {
  cols: Cols;
  card: CardView;
  onSelect: (id: number) => void;
  onMove: (move: Move) => void;
}) {
  if (card.id === null) {
    return <div data-testid="card" style={styles.card}>{`${card.title} (adding…)`}</div>;
  }
  const id = card.id;
  return (
    <>
      <button type="button" data-testid="card" style={styles.card} onClick={() => onSelect(id)}>
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      {DIRS.map(dir => {
        const move = planMove(cols, id, dir);
        if (move === null) return null;
        const blocked = (dir === "left" || dir === "right") && !canMoveInto(cols, move.to.col);
        return (
          <button
            key={dir}
            type="button"
            data-testid={dir}
            style={styles.btn}
            disabled={blocked}
            onClick={() => onMove(move)}
          >
            {dir}
          </button>
        );
      })}
    </>
  );
}

export default function BoardPage() {
  const [state, dispatch] = useReducer(reduce, initialBoard);
  const [newTitle, setNewTitle] = useState("");
  const [renameTitle, setRenameTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    for (const col of COLUMNS) loadColumn(col, dispatch);
  }, []);

  const selected: Spot | null = state.selected === null ? null : locate(state.cols, state.selected);
  const cl = state.checklist;
  const todoReady = state.cols.todo.load.status === "ok";

  function onSelect(id: number) {
    if (state.selected === id) return;
    const loadId = newLoadId();
    setRenameTitle("");
    setItemText("");
    dispatch({ type: "select", id, loadId });
    fetchChecklist(id).then(
      items => dispatch({ type: "checklistLoaded", loadId, items }),
      (error: unknown) => dispatch({ type: "checklistFailed", loadId, message: messageOf(error) }),
    );
  }

  function onMove(move: Move) {
    dispatch({ type: "move", move });
    moveCard(move.id, move.to.col, move.to.index).catch((error: unknown) =>
      dispatch({ type: "moveFailed", move, message: messageOf(error) }),
    );
  }

  function onAddCard() {
    const title = newTitle.trim();
    if (title === "" || !todoReady) return;
    const key = newKey();
    dispatch({ type: "addStart", key, title });
    setNewTitle("");
    addCard("todo", title).then(
      card => dispatch({ type: "addLanded", key, id: card.id }),
      (error: unknown) => dispatch({ type: "addFailed", key, message: messageOf(error) }),
    );
  }

  function onRename() {
    const id = state.selected;
    const loc = id === null ? null : locate(state.cols, id);
    const title = renameTitle.trim();
    if (id === null || loc === null || title === "") return;
    dispatch({ type: "renameStart", id, title });
    renameCard(id, title).catch((error: unknown) =>
      dispatch({ type: "renameFailed", id, previous: loc.card.title, message: messageOf(error) }),
    );
  }

  function onArchive(id: number) {
    const spot = locate(state.cols, id);
    if (spot === null) return;
    dispatch({ type: "archiveStart", id });
    archiveCard(id).catch((error: unknown) => dispatch({ type: "archiveFailed", spot, message: messageOf(error) }));
  }

  function onToggle(item: ItemView) {
    if (cl === null || cl.status !== "ok" || item.id === null) return;
    const cardId = cl.cardId;
    const itemId = item.id;
    const done = !item.done;
    dispatch({ type: "toggleStart", cardId, itemId, done });
    toggleItem(cardId, itemId, done).catch((error: unknown) =>
      dispatch({ type: "toggleFailed", cardId, itemId, done, message: messageOf(error) }),
    );
  }

  function onAddItem() {
    const text = itemText.trim();
    if (cl === null || cl.status !== "ok" || text === "") return;
    const cardId = cl.cardId;
    const key = newKey();
    dispatch({ type: "addItemStart", cardId, key, text });
    setItemText("");
    addItem(cardId, text).then(
      item => dispatch({ type: "addItemLanded", cardId, key, item }),
      (error: unknown) => dispatch({ type: "addItemFailed", cardId, key, message: messageOf(error) }),
    );
  }

  const doneItems = cl !== null && cl.status === "ok" ? cl.items.filter(i => i.done).length : 0;

  return (
    <div>
      <div style={styles.board}>
        {COLUMNS.map(col => {
          const { load, cards } = state.cols[col];
          const heading = load.status === "ok" ? `${COLUMN_NAMES[col]} (${cards.length})` : COLUMN_NAMES[col];
          return (
            <div key={col} style={styles.column}>
              <section data-testid={`col-${col}`}>
                <h2 data-testid={`head-${col}`} style={styles.heading}>
                  {heading}
                </h2>
                {load.status === "loading" && <p>loading</p>}
                {load.status === "error" && (
                  <div>
                    <p>{`error: ${load.message}`}</p>
                    <button
                      type="button"
                      data-testid={`retry-${col}`}
                      onClick={() => {
                        dispatch({ type: "columnLoading", col });
                        loadColumn(col, dispatch);
                      }}
                    >
                      retry
                    </button>
                  </div>
                )}
                {load.status === "ok" && (
                  <ul style={styles.list}>
                    {cards.map(card => (
                      <li key={card.key} style={styles.cardRow}>
                        <CardRow cols={state.cols} card={card} onSelect={onSelect} onMove={onMove} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {col === "todo" && (
                <div style={styles.addForm}>
                  <input
                    data-testid="new-card"
                    aria-label="New card title"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                  />
                  <button type="button" data-testid="add-card" disabled={!todoReady} onClick={onAddCard}>
                    add
                  </button>
                  {state.addError !== null && <p data-testid="add-error">{`add error: ${state.addError}`}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {state.moveError !== null && <p data-testid="move-error">{`move error: ${state.moveError}`}</p>}
      {state.archiveError !== null && <p data-testid="archive-error">{`archive error: ${state.archiveError}`}</p>}

      <aside data-testid="detail" style={styles.detail}>
        {selected === null || state.selected === null ? (
          <p>select a card</p>
        ) : (
          <>
            <h2 style={styles.heading}>{`#${state.selected} ${selected.card.title}`}</h2>
            <p>{`in ${COLUMN_NAMES[selected.col]}`}</p>
            <div style={styles.row}>
              <input
                data-testid="title-input"
                aria-label="Card title"
                value={renameTitle}
                onChange={e => setRenameTitle(e.target.value)}
              />
              <button type="button" data-testid="rename" onClick={onRename}>
                rename
              </button>
              <button type="button" data-testid="archive" onClick={() => onArchive(state.selected!)}>
                archive
              </button>
            </div>
            {state.renameError !== null && <p>{`rename error: ${state.renameError}`}</p>}

            <div data-testid="checklist">
              {cl?.status === "loading" && <p>loading checklist</p>}
              {cl?.status === "error" && <p>{`checklist error: ${cl.error}`}</p>}
              {cl?.status === "ok" && (
                <ul style={styles.list}>
                  {cl.items.map(item => (
                    <li key={item.key} style={styles.cardRow}>
                      <div data-testid="item" style={styles.card}>
                        {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                      </div>
                      {item.id !== null && (
                        <button type="button" data-testid="toggle" style={styles.btn} onClick={() => onToggle(item)}>
                          toggle
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {cl?.status === "ok" && <p data-testid="progress">{`${doneItems}/${cl.items.length} done`}</p>}

            <div style={styles.row}>
              <input
                data-testid="item-input"
                aria-label="New checklist item"
                value={itemText}
                onChange={e => setItemText(e.target.value)}
              />
              <button type="button" data-testid="add-item" disabled={cl?.status !== "ok"} onClick={onAddItem}>
                add item
              </button>
            </div>
            {state.itemError !== null && <p>{`item error: ${state.itemError}`}</p>}
          </>
        )}
      </aside>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  board: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 },
  column: { minWidth: 0 },
  heading: { fontSize: "1.1rem", margin: "0 0 8px" },
  list: { listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 },
  cardRow: { display: "flex", flexWrap: "nowrap", gap: 4, alignItems: "center" },
  card: {
    textAlign: "left",
    flex: "1 1 auto",
    minWidth: 0,
    padding: 8,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  btn: { flexShrink: 0 },
  addForm: { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 },
  detail: { marginTop: 16, borderTop: "1px solid #ccc", paddingTop: 12 },
  row: { display: "flex", flexWrap: "wrap", gap: 4, margin: "8px 0" },
};
