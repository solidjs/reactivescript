import { useEffect, useReducer, useState, type Dispatch } from "react";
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
  type Item,
} from "./api.js";
import {
  COLUMN_NAME,
  COLUMNS,
  DOING_LIMIT,
  cardsOf,
  errorText,
  initialBoard,
  locate,
  nextKey,
  reduce,
  type Action,
  type ColState,
  type Cols,
  type Located,
  type LocalCard,
} from "./boardState";
import { S } from "./styles";

type Dir = "left" | "right" | "up" | "down";
const DIRS: Dir[] = ["left", "right", "up", "down"];
type Step = { column: Column; index: number } | "hidden" | "disabled";

/** where a move button sends the card, or why it is not there or not usable */
function stepFor(cols: Cols, at: Located, dir: Dir): Step {
  if (dir === "up" || dir === "down") {
    const j = dir === "up" ? at.index - 1 : at.index + 1;
    const siblings = cardsOf(cols, at.column);
    if (j < 0 || j >= siblings.length) return "hidden";
    return siblings[j].id === null ? "disabled" : { column: at.column, index: j };
  }
  const ti = COLUMNS.indexOf(at.column) + (dir === "left" ? -1 : 1);
  if (ti < 0 || ti >= COLUMNS.length) return "hidden";
  const to = COLUMNS[ti];
  const target = cols[to];
  if (target.status !== "ready") return "disabled";
  if (target.cards.some(c => c.id === null)) return "disabled";
  if (to === "doing" && target.cards.length >= DOING_LIMIT) return "disabled";
  return { column: to, index: target.cards.length };
}

function headingOf(column: Column, state: ColState): string {
  return state.status === "ready" ? `${COLUMN_NAME[column]} (${state.cards.length})` : COLUMN_NAME[column];
}

async function loadColumn(column: Column, dispatch: Dispatch<Action>, live: () => boolean) {
  try {
    const cards = await fetchCards(column);
    if (live()) dispatch({ type: "loaded", column, cards });
  } catch (e) {
    if (live()) dispatch({ type: "failed", column, message: errorText(e) });
  }
}

