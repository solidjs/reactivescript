import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import { boardMachine, type BoardEvent, type Checklist, type ErrorKey } from "./machines/board";
import {
  COLUMNS,
  COLUMN_NAMES,
  enterBlocked,
  findCard,
  neighbor,
  shownBoard,
  shownItems,
  withCounts,
  type Board,
  type BoardCard,
  type Direction,
  type Op,
  type ShownItem,
} from "./board/model";

type Send = (event: BoardEvent) => void;
type Errors = Partial<Record<ErrorKey, string>>;

const DIRECTIONS: Direction[] = ["left", "right", "up", "down"];

const styles = {
  page: { fontFamily: "system-ui, sans-serif", padding: "0 16px", maxWidth: 1100, margin: "0 auto" },
  row: { display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" },
  column: { flex: "1 1 260px", minWidth: 0, background: "#f4f5f7", borderRadius: 8, padding: 12 },
  list: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 },
  card: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, background: "#fff", borderRadius: 6, padding: 8 },
  detail: { flex: "1 1 300px", minWidth: 0, background: "#fff", border: "1px solid #d8dbe0", borderRadius: 8, padding: 12 },
} as const;

function columnHeading(column: Column, cards: BoardCard[], status: string): string {
  return status === "loaded" ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column];
}

function CardRow({
  card,
  board,
  loaded,
  selectedId,
  send,
}: {
  card: BoardCard;
  board: Board;
  loaded: (c: Column) => boolean;
  selectedId: number | null;
  send: Send;
}) {
  const id = card.id;
  const selected = id !== null && id === selectedId;
  return (
    <li style={styles.card}>
      <div
        data-testid="card"
        onClick={() => {
          if (id !== null) send({ type: "SELECT", id });
        }}
        style={{ cursor: id === null ? "default" : "pointer", fontWeight: selected ? 700 : 400, flex: "1 1 auto" }}
      >
        {id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`}
      </div>
      {id !== null &&
        DIRECTIONS.map(direction => {
          const target = neighbor(board, loaded, id, direction);
          if (target === null) return null;
          return (
            <button
              key={direction}
              data-testid={direction}
              disabled={enterBlocked(board, target)}
              onClick={() => send({ type: "MOVE", id, direction })}
            >
              {direction}
            </button>
          );
        })}
    </li>
  );
}

function ItemRow({ item, send }: { item: ShownItem; send: Send }) {
  const id = item.id;
  return (
    <li style={styles.card}>
      <span data-testid="item" style={{ flex: "1 1 auto" }}>
        {`${item.done ? "[x]" : "[ ]"} ${item.text}${id === null ? " (adding…)" : ""}`}
      </span>
      {id !== null && (
        <button data-testid="toggle" onClick={() => send({ type: "TOGGLE", itemId: id })}>
          toggle
        </button>
      )}
    </li>
  );
}

function ChecklistView({
  checklist,
  ops,
  send,
}: {
  checklist: Checklist | undefined;
  ops: Op[];
  send: Send;
}) {
  const [text, setText] = useState("");
  if (checklist === undefined || checklist.loading) {
    return <section data-testid="checklist">loading checklist</section>;
  }
  if (checklist.error !== undefined) {
    return <section data-testid="checklist">{`checklist error: ${checklist.error}`}</section>;
  }
  const items = shownItems(checklist.items ?? [], checklist.cardId, ops);
  const done = items.filter(item => item.done).length;
  const addItem = () => {
    const value = text.trim();
    if (value === "") return;
    send({ type: "ADD_ITEM", text: value });
    setText("");
  };
  return (
    <section data-testid="checklist">
      <ul style={styles.list}>
        {items.map(item => (
          <ItemRow key={item.key} item={item} send={send} />
        ))}
      </ul>
      <p data-testid="progress">{`${done}/${items.length} done`}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          addItem();
        }}
        style={{ display: "flex", gap: 6 }}
      >
        <input data-testid="item-input" value={text} onChange={e => setText(e.target.value)} />
        <button data-testid="add-item" type="submit">
          add
        </button>
      </form>
    </section>
  );
}

function Detail({
  id,
  card,
  column,
  checklist,
  ops,
  errors,
  send,
}: {
  id: number;
  card: BoardCard;
  column: Column;
  checklist: Checklist | undefined;
  ops: Op[];
  errors: Errors;
  send: Send;
}) {
  // the inputs start empty for each selected card: this component is keyed by the selection
  const [title, setTitle] = useState("");
  const rename = () => {
    const value = title.trim();
    if (value !== "") send({ type: "RENAME", title: value });
  };
  return (
    <>
      <h2 style={{ margin: "0 0 4px" }}>{`#${id} ${card.title}`}</h2>
      <p style={{ margin: "0 0 12px" }}>{`in ${COLUMN_NAMES[column]}`}</p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input
          data-testid="title-input"
          value={title}
          onChange={e => setTitle(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") rename();
          }}
        />
        <button data-testid="rename" onClick={rename}>
          rename
        </button>
        <button data-testid="archive" onClick={() => send({ type: "ARCHIVE" })}>
          archive
        </button>
      </div>
      {errors.rename !== undefined && <p role="alert">{`rename error: ${errors.rename}`}</p>}
      <ChecklistView checklist={checklist} ops={ops} send={send} />
      {errors.item !== undefined && <p role="alert" data-testid="item-error">{`item error: ${errors.item}`}</p>}
    </>
  );
}

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx = snap.context;
  const board = withCounts(shownBoard(ctx.base, ctx.ops), cardId => {
    const list = ctx.checklists[cardId];
    return list?.items === undefined ? undefined : shownItems(list.items, cardId, ctx.ops);
  });
  const loaded = (column: Column) => ctx.loads[column].status === "loaded";
  const [newCard, setNewCard] = useState("");
  const selected = ctx.selectedId === null ? undefined : findCard(board, ctx.selectedId);

  const addCard = () => {
    const title = newCard.trim();
    if (title === "" || !loaded("todo")) return;
    send({ type: "ADD", title });
    setNewCard("");
  };

  return (
    <div style={styles.page}>
      <h1>Sprint board</h1>
      <div style={styles.row}>
        <div style={{ ...styles.row, flex: "2 1 600px", minWidth: 0 }}>
          {COLUMNS.map(column => {
            const load = ctx.loads[column];
            const cards = board[column];
            return (
              <section key={column} data-testid={`col-${column}`} style={styles.column}>
                <h2 data-testid={`head-${column}`} style={{ fontSize: 18, margin: "0 0 8px" }}>
                  {columnHeading(column, cards, load.status)}
                </h2>
                {load.status === "loading" && <p>loading</p>}
                {load.status === "error" && (
                  <>
                    <p>{`error: ${load.message ?? ""}`}</p>
                    <button data-testid={`retry-${column}`} onClick={() => send({ type: "RETRY", column })}>
                      retry
                    </button>
                  </>
                )}
                {load.status === "loaded" && (
                  <ul style={styles.list}>
                    {cards.map(card => (
                      <CardRow
                        key={card.key}
                        card={card}
                        board={board}
                        loaded={loaded}
                        selectedId={ctx.selectedId}
                        send={send}
                      />
                    ))}
                  </ul>
                )}
                {column === "todo" && (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      addCard();
                    }}
                    style={{ display: "flex", gap: 6, marginTop: 10 }}
                  >
                    <input data-testid="new-card" value={newCard} onChange={e => setNewCard(e.target.value)} />
                    <button data-testid="add-card" type="submit">
                      add
                    </button>
                  </form>
                )}
                {column === "todo" && ctx.errors.add !== undefined && (
                  <p role="alert" data-testid="add-error">{`add error: ${ctx.errors.add}`}</p>
                )}
              </section>
            );
          })}
        </div>
        <aside data-testid="detail" style={styles.detail}>
          {selected === undefined || ctx.selectedId === null ? (
            <p>select a card</p>
          ) : (
            <Detail
              key={ctx.selectedId}
              id={ctx.selectedId}
              card={selected.card}
              column={selected.column}
              checklist={ctx.checklists[ctx.selectedId]}
              ops={ctx.ops}
              errors={ctx.errors}
              send={send}
            />
          )}
        </aside>
      </div>
      {ctx.errors.move !== undefined && (
        <p role="alert" data-testid="move-error">{`move error: ${ctx.errors.move}`}</p>
      )}
      {ctx.errors.archive !== undefined && (
        <p role="alert" data-testid="archive-error">{`archive error: ${ctx.errors.archive}`}</p>
      )}
    </div>
  );
}
