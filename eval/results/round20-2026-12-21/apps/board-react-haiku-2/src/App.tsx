import { useEffect, useReducer, useState, type Dispatch, type ReactNode } from "react";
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
  type Archived,
} from "./api";
import {
  COLUMNS,
  COLUMN_NAMES,
  WIP_LIMIT,
  boardReducer,
  boardView,
  findCard,
  initialBoard,
  itemsFor,
  type Action,
  type CardView,
  type Column,
  type ColumnState,
  type ErrorField,
  type ItemView,
  type Op,
} from "./model";

// Ordering stamps for the user's own reads and writes. A plain counter is enough: only order matters.
let clock = 0;
const tick = () => ++clock;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function fetchColumn(dispatch: Dispatch<Action>, column: Column, seq: number) {
  fetchCards(column).then(
    cards => dispatch({ type: "columnOk", column, seq, cards }),
    (e: unknown) => dispatch({ type: "columnFail", column, seq, message: messageOf(e) }),
  );
}

function refreshColumn(dispatch: Dispatch<Action>, column: Column) {
  const seq = tick();
  dispatch({ type: "columnStart", column, seq });
  fetchColumn(dispatch, column, seq);
}

function refreshBoard(dispatch: Dispatch<Action>) {
  for (const column of COLUMNS) refreshColumn(dispatch, column);
}

function refreshChecklist(dispatch: Dispatch<Action>, cardId: number) {
  const seq = tick();
  dispatch({ type: "checklistStart", cardId, seq });
  fetchChecklist(cardId).then(
    items => dispatch({ type: "checklistOk", cardId, seq, items }),
    (e: unknown) => dispatch({ type: "checklistFail", cardId, seq, message: messageOf(e) }),
  );
}

/** Shows a write at once, then settles it with the server's answer. */
function write(
  dispatch: Dispatch<Action>,
  op: Op,
  field: ErrorField,
  call: Promise<{ id?: number }>,
  after: () => void,
) {
  dispatch({ type: "start", op, field });
  call.then(
    result => {
      dispatch({ type: "accept", key: op.key, at: tick(), serverId: result.id ?? null });
      after();
    },
    (e: unknown) => {
      dispatch({ type: "decline", key: op.key, field, message: messageOf(e) });
      after();
    },
  );
}

type CardRowProps = {
  column: Column;
  card: CardView;
  index: number;
  count: number;
  counts: Record<Column, number>;
  doingFull: boolean;
  selected: boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, to: Column, index: number) => void;
};

function CardRow({ column, card, index, count, counts, doingFull, selected, onSelect, onMove }: CardRowProps) {
  if (card.id === null) {
    return (
      <li>
        <div data-testid="card" className="card pending">{`${card.title} (adding…)`}</div>
      </li>
    );
  }
  const id = card.id;
  const position = COLUMNS.indexOf(column);
  const options: { label: string; to: Column; index: number }[] = [];
  if (position > 0) {
    const to = COLUMNS[position - 1];
    options.push({ label: "left", to, index: counts[to] });
  }
  if (position < COLUMNS.length - 1) {
    const to = COLUMNS[position + 1];
    options.push({ label: "right", to, index: counts[to] });
  }
  if (index > 0) options.push({ label: "up", to: column, index: index - 1 });
  if (index < count - 1) options.push({ label: "down", to: column, index: index + 1 });

  return (
    <li className="card-row">
      <button type="button" data-testid="card" aria-pressed={selected} className="card" onClick={() => onSelect(id)}>
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <span className="moves">
        {options.map(o => (
          <button
            key={o.label}
            type="button"
            data-testid={o.label}
            disabled={o.to !== column && o.to === "doing" && doingFull}
            onClick={() => onMove(id, o.to, o.index)}
          >
            {o.label}
          </button>
        ))}
      </span>
    </li>
  );
}

type ColumnPanelProps = {
  column: Column;
  state: ColumnState;
  cards: CardView[];
  counts: Record<Column, number>;
  doingFull: boolean;
  selectedId: number | null;
  onRetry: () => void;
  onSelect: (id: number) => void;
  onMove: (id: number, to: Column, index: number) => void;
  children?: ReactNode;
};