export default function BoardPage() {
  const [board, dispatch] = useReducer(reduce, initialBoard);
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
    let live = true;
    for (const column of COLUMNS) void loadColumn(column, dispatch, () => live);
    return () => {
      live = false;
    };
  }, []);

  const todoReady = board.cols.todo.status === "ready";
  const selected = board.selected === null ? null : locate(board.cols, board.selected);

  async function move(at: Located, dir: Dir) {
    const id = at.card.id;
    const step = stepFor(board.cols, at, dir);
    if (id === null || typeof step === "string") return;
    dispatch({ type: "move", id, column: step.column, index: step.index });
    try {
      await moveCard(id, step.column, step.index);
    } catch (e) {
      dispatch({ type: "moveBack", id, column: at.column, index: at.index, message: errorText(e) });
    }
  }

  async function add() {
    const title = newTitle.trim();
    if (!title || !todoReady) return;
    const key = nextKey();
    setNewTitle("");
    dispatch({ type: "addStart", key, title });
    try {
      const made = await addCard("todo", title);
      dispatch({ type: "addAccepted", key, id: made.id });
    } catch (e) {
      dispatch({ type: "addDeclined", key, message: errorText(e) });
    }
  }

  async function archive(at: Located) {
    const id = at.card.id;
    if (id === null) return;
    dispatch({ type: "archive", id });
    try {
      await archiveCard(id);
    } catch (e) {
      dispatch({ type: "archiveBack", card: at.card, column: at.column, index: at.index, message: errorText(e) });
    }
  }

  function retry(column: Column) {
    dispatch({ type: "loading", column });
    void loadColumn(column, dispatch, () => true);
  }

  function renderCard(at: Located) {
    const { card } = at;
    if (card.id === null) {
      return (
        <div key={card.key} style={S.cardRow}>
          <div data-testid="card" style={S.card}>{`${card.title} (adding…)`}</div>
        </div>
      );
    }
    const id = card.id;
    return (
      <div key={card.key} style={S.cardRow}>
        <button type="button" data-testid="card" style={S.card} onClick={() => dispatch({ type: "select", id })}>
          {`#${id} ${card.title} · ${card.done}/${card.total}`}
        </button>
        <div style={S.moves}>
          {DIRS.map(dir => {
            const step = stepFor(board.cols, at, dir);
            if (step === "hidden") return null;
            return (
              <button
                key={dir}
                type="button"
                data-testid={dir}
                disabled={step === "disabled"}
                onClick={() => void move(at, dir)}
              >
                {dir}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div style={S.board}>
      <div style={S.columns}>
        {COLUMNS.map(column => {
          const state = board.cols[column];
          return (
            <section key={column} data-testid={`col-${column}`} style={S.column}>
              <h2 data-testid={`head-${column}`} style={S.heading}>{headingOf(column, state)}</h2>
              {state.status === "loading" && <p style={S.muted}>loading</p>}
              {state.status === "error" && (
                <div>
                  <p>{`error: ${state.message}`}</p>
                  <button type="button" data-testid={`retry-${column}`} onClick={() => retry(column)}>
                    retry
                  </button>
                </div>
              )}
              {state.status === "ready" &&
                state.cards.map((card, index) => renderCard({ column, index, card }))}
              {column === "todo" && (
                <form
                  style={S.row}
                  onSubmit={e => {
                    e.preventDefault();
                    void add();
                  }}
                >
                  <input
                    data-testid="new-card"
                    placeholder="New card title"
                    value={newTitle}
                    disabled={!todoReady}
                    onChange={e => setNewTitle(e.target.value)}
                  />
                  <button type="submit" data-testid="add-card" disabled={!todoReady}>
                    add
                  </button>
                  {board.addError && <p data-testid="add-error" style={S.error}>{board.addError}</p>}
                </form>
              )}
            </section>
          );
        })}
      </div>
      {board.moveError && <p data-testid="move-error" style={S.error}>{board.moveError}</p>}
      {board.archiveError && <p data-testid="archive-error" style={S.error}>{board.archiveError}</p>}
      <aside data-testid="detail" style={S.detail}>
        {selected !== null ? (
          <Detail
            key={selected.card.id ?? -1}
            id={selected.card.id ?? -1}
            title={selected.card.title}
            column={selected.column}
            dispatch={dispatch}
            onArchive={() => void archive(selected)}
          />
        ) : (
          <p>select a card</p>
        )}
      </aside>
    </div>
  );
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };
type LocalItem = { key: string; id: number | null; text: string; done: boolean };

const fromServer = (i: Item): LocalItem => ({ key: `s${i.id}`, id: i.id, text: i.text, done: i.done });

function itemLabel(item: LocalItem): string {
  if (item.id === null) return `[ ] ${item.text} (adding…)`;
  return `${item.done ? "[x]" : "[ ]"} ${item.text}`;
}

function Detail({
  id,
  title,
  column,
  dispatch,
  onArchive,
}: {
  id: number;
  title: string;
  column: Column;
  dispatch: Dispatch<Action>;
  onArchive: () => void;
}) {
  const [titleInput, setTitleInput] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [items, setItems] = useState<LocalItem[]>([]);
  const [itemText, setItemText] = useState("");
  const [itemError, setItemError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchChecklist(id).then(
      list => {
        if (!live) return;
        setItems(list.map(fromServer));
        setLoad({ status: "ready" });
      },
      (e: unknown) => {
        if (live) setLoad({ status: "error", message: errorText(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  async function rename() {
    const next = titleInput.trim();
    if (!next) return;
    setRenameError(null);
    dispatch({ type: "rename", id, title: next });
    try {
      await renameCard(id, next);
    } catch (e) {
      dispatch({ type: "rename", id, title });
      setRenameError(`rename error: ${errorText(e)}`);
    }
  }

  async function toggle(item: LocalItem) {
    if (item.id === null) return;
    const itemId = item.id;
    const done = !item.done;
    const delta = done ? 1 : -1;
    setItemError(null);
    setItems(list => list.map(i => (i.key === item.key ? { ...i, done } : i)));
    dispatch({ type: "counts", id, done: delta });
    try {
      await toggleItem(id, itemId, done);
    } catch (e) {
      setItems(list => list.map(i => (i.key === item.key ? { ...i, done: item.done } : i)));
      dispatch({ type: "counts", id, done: -delta });
      setItemError(`item error: ${errorText(e)}`);
    }
  }

  async function addNewItem() {
    const text = itemText.trim();
    if (!text || load.status !== "ready") return;
    const key = nextKey();
    setItemError(null);
    setItemText("");
    setItems(list => [...list, { key, id: null, text, done: false }]);
    dispatch({ type: "counts", id, total: 1 });
    try {
      const made = await addItem(id, text);
      setItems(list => list.map(i => (i.key === key ? { key, id: made.id, text: made.text, done: made.done } : i)));
    } catch (e) {
      setItems(list => list.filter(i => i.key !== key));
      dispatch({ type: "counts", id, total: -1 });
      setItemError(`item error: ${errorText(e)}`);
    }
  }

  const doneCount = items.filter(i => i.done).length;
  return (
    <div>
      <h2 style={S.h2}>{`#${id} ${title}`}</h2>
      <p>{`in ${COLUMN_NAME[column]}`}</p>
      <div style={S.row}>
        <input data-testid="title-input" value={titleInput} onChange={e => setTitleInput(e.target.value)} />
        <button type="button" data-testid="rename" onClick={() => void rename()}>
          rename
        </button>
      </div>
      {renameError && <p style={S.error}>{renameError}</p>}
      <p>
        <button type="button" data-testid="archive" onClick={onArchive}>
          archive
        </button>
      </p>
      <div data-testid="checklist">
        {load.status === "loading" && <p style={S.muted}>loading checklist</p>}
        {load.status === "error" && <p style={S.error}>{`checklist error: ${load.message}`}</p>}
        {load.status === "ready" &&
          items.map(item => (
            <div key={item.key} style={S.row}>
              <div data-testid="item">{itemLabel(item)}</div>
              {item.id !== null && (
                <button type="button" data-testid="toggle" onClick={() => void toggle(item)}>
                  toggle
                </button>
              )}
            </div>
          ))}
      </div>
      {load.status === "ready" && <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>}
      <form
        style={S.row}
        onSubmit={e => {
          e.preventDefault();
          void addNewItem();
        }}
      >
        <input data-testid="item-input" value={itemText} onChange={e => setItemText(e.target.value)} />
        <button type="submit" data-testid="add-item" disabled={load.status !== "ready"}>
          add
        </button>
      </form>
      {itemError && <p style={S.error}>{itemError}</p>}
    </div>
  );
}
