import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from "./api";
import type { Archived, Card as ApiCard, Column } from "./api";

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Dir = "left" | "right" | "up" | "down";
// A card with id null is an add still waiting for the server.
type Card = { key: string; id: number | null; title: string; done: number; total: number };
type ColumnState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; cards: Card[] };
type Board = Record<Column, ColumnState>;
type Item = { key: string; id: number | null; text: string; done: boolean };
type ChecklistState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; items: Item[] };
type ArchiveState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; rows: Archived[] };

const LOADING: ColumnState = { status: "loading" };
const LOADING_CHECKLIST: ChecklistState = { status: "loading" };

let keySeq = 0;
function newKey(prefix: string): string {
  keySeq += 1;
  return `${prefix}${keySeq}`;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function toCard(c: ApiCard): Card {
  return { key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total };
}

// Pure board helpers. They never call the server; handlers do that.
function cardsOf(b: Board, col: Column): Card[] {
  const s = b[col];
  return s.status === "ok" ? s.cards : [];
}

function locate(b: Board, id: number): { col: Column; index: number; card: Card } | null {
  for (const col of COLUMNS) {
    const cards = cardsOf(b, col);
    const index = cards.findIndex(c => c.id === id);
    if (index !== -1) return { col, index, card: cards[index] };
  }
  return null;
}

function withCards(b: Board, col: Column, cards: Card[]): Board {
  return { ...b, [col]: { status: "ok", cards } };
}

function insertAt(b: Board, col: Column, index: number, card: Card): Board {
  const s = b[col];
  if (s.status !== "ok") return b;
  const cards = [...s.cards];
  cards.splice(Math.max(0, Math.min(index, cards.length)), 0, card);
  return withCards(b, col, cards);
}

function removeCard(b: Board, id: number): Board {
  const loc = locate(b, id);
  return loc ? withCards(b, loc.col, cardsOf(b, loc.col).filter(c => c.id !== id)) : b;
}

function moveLocal(b: Board, id: number, to: Column, toIndex: number): Board {
  const loc = locate(b, id);
  if (!loc || b[to].status !== "ok") return b;
  return insertAt(removeCard(b, id), to, toIndex, loc.card);
}

function patchCard(b: Board, id: number, f: (c: Card) => Card): Board {
  const loc = locate(b, id);
  if (!loc) return b;
  return withCards(b, loc.col, cardsOf(b, loc.col).map(c => (c.id === id ? f(c) : c)));
}

// Replaces the card with this key, or removes it when next is null.
function replaceByKey(b: Board, key: string, next: Card | null): Board {
  for (const col of COLUMNS) {
    const cards = cardsOf(b, col);
    if (cards.some(c => c.key === key)) {
      return withCards(b, col, cards.flatMap(c => (c.key !== key ? [c] : next ? [next] : [])));
    }
  }
  return b;
}

function mapItems(s: ChecklistState, f: (items: Item[]) => Item[]): ChecklistState {
  return s.status === "ok" ? { status: "ok", items: f(s.items) } : s;
}

export default function App() {
  const [page, setPage] = useState<"board" | "archive">("board");
  return (
    <div className="app" style={{ fontFamily: "system-ui, sans-serif", padding: 16 }}>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          data-testid="tab-board"
          aria-current={page === "board" ? "page" : undefined}
          onClick={() => setPage("board")}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-current={page === "archive" ? "page" : undefined}
          onClick={() => setPage("archive")}
        >
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

function BoardPage() {
  const [board, setBoard] = useState<Board>({ todo: LOADING, doing: LOADING, done: LOADING });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  // Each load of a column gets a token; only the newest load may write its result.
  const loads = useRef<Record<Column, number>>({ todo: 0, doing: 0, done: 0 });

  const load = useCallback((col: Column) => {
    loads.current[col] += 1;
    const token = loads.current[col];
    fetchCards(col).then(
      cards => {
        if (loads.current[col] === token) setBoard(b => withCards(b, col, cards.map(toCard)));
      },
      (e: unknown) => {
        if (loads.current[col] === token) {
          setBoard(b => ({ ...b, [col]: { status: "error", message: messageOf(e) } }));
        }
      },
    );
  }, []);

  useEffect(() => {
    for (const col of COLUMNS) load(col);
  }, [load]);

  const retry = (col: Column) => {
    setBoard(b => ({ ...b, [col]: LOADING }));
    load(col);
  };

  const doingCount = cardsOf(board, "doing").length;
  // A column can be entered only when it is loaded, and Doing only while it has room.
  const canEnter = (to: Column): boolean =>
    board[to].status === "ok" && !(to === "doing" && doingCount >= WIP_LIMIT);

  const onMove = (card: Card, dir: Dir) => {
    if (card.id === null) return;
    const id = card.id;
    const loc = locate(board, id);
    if (!loc) return;
    const from = loc.col;
    const fromIndex = loc.index;
    const ci = COLUMNS.indexOf(from);
    let to: Column = from;
    let toIndex = fromIndex;
    if (dir === "left" || dir === "right") {
      to = COLUMNS[dir === "left" ? ci - 1 : ci + 1];
      toIndex = cardsOf(board, to).length;
    } else if (dir === "up") {
      toIndex = fromIndex - 1;
    } else {
      toIndex = fromIndex + 1;
    }
    setMoveError(null);
    setBoard(b => moveLocal(b, id, to, toIndex));
    moveCard(id, to, toIndex).then(
      () => undefined,
      (e: unknown) => {
        setBoard(b => {
          const now = locate(b, id);
          return now && now.col === to ? moveLocal(b, id, from, fromIndex) : b;
        });
        setMoveError(`move error: ${messageOf(e)}`);
      },
    );
  };

  const addNew = () => {
    const title = newTitle.trim();
    if (!title || board.todo.status !== "ok") return;
    const pending: Card = { key: newKey("p"), id: null, title, done: 0, total: 0 };
    setAddError(null);
    setNewTitle("");
    setBoard(b => insertAt(b, "todo", cardsOf(b, "todo").length, pending));
    addCard("todo", title).then(
      created =>
        setBoard(b =>
          replaceByKey(b, pending.key, { key: `c${created.id}`, id: created.id, title: created.title, done: 0, total: 0 }),
        ),
      (e: unknown) => {
        setBoard(b => replaceByKey(b, pending.key, null));
        setAddError(`add error: ${messageOf(e)}`);
      },
    );
  };

  const rename = (id: number, title: string): Promise<void> => {
    const old = locate(board, id)?.card.title;
    setBoard(b => patchCard(b, id, c => ({ ...c, title })));
    return renameCard(id, title).then(
      () => undefined,
      (e: unknown) => {
        if (old !== undefined) setBoard(b => patchCard(b, id, c => ({ ...c, title: old })));
        throw e;
      },
    );
  };

  const adjustCounts = (id: number, dDone: number, dTotal: number) =>
    setBoard(b => patchCard(b, id, c => ({ ...c, done: c.done + dDone, total: c.total + dTotal })));

  const archive = (id: number) => {
    const loc = locate(board, id);
    if (!loc) return;
    const { col, index, card } = loc;
    setArchiveError(null);
    setSelectedId(null);
    setBoard(b => removeCard(b, id));
    archiveCard(id).then(
      () => undefined,
      (e: unknown) => {
        setBoard(b => insertAt(b, col, index, card));
        setArchiveError(`archive error: ${messageOf(e)}`);
      },
    );
  };

  const selected = selectedId === null ? null : locate(board, selectedId);

  const addFooter = (
    <div style={{ marginTop: 8 }}>
      <input
        data-testid="new-card"
        value={newTitle}
        onChange={e => setNewTitle(e.target.value)}
        placeholder="New card"
      />
      <button type="button" data-testid="add-card" disabled={board.todo.status !== "ok"} onClick={addNew}>
        Add
      </button>
      {addError && <p data-testid="add-error">{addError}</p>}
    </div>
  );

  return (
    <div>
      {moveError && <p data-testid="move-error">{moveError}</p>}
      {archiveError && <p data-testid="archive-error">{archiveError}</p>}
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <div style={{ display: "flex", gap: 16, flex: 1 }}>
          {COLUMNS.map(col => (
            <ColumnView
              key={col}
              col={col}
              state={board[col]}
              selectedId={selectedId}
              canEnter={canEnter}
              onRetry={retry}
              onSelect={setSelectedId}
              onMove={onMove}
              footer={col === "todo" ? addFooter : undefined}
            />
          ))}
        </div>
        <section data-testid="detail" style={{ width: 300 }}>
          {selectedId !== null && selected ? (
            <Detail
              key={selectedId}
              id={selectedId}
              title={selected.card.title}
              column={selected.col}
              onRename={rename}
              onArchive={archive}
              onCounts={adjustCounts}
            />
          ) : (
            <p>select a card</p>
          )}
        </section>
      </div>
    </div>
  );
}

type ColumnProps = {
  col: Column;
  state: ColumnState;
  selectedId: number | null;
  canEnter: (to: Column) => boolean;
  onRetry: (col: Column) => void;
  onSelect: (id: number) => void;
  onMove: (card: Card, dir: Dir) => void;
  footer?: ReactNode;
};

function ColumnView({ col, state, selectedId, canEnter, onRetry, onSelect, onMove, footer }: ColumnProps) {
  const ci = COLUMNS.indexOf(col);
  const label = state.status === "ok" ? `${NAME[col]} (${state.cards.length})` : NAME[col];
  return (
    <section data-testid={`col-${col}`} style={{ flex: 1, minWidth: 200 }}>
      <h2 data-testid={`head-${col}`} style={{ fontSize: 18 }}>
        {label}
      </h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <div>
          <p>{`error: ${state.message}`}</p>
          <button type="button" data-testid={`retry-${col}`} onClick={() => onRetry(col)}>
            retry
          </button>
        </div>
      )}
      {state.status === "ok" && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {state.cards.map((c, index) => (
            <li key={c.key} style={{ marginBottom: 8 }}>
              {c.id === null ? (
                <div data-testid="card">{`${c.title} (adding…)`}</div>
              ) : (
                <button
                  type="button"
                  data-testid="card"
                  aria-pressed={c.id === selectedId}
                  onClick={() => onSelect(c.id as number)}
                >
                  {`#${c.id} ${c.title} · ${c.done}/${c.total}`}
                </button>
              )}
              {c.id !== null && (
                <span style={{ marginLeft: 4 }}>
                  {ci > 0 && (
                    <MoveButton dir="left" disabled={!canEnter(COLUMNS[ci - 1])} onClick={() => onMove(c, "left")} />
                  )}
                  {ci < COLUMNS.length - 1 && (
                    <MoveButton dir="right" disabled={!canEnter(COLUMNS[ci + 1])} onClick={() => onMove(c, "right")} />
                  )}
                  {index > 0 && <MoveButton dir="up" disabled={false} onClick={() => onMove(c, "up")} />}
                  {index < state.cards.length - 1 && (
                    <MoveButton dir="down" disabled={false} onClick={() => onMove(c, "down")} />
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {footer}
    </section>
  );
}

function MoveButton({ dir, disabled, onClick }: { dir: Dir; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid={dir} disabled={disabled} onClick={onClick}>
      {dir}
    </button>
  );
}

type DetailProps = {
  id: number;
  title: string;
  column: Column;
  onRename: (id: number, title: string) => Promise<void>;
  onArchive: (id: number) => void;
  onCounts: (id: number, dDone: number, dTotal: number) => void;
};

// Keyed by card id, so selecting another card starts it fresh.
function Detail({ id, title, column, onRename, onArchive, onCounts }: DetailProps) {
  const [checklist, setChecklist] = useState<ChecklistState>(LOADING_CHECKLIST);
  const [titleInput, setTitleInput] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [itemInput, setItemInput] = useState("");
  const [itemError, setItemError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchChecklist(id).then(
      items => {
        if (live) {
          setChecklist({
            status: "ok",
            items: items.map(i => ({ key: `c${i.id}`, id: i.id, text: i.text, done: i.done })),
          });
        }
      },
      (e: unknown) => {
        if (live) setChecklist({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  const rename = () => {
    const next = titleInput.trim();
    if (!next) return;
    setRenameError(null);
    onRename(id, next).catch((e: unknown) => setRenameError(`rename error: ${messageOf(e)}`));
  };

  const toggle = (item: Item) => {
    if (item.id === null) return;
    const itemId = item.id;
    const next = !item.done;
    const d = next ? 1 : -1;
    setItemError(null);
    setChecklist(s => mapItems(s, items => items.map(i => (i.key === item.key ? { ...i, done: next } : i))));
    onCounts(id, d, 0);
    toggleItem(id, itemId, next).then(
      () => undefined,
      (e: unknown) => {
        setChecklist(s =>
          mapItems(s, items => items.map(i => (i.key === item.key ? { ...i, done: item.done } : i))),
        );
        onCounts(id, -d, 0);
        setItemError(`item error: ${messageOf(e)}`);
      },
    );
  };

  const addNewItem = () => {
    const text = itemInput.trim();
    if (!text || checklist.status !== "ok") return;
    const key = newKey("p");
    setItemError(null);
    setItemInput("");
    setChecklist(s => mapItems(s, items => [...items, { key, id: null, text, done: false }]));
    onCounts(id, 0, 1);
    addItem(id, text).then(
      created =>
        setChecklist(s =>
          mapItems(s, items =>
            items.map(i =>
              i.key === key ? { key: `c${created.id}`, id: created.id, text: created.text, done: created.done } : i,
            ),
          ),
        ),
      (e: unknown) => {
        setChecklist(s => mapItems(s, items => items.filter(i => i.key !== key)));
        onCounts(id, 0, -1);
        setItemError(`item error: ${messageOf(e)}`);
      },
    );
  };

  const items = checklist.status === "ok" ? checklist.items : [];
  const doneCount = items.filter(i => i.done).length;

  return (
    <>
      <h2 style={{ fontSize: 18 }}>{`#${id} ${title}`}</h2>
      <p>{`in ${NAME[column]}`}</p>
      <div>
        <input data-testid="title-input" value={titleInput} onChange={e => setTitleInput(e.target.value)} />
        <button type="button" data-testid="rename" onClick={rename}>
          rename
        </button>
        {renameError && <p data-testid="rename-error">{renameError}</p>}
      </div>
      <button type="button" data-testid="archive" onClick={() => onArchive(id)} style={{ margin: "8px 0" }}>
        archive
      </button>
      <section data-testid="checklist">
        {checklist.status === "loading" && <p>loading checklist</p>}
        {checklist.status === "error" && <p>{`checklist error: ${checklist.message}`}</p>}
        {checklist.status === "ok" && (
          <>
            <ul style={{ listStyle: "none", padding: 0 }}>
              {checklist.items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">
                    {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                  </span>{" "}
                  {item.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => toggle(item)}>
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
          </>
        )}
      </section>
      <div>
        <input data-testid="item-input" value={itemInput} onChange={e => setItemInput(e.target.value)} />
        <button type="button" data-testid="add-item" disabled={checklist.status !== "ok"} onClick={addNewItem}>
          Add item
        </button>
        {itemError && <p data-testid="item-error">{itemError}</p>}
      </div>
    </>
  );
}

function ArchivePage() {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchArchived().then(
      rows => {
        if (live) setState({ status: "ok", rows });
      },
      (e: unknown) => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  const restore = (row: Archived) => {
    if (state.status !== "ok") return;
    const index = state.rows.findIndex(r => r.id === row.id);
    setRestoreError(null);
    setState(s => (s.status === "ok" ? { status: "ok", rows: s.rows.filter(r => r.id !== row.id) } : s));
    restoreCard(row.id).then(
      () => undefined,
      (e: unknown) => {
        setState(s => {
          if (s.status !== "ok" || s.rows.some(r => r.id === row.id)) return s;
          const rows = [...s.rows];
          rows.splice(Math.max(0, Math.min(index, rows.length)), 0, row);
          return { status: "ok", rows };
        });
        setRestoreError(`restore error: ${messageOf(e)}`);
      },
    );
  };

  return (
    <section>
      <h2 style={{ fontSize: 18 }}>Archive</h2>
      <section data-testid="archived">
        {state.status === "loading" && <p>loading archive</p>}
        {state.status === "error" && <p data-testid="archived-error">{`archive error: ${state.message}`}</p>}
        {state.status === "ok" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {state.rows.map(row => (
              <li key={row.id} style={{ marginBottom: 8 }}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>{" "}
                <button type="button" data-testid="restore" onClick={() => restore(row)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {restoreError && <p data-testid="restore-error">{restoreError}</p>}
    </section>
  );
}