function ColumnPanel({
  column,
  state,
  cards,
  counts,
  doingFull,
  selectedId,
  onRetry,
  onSelect,
  onMove,
  children,
}: ColumnPanelProps) {
  return (
    <section data-testid={`col-${column}`} className="column" style={{ flex: "1 1 240px", minWidth: 0 }}>
      <h2 data-testid={`head-${column}`}>
        {state.loaded ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column]}
      </h2>
      {!state.loaded &&
        (state.error !== null ? (
          <p>
            {`error: ${state.error}`}{" "}
            <button type="button" data-testid={`retry-${column}`} onClick={onRetry}>
              retry
            </button>
          </p>
        ) : (
          <p>loading</p>
        ))}
      <ul>
        {cards.map((card, index) => (
          <CardRow
            key={card.key}
            column={column}
            card={card}
            index={index}
            count={cards.length}
            counts={counts}
            doingFull={doingFull}
            selected={card.id !== null && card.id === selectedId}
            onSelect={onSelect}
            onMove={onMove}
          />
        ))}
      </ul>
      {children}
    </section>
  );
}

function BoardPage() {
  const [state, dispatch] = useReducer(boardReducer, initialBoard);
  const [newTitle, setNewTitle] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [itemInput, setItemInput] = useState("");

  useEffect(() => {
    for (const column of COLUMNS) fetchColumn(dispatch, column, tick());
  }, []);

  const view = boardView(state);
  const counts: Record<Column, number> = { todo: view.todo.length, doing: view.doing.length, done: view.done.length };
  const doingFull = counts.doing >= WIP_LIMIT;
  const selectedId = state.selected;
  const found = selectedId === null ? undefined : findCard(view, selectedId);
  const list = selectedId === null ? undefined : state.checklists[selectedId];
  const items = selectedId === null ? [] : itemsFor(state, selectedId);
  const doneCount = items.filter(item => item.done).length;

  const select = (id: number) => {
    if (state.selected === id) return;
    dispatch({ type: "select", id });
    setTitleInput("");
    refreshChecklist(dispatch, id);
  };

  const moveTo = (id: number, to: Column, index: number) => {
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "move", id, to, index },
      "moveError",
      moveCard(id, to, index),
      () => refreshBoard(dispatch),
    );
  };

  const submitCard = () => {
    const title = newTitle.trim();
    if (!title) return;
    setNewTitle("");
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "add", title },
      "addError",
      addCard("todo", title),
      () => refreshBoard(dispatch),
    );
  };

  const renameSelected = () => {
    const title = titleInput.trim();
    if (selectedId === null || !title) return;
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "rename", id: selectedId, title },
      "renameError",
      renameCard(selectedId, title),
      () => refreshBoard(dispatch),
    );
  };

  const archiveSelected = () => {
    if (selectedId === null) return;
    dispatch({ type: "select", id: null });
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "archive", id: selectedId },
      "archiveError",
      archiveCard(selectedId),
      () => refreshBoard(dispatch),
    );
  };

  const flip = (item: ItemView) => {
    if (selectedId === null || item.id === null) return;
    const cardId = selectedId;
    const itemId = item.id;
    const done = !item.done;
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "toggle", cardId, itemId, done },
      "itemError",
      toggleItem(cardId, itemId, done),
      () => {
        refreshChecklist(dispatch, cardId);
        refreshBoard(dispatch);
      },
    );
  };

  const submitItem = () => {
    const text = itemInput.trim();
    if (selectedId === null || !text) return;
    const cardId = selectedId;
    setItemInput("");
    write(
      dispatch,
      { key: tick(), at: null, serverId: null, kind: "addItem", cardId, text },
      "itemError",
      addItem(cardId, text),
      () => {
        refreshChecklist(dispatch, cardId);
        refreshBoard(dispatch);
      },
    );
  };

  return (
    <div className="board">
      <div className="columns" style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        {COLUMNS.map(column => (
          <ColumnPanel
            key={column}
            column={column}
            state={state.cols[column]}
            cards={view[column]}
            counts={counts}
            doingFull={doingFull}
            selectedId={selectedId}
            onRetry={() => refreshColumn(dispatch, column)}
            onSelect={select}
            onMove={moveTo}
          >
            {column === "todo" && (
              <div>
                <input
                  data-testid="new-card"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  placeholder="New card"
                  aria-label="New card title"
                />
                <button type="button" data-testid="add-card" onClick={submitCard}>
                  add
                </button>
                {state.addError !== null && <p data-testid="add-error">{`add error: ${state.addError}`}</p>}
              </div>
            )}
          </ColumnPanel>
        ))}
      </div>
      {state.moveError !== null && <p data-testid="move-error">{`move error: ${state.moveError}`}</p>}
      {state.archiveError !== null && <p data-testid="archive-error">{`archive error: ${state.archiveError}`}</p>}

      <section data-testid="detail" className="detail">
        {selectedId === null || !found ? (
          <p>select a card</p>
        ) : (
          <>
            <h2>{`#${selectedId} ${found.card.title}`}</h2>
            <p>{`in ${COLUMN_NAMES[found.column]}`}</p>
            <div>
              <input
                data-testid="title-input"
                value={titleInput}
                onChange={e => setTitleInput(e.target.value)}
                aria-label="Card title"
              />
              <button type="button" data-testid="rename" onClick={renameSelected}>
                rename
              </button>
            </div>
            {state.renameError !== null && <p>{`rename error: ${state.renameError}`}</p>}
            <button type="button" data-testid="archive" onClick={archiveSelected}>
              archive
            </button>

            <section data-testid="checklist">
              {list?.loaded ? (
                <>
                  <ul>
                    {items.map(item => (
                      <li key={item.key}>
                        <span data-testid="item">
                          {item.id === null ? `[ ] ${item.text} (adding…)` : `[${item.done ? "x" : " "}] ${item.text}`}
                        </span>
                        {item.id !== null && (
                          <button type="button" data-testid="toggle" onClick={() => flip(item)}>
                            toggle
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
                </>
              ) : list?.error ? (
                `checklist error: ${list.error}`
              ) : (
                "loading checklist"
              )}
            </section>
            <div>
              <input
                data-testid="item-input"
                value={itemInput}
                onChange={e => setItemInput(e.target.value)}
                aria-label="New checklist item"
              />
              <button type="button" data-testid="add-item" onClick={submitItem}>
                add item
              </button>
            </div>
            {state.itemError !== null && <p>{`item error: ${state.itemError}`}</p>}
          </>
        )}
      </section>
    </div>
  );
}

function ArchivePage() {
  const [archived, setArchived] = useState<Archived[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<number[]>([]);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    fetchArchived().then(
      list => setArchived(list),
      (e: unknown) => setLoadError(messageOf(e)),
    );
  }, []);

  const restore = (id: number) => {
    setRestoreError(null);
    setRestoring(ids => [...ids, id]);
    restoreCard(id).then(
      () => undefined,
      (e: unknown) => {
        setRestoring(ids => ids.filter(x => x !== id));
        setRestoreError(messageOf(e));
      },
    );
  };

  const shown = archived?.filter(a => !restoring.includes(a.id));

  return (
    <div className="archive">
      <section data-testid="archived">
        {loadError !== null ? (
          `archive error: ${loadError}`
        ) : shown === undefined ? (
          "loading archive"
        ) : (
          <ul>
            {shown.map(a => (
              <li key={a.id}>
                <span data-testid="archived-card">{`#${a.id} ${a.title}`}</span>{" "}
                <button type="button" data-testid="restore" onClick={() => restore(a.id)}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {restoreError !== null && <p role="alert">{`restore error: ${restoreError}`}</p>}
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<"board" | "archive">("board");
  return (
    <div className="app" style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <h1>Sprint board</h1>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          data-testid="tab-board"
          aria-current={tab === "board" ? "page" : undefined}
          onClick={() => setTab("board")}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-current={tab === "archive" ? "page" : undefined}
          onClick={() => setTab("archive")}
        >
          Archive
        </button>
      </nav>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
