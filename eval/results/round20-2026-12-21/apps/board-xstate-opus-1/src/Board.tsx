import { useMachine } from "@xstate/react";
import type { SnapshotFrom } from "xstate";
import { boardMachine, type BoardEvent } from "./boardMachine";
import {
  COLUMN_NAMES,
  COLUMNS,
  boardView,
  listView,
  locate,
  moveTarget,
  type Column,
  type Direction,
  type ViewCard,
} from "./model";

type Snapshot = SnapshotFrom<typeof boardMachine>;
type Send = (event: BoardEvent) => void;
type Cols = Record<Column, ViewCard[]>;

const DIRECTIONS: readonly Direction[] = ["left", "right", "up", "down"];
const ARROWS: Record<Direction, string> = { left: "←", right: "→", up: "↑", down: "↓" };

export default function Board() {
  const [snapshot, send] = useMachine(boardMachine);
  const cols = boardView(snapshot.context);
  const { errors } = snapshot.context;

  return (
    <section className="board-page" aria-label="Board">
      <div className="notices" aria-live="polite">
        {errors.move && <p className="error" data-testid="move-error" role="alert">{errors.move}</p>}
        {errors.archive && <p className="error" data-testid="archive-error" role="alert">{errors.archive}</p>}
      </div>
      <div className="board">
        <div className="columns">
          {COLUMNS.map(column => (
            <ColumnView key={column} column={column} cols={cols} snapshot={snapshot} send={send} />
          ))}
        </div>
        <Detail cols={cols} snapshot={snapshot} send={send} />
      </div>
    </section>
  );
}

function ColumnView({ column, cols, snapshot, send }: { column: Column; cols: Cols; snapshot: Snapshot; send: Send }) {
  const { context } = snapshot;
  const name = COLUMN_NAMES[column];
  const loading = snapshot.matches({ columns: { [column]: "loading" } });
  const failed = snapshot.matches({ columns: { [column]: "failed" } });
  const ready = snapshot.matches({ columns: { [column]: "ready" } });
  const cards = cols[column];

  return (
    <section className="column" data-testid={`col-${column}`} aria-labelledby={`head-${column}`}>
      <h2 id={`head-${column}`} data-testid={`head-${column}`}>{ready ? `${name} (${cards.length})` : name}</h2>
      {loading && <p className="muted">loading</p>}
      {failed && (
        <div className="error" role="alert">
          <span>{context.columnErrors[column]}</span>{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>retry</button>
        </div>
      )}
      {ready && (
        <ul className="cards">
          {cards.map((card, index) => (
            <CardRow key={card.key} card={card} column={column} index={index} cols={cols} snapshot={snapshot} send={send} />
          ))}
        </ul>
      )}
      {column === "todo" && (
        <form
          className="add-card"
          onSubmit={e => {
            e.preventDefault();
            send({ type: "addCard" });
          }}
        >
          <input
            data-testid="new-card"
            aria-label="New card title"
            placeholder="New card"
            value={context.drafts.newCard}
            onChange={e => send({ type: "draft", field: "newCard", value: e.target.value })}
          />
          <button type="submit" data-testid="add-card" disabled={!ready}>add</button>
          {context.errors.add && <p className="error" data-testid="add-error" role="alert">{context.errors.add}</p>}
        </form>
      )}
    </section>
  );
}

function CardRow({ card, column, index, cols, snapshot, send }: { card: ViewCard; column: Column; index: number; cols: Cols; snapshot: Snapshot; send: Send }) {
  const { context } = snapshot;
  if (card.id === null) {
    return (
      <li className="card-row">
        <div className="card adding" data-testid="card">{`${card.title} (adding…)`}</div>
      </li>
    );
  }
  const id = card.id;
  const selected = context.selectedId === id;
  return (
    <li className="card-row">
      <button
        type="button"
        className={selected ? "card selected" : "card"}
        data-testid="card"
        aria-pressed={selected}
        onClick={() => send({ type: "select", id })}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <span className="moves">
        {DIRECTIONS.map(dir => {
          const to = moveTarget(cols, context.ready, column, index, dir);
          if (!to) return null;
          return (
            <button
              key={dir}
              type="button"
              data-testid={dir}
              title={`${ARROWS[dir]} move #${id} ${dir}`}
              disabled={to.blocked}
              onClick={() => send({ type: "move", id, dir })}
            >
              {dir}
            </button>
          );
        })}
      </span>
    </li>
  );
}

function Detail({ cols, snapshot, send }: { cols: Cols; snapshot: Snapshot; send: Send }) {
  const { context } = snapshot;
  const id = context.selectedId;
  const at = id === null || !snapshot.matches({ detail: "selected" }) ? null : locate(cols, id);

  if (id === null || !at) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }

  const items = listView(context, id) ?? [];
  const loading = snapshot.matches({ detail: { selected: "loading" } });
  const failed = snapshot.matches({ detail: { selected: "failed" } });
  const loaded = snapshot.matches({ detail: { selected: "loaded" } });
  const doneCount = items.filter(i => i.done).length;

  return (
    <aside className="detail" data-testid="detail" aria-label="Card detail">
      <h2>{`#${id} ${at.card.title}`}</h2>
      <p className="muted">{`in ${COLUMN_NAMES[at.column]}`}</p>

      <form
        className="row"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          value={context.drafts.title}
          onChange={e => send({ type: "draft", field: "title", value: e.target.value })}
        />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {context.errors.rename && <p className="error" role="alert">{context.errors.rename}</p>}

      <button type="button" className="danger" data-testid="archive" onClick={() => send({ type: "archive" })}>archive</button>

      <section className="checklist" data-testid="checklist" aria-label="Checklist">
        {loading && <p className="muted">loading checklist</p>}
        {failed && <p className="error" role="alert">{context.checklistError}</p>}
        {loaded && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.key} className="item-row">
                  <span data-testid="item" className={item.done ? "item done" : "item"}>
                    {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.adding ? " (adding…)" : ""}`}
                  </span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() => {
                        if (item.id !== null) send({ type: "toggle", itemId: item.id });
                      }}
                    >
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

      <form
        className="row"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "addItem" });
        }}
      >
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          placeholder="New item"
          value={context.drafts.item}
          onChange={e => send({ type: "draft", field: "item", value: e.target.value })}
        />
        <button type="submit" data-testid="add-item" disabled={!loaded}>add item</button>
      </form>
      {context.errors.item && <p className="error" role="alert">{context.errors.item}</p>}
    </aside>
  );
}
