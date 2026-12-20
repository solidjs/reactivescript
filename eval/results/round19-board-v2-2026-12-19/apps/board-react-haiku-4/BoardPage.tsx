import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
  type Card as ServerCard,
  type Item as ServerItem,
} from "./api";
import {
  COLUMNS,
  COLUMN_NAMES,
  attach,
  canEnter,
  detach,
  emptyBoard,
  errorMessage,
  localKey,
  locate,
  mapCards,
  relocate,
  updateColumn,
  type Board,
  type Card,
  type CardFailure,
  type Checklist,
  type Column,
  type Dir,
  type Item,
} from "./board";

const serverCard = (c: ServerCard): Card => ({ key: `server-${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const serverItem = (i: ServerItem): Item => ({ key: `server-${i.id}`, id: i.id, text: i.text, done: i.done });

/** Applies `f` to the checklist's items only while it still belongs to `cardId`. */
function withItems(cl: Checklist | null, cardId: number, f: (items: Item[]) => Item[]): Checklist | null {
  return cl && cl.cardId === cardId ? { ...cl, items: f(cl.items) } : cl;
}

function loadColumn(column: Column, setBoard: Dispatch<SetStateAction<Board>>, current: () => boolean) {
  fetchCards(column).then(
    cards => {
      if (!current()) return;
      const list = cards.map(serverCard);
      setBoard(b => updateColumn(b, column, () => ({ status: { kind: "ok" }, cards: list })));
    },
    (e: unknown) => {
      if (!current()) return;
      const message = errorMessage(e);
      setBoard(b => updateColumn(b, column, cs => ({ ...cs, status: { kind: "error", message } })));
    },
  );
}

export default function BoardPage() {
  const [board, setBoard] = useState<Board>(emptyBoard);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [itemInput, setItemInput] = useState("");
  const [newCard, setNewCard] = useState("");
  const [moveError, setMoveError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<CardFailure | null>(null);
  const [itemError, setItemError] = useState<CardFailure | null>(null);
  // Counts selections and archives, so a checklist answer for an earlier selection is ignored.
  const selectionSeq = useRef(0);

  // Loads the three columns once per page. A StrictMode re-run of the effect keeps the first load's answers.
  const mounted = useRef(false);
  const loadStarted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (!loadStarted.current) {
      loadStarted.current = true;
      for (const column of COLUMNS) loadColumn(column, setBoard, () => mounted.current);
    }
    return () => {
      mounted.current = false;
    };
  }, []);

  const selectedLocation = selectedId === null ? null : locate(board, selectedId);
  const selectedCard = selectedLocation ? board[selectedLocation.column].cards[selectedLocation.index] : null;

  function retry(column: Column) {
    setBoard(b => updateColumn(b, column, cs => ({ ...cs, status: { kind: "loading" } })));
    loadColumn(column, setBoard, () => true);
  }

  function move(id: number, dir: Dir) {
    const from = locate(board, id);
    if (!from) return;
    const { column, index } = from;
    const sideways = dir === "left" || dir === "right";
    const to = sideways ? (COLUMNS[COLUMNS.indexOf(column) + (dir === "left" ? -1 : 1)] as Column | undefined) : column;
    if (to === undefined) return;
    if (sideways && !canEnter(board, to)) return;
    const at = sideways ? board[to].cards.length : dir === "up" ? index - 1 : index + 1;
    if (!sideways && (at < 0 || at >= board[column].cards.length)) return;

    setMoveError(null);
    setBoard(b => relocate(b, id, to, at));
    moveCard(id, to, at).then(
      () => {},
      (e: unknown) => {
        const message = errorMessage(e);
        setBoard(b => relocate(b, id, column, index));
        setMoveError(message);
      },
    );
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const title = newCard.trim();
    if (!title || board.todo.status.kind !== "ok") return;
    const key = localKey();
    setAddError(null);
    setNewCard("");
    setBoard(b =>
      updateColumn(b, "todo", cs => ({ ...cs, cards: [...cs.cards, { key, id: null, title, done: 0, total: 0 }] })),
    );
    addCard("todo", title).then(
      added => setBoard(b => mapCards(b, c => c.key === key, c => ({ ...c, id: added.id }))),
      (e: unknown) => {
        const message = errorMessage(e);
        setBoard(b => detach(b, c => c.key === key));
        setAddError(message);
      },
    );
  }

  function select(id: number) {
    selectionSeq.current += 1;
    const token = selectionSeq.current;
    setSelectedId(id);
    setTitleInput("");
    setItemInput("");
    setRenameError(null);
    setItemError(null);
    setChecklist({ cardId: id, status: { kind: "loading" }, items: [] });
    fetchChecklist(id).then(
      items => {
        if (selectionSeq.current !== token) return;
        setChecklist({ cardId: id, status: { kind: "ok" }, items: items.map(serverItem) });
      },
      (e: unknown) => {
        if (selectionSeq.current !== token) return;
        setChecklist({ cardId: id, status: { kind: "error", message: errorMessage(e) }, items: [] });
      },
    );
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    const title = titleInput.trim();
    if (selectedCard === null || selectedCard.id === null || !title) return;
    const id = selectedCard.id;
    const previous = selectedCard.title;
    setRenameError(null);
    setBoard(b => mapCards(b, c => c.id === id, c => ({ ...c, title })));
    renameCard(id, title).then(
      () => {},
      (e: unknown) => {
        const message = errorMessage(e);
        setBoard(b => mapCards(b, c => c.id === id, c => ({ ...c, title: previous })));
        setRenameError({ cardId: id, message });
      },
    );
  }

  function archive() {
    if (selectedCard === null || selectedCard.id === null || selectedLocation === null) return;
    const id = selectedCard.id;
    const { column, index } = selectedLocation;
    const card = selectedCard;
    selectionSeq.current += 1;
    setSelectedId(null);
    setChecklist(null);
    setTitleInput("");
    setItemInput("");
    setRenameError(null);
    setItemError(null);
    setArchiveError(null);
    setBoard(b => detach(b, c => c.id === id));
    archiveCard(id).then(
      () => {},
      (e: unknown) => {
        const message = errorMessage(e);
        setBoard(b => attach(b, column, index, card));
        setArchiveError(message);
      },
    );
  }

  function toggle(item: Item) {
    if (!checklist || checklist.status.kind !== "ok" || item.id === null) return;
    const cardId = checklist.cardId;
    const itemId = item.id;
    const key = item.key;
    const done = !item.done;
    const delta = done ? 1 : -1;
    setItemError(null);
    setChecklist(cl => withItems(cl, cardId, items => items.map(it => (it.key === key ? { ...it, done } : it))));
    setBoard(b => mapCards(b, c => c.id === cardId, c => ({ ...c, done: c.done + delta })));
    toggleItem(cardId, itemId, done).then(
      () => {},
      (e: unknown) => {
        const message = errorMessage(e);
        setChecklist(cl => withItems(cl, cardId, items => items.map(it => (it.key === key ? { ...it, done: !done } : it))));
        setBoard(b => mapCards(b, c => c.id === cardId, c => ({ ...c, done: c.done - delta })));
        setItemError({ cardId, message });
      },
    );
  }

  function submitItem(event: FormEvent) {
    event.preventDefault();
    const text = itemInput.trim();
    if (!checklist || checklist.status.kind !== "ok" || !text) return;
    const cardId = checklist.cardId;
    const key = localKey();
    setItemError(null);
    setItemInput("");
    setChecklist(cl => withItems(cl, cardId, items => [...items, { key, id: null, text, done: false }]));
    setBoard(b => mapCards(b, c => c.id === cardId, c => ({ ...c, total: c.total + 1 })));
    addItem(cardId, text).then(
      added =>
        setChecklist(cl =>
          withItems(cl, cardId, items =>
            items.map(it => (it.key === key ? { key, id: added.id, text: added.text, done: added.done } : it)),
          ),
        ),
      (e: unknown) => {
        const message = errorMessage(e);
        setChecklist(cl => withItems(cl, cardId, items => items.filter(it => it.key !== key)));
        setBoard(b => mapCards(b, c => c.id === cardId, c => ({ ...c, total: c.total - 1 })));
        setItemError({ cardId, message });
      },
    );
  }

  function renderColumn(column: Column) {
    const cs = board[column];
    const heading = cs.status.kind === "ok" ? `${COLUMN_NAMES[column]} (${cs.cards.length})` : COLUMN_NAMES[column];
    const prev = COLUMNS[COLUMNS.indexOf(column) - 1] as Column | undefined;
    const next = COLUMNS[COLUMNS.indexOf(column) + 1] as Column | undefined;
    return (
      <section key={column} data-testid={`col-${column}`} aria-label={COLUMN_NAMES[column]} style={styles.column}>
        <h2 data-testid={`head-${column}`} style={styles.heading}>
          {heading}
        </h2>
        {column === "todo" && (
          <form onSubmit={add} style={styles.inline}>
            <input
              data-testid="new-card"
              aria-label="New card title"
              placeholder="New card"
              value={newCard}
              onChange={e => setNewCard(e.target.value)}
              style={styles.input}
            />
            <button data-testid="add-card" type="submit" disabled={cs.status.kind !== "ok"} style={styles.button}>
              add
            </button>
          </form>
        )}
        {column === "todo" && addError !== null && <p data-testid="add-error" style={styles.error}>{`add error: ${addError}`}</p>}
        {cs.status.kind === "loading" && <p style={styles.muted}>loading</p>}
        {cs.status.kind === "error" && (
          <div>
            <p role="alert" style={styles.error}>{`error: ${cs.status.message}`}</p>
            <button data-testid={`retry-${column}`} type="button" onClick={() => retry(column)} style={styles.button}>
              retry
            </button>
          </div>
        )}
        {cs.status.kind === "ok" && (
          <ul style={styles.list}>
            {cs.cards.map((card, index) => (
              <li key={card.key} style={styles.row}>
                <div
                  data-testid="card"
                  aria-pressed={card.id !== null && card.id === selectedId}
                  onClick={() => card.id !== null && select(card.id)}
                  style={{ ...styles.card, ...(card.id !== null && card.id === selectedId ? styles.cardSelected : {}) }}
                >
                  {card.id === null ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`}
                </div>
                {card.id !== null && prev !== undefined && (
                  <button type="button" data-testid="left" disabled={!canEnter(board, prev)} onClick={() => move(card.id!, "left")} style={styles.button}>
                    left
                  </button>
                )}
                {card.id !== null && next !== undefined && (
                  <button type="button" data-testid="right" disabled={!canEnter(board, next)} onClick={() => move(card.id!, "right")} style={styles.button}>
                    right
                  </button>
                )}
                {card.id !== null && index > 0 && (
                  <button type="button" data-testid="up" onClick={() => move(card.id!, "up")} style={styles.button}>
                    up
                  </button>
                )}
                {card.id !== null && index < cs.cards.length - 1 && (
                  <button type="button" data-testid="down" onClick={() => move(card.id!, "down")} style={styles.button}>
                    down
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const items = checklist && checklist.status.kind === "ok" && checklist.cardId === selectedId ? checklist.items : [];
  const itemsReady = checklist !== null && checklist.status.kind === "ok" && checklist.cardId === selectedId;
  const doneItems = items.filter(it => it.done).length;

  return (
    <div>
      <div style={styles.board}>{COLUMNS.map(renderColumn)}</div>
      {moveError !== null && <p data-testid="move-error" style={styles.error}>{`move error: ${moveError}`}</p>}
      {archiveError !== null && <p data-testid="archive-error" style={styles.error}>{`archive error: ${archiveError}`}</p>}

      <aside data-testid="detail" aria-label="Selected card" style={styles.detail}>
        {selectedCard === null || selectedId === null || selectedLocation === null ? (
          <p style={styles.muted}>select a card</p>
        ) : (
          <>
            <h2 style={styles.heading}>{`#${selectedCard.id} ${selectedCard.title}`}</h2>
            <p>{`in ${COLUMN_NAMES[selectedLocation.column]}`}</p>
            <form onSubmit={rename} style={styles.inline}>
              <input
                data-testid="title-input"
                aria-label="New title"
                placeholder="New title"
                value={titleInput}
                onChange={e => setTitleInput(e.target.value)}
                style={styles.input}
              />
              <button data-testid="rename" type="submit" disabled={titleInput.trim() === ""} style={styles.button}>
                rename
              </button>
            </form>
            {renameError !== null && renameError.cardId === selectedId && (
              <p style={styles.error}>{`rename error: ${renameError.message}`}</p>
            )}
            <button data-testid="archive" type="button" onClick={archive} style={styles.button}>
              archive
            </button>

            <div data-testid="checklist" style={styles.checklist}>
              {checklist?.status.kind === "loading" && <p style={styles.muted}>loading checklist</p>}
              {checklist?.status.kind === "error" && (
                <p style={styles.error}>{`checklist error: ${checklist.status.message}`}</p>
              )}
              {itemsReady && (
                <ul style={styles.list}>
                  {items.map(it => (
                    <li key={it.key} style={styles.itemRow}>
                      <div data-testid="item">{`${it.done ? "[x]" : "[ ]"} ${it.text}${it.id === null ? " (adding…)" : ""}`}</div>
                      {it.id !== null && (
                        <button type="button" data-testid="toggle" onClick={() => toggle(it)} style={styles.button}>
                          toggle
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {itemsReady && <p data-testid="progress">{`${doneItems}/${items.length} done`}</p>}
            {itemError !== null && itemError.cardId === selectedId && (
              <p style={styles.error}>{`item error: ${itemError.message}`}</p>
            )}
            <form onSubmit={submitItem} style={styles.inline}>
              <input
                data-testid="item-input"
                aria-label="New checklist item"
                placeholder="New item"
                value={itemInput}
                disabled={!itemsReady}
                onChange={e => setItemInput(e.target.value)}
                style={styles.input}
              />
              <button data-testid="add-item" type="submit" disabled={!itemsReady} style={styles.button}>
                add item
              </button>
            </form>
          </>
        )}
      </aside>
    </div>
  );
}

const styles = {
  board: { display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" } satisfies CSSProperties,
  column: { flex: "1 1 220px", minWidth: 0, background: "#f3f4f6", borderRadius: 8, padding: 12 } satisfies CSSProperties,
  heading: { fontSize: 18, margin: "4px 0 10px" } satisfies CSSProperties,
  inline: { display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" } satisfies CSSProperties,
  input: { flex: "1 1 140px", minWidth: 0, padding: "6px 8px" } satisfies CSSProperties,
  button: { padding: "4px 8px", cursor: "pointer" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  card: {
    flex: "1 1 180px",
    textAlign: "left",
    padding: "8px 10px",
    background: "#fff",
    border: "1px solid #d1d5db",
    borderRadius: 6,
    cursor: "pointer",
    font: "inherit",
  } satisfies CSSProperties,
  cardSelected: { border: "1px solid #2563eb", boxShadow: "0 0 0 1px #2563eb" } satisfies CSSProperties,
  detail: { marginTop: 16, padding: 12, border: "1px solid #d1d5db", borderRadius: 8, maxWidth: 560 } satisfies CSSProperties,
  checklist: { marginTop: 8 } satisfies CSSProperties,
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 } satisfies CSSProperties,
  itemRow: { display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" } satisfies CSSProperties,
  error: { color: "#b91c1c", margin: "6px 0" } satisfies CSSProperties,
  muted: { color: "#6b7280" } satisfies CSSProperties,
};
