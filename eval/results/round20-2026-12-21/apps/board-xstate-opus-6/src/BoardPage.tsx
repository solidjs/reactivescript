import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api.js";
import {
  COLUMNS,
  COLUMN_NAMES,
  boardMachine,
  boardView,
  checklistView,
  planMove,
  selectedCard,
  type BoardContext,
  type BoardEvent,
  type BoardView,
  type ChecklistView,
  type Dir,
  type ViewCard,
} from "./boardMachine";

type Send = (event: BoardEvent) => void;

const ARROWS: Record<Dir, string> = { left: "←", right: "→", up: "↑", down: "↓" };

export function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const ctx = snapshot.context;
  const view = boardView(ctx);
  const sel = selectedCard(ctx, view);

  return (
    <main className="board">
      {COLUMNS.map(col => (
        <ColumnView key={col} col={col} ctx={ctx} view={view} send={send} />
      ))}
      <section className="detail" data-testid="detail" aria-label="Card detail">
        {sel && sel.card.id !== null ? (
          <Detail
            key={sel.card.id}
            id={sel.card.id}
            title={sel.card.title}
            col={sel.col}
            checklist={checklistView(ctx)}
            renameError={ctx.renameError}
            itemError={ctx.itemError}
            send={send}
          />
        ) : (
          <p>select a card</p>
        )}
      </section>
    </main>
  );
}

function ColumnView({ col, ctx, view, send }: { col: Column; ctx: BoardContext; view: BoardView; send: Send }) {
  const { status, error, cards } = view[col];
  const name = COLUMN_NAMES[col];
  return (
    <section className="column" data-testid={`col-${col}`} aria-label={name}>
      <h2 data-testid={`head-${col}`}>{status === "ready" ? `${name} (${cards.length})` : name}</h2>
      {status === "loading" && <p>loading</p>}
      {status === "error" && (
        <p className="error" role="alert">
          error: {error}{" "}
          <button type="button" data-testid={`retry-${col}`} onClick={() => send({ type: "retry", col })}>
            retry
          </button>
        </p>
      )}
      {status === "ready" && (
        <ul className="list">
          {cards.map(card => (
            <CardRow key={card.key} card={card} col={col} ctx={ctx} view={view} send={send} />
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard ctx={ctx} send={send} />}
      {col === "todo" && ctx.moveError !== null && (
        <p className="error" role="alert" data-testid="move-error">
          move error: {ctx.moveError}
        </p>
      )}
      {col === "todo" && ctx.archiveError !== null && (
        <p className="error" role="alert" data-testid="archive-error">
          archive error: {ctx.archiveError}
        </p>
      )}
    </section>
  );
}

function CardRow({ card, col, ctx, view, send }: { card: ViewCard; col: Column; ctx: BoardContext; view: BoardView; send: Send }) {
  const id = card.id;
  if (id === null) {
    return (
      <li className="row">
        <span className="card pending" data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  const colIndex = COLUMNS.indexOf(col);
  const shown: Record<Dir, boolean> = {
    left: colIndex > 0,
    right: colIndex < COLUMNS.length - 1,
    up: planMove(ctx, view, id, "up") !== null,
    down: planMove(ctx, view, id, "down") !== null,
  };
  const dirs: Dir[] = ["left", "right", "up", "down"];
  return (
    <li className={ctx.selected === id ? "row selected" : "row"}>
      <button
        type="button"
        className="card"
        data-testid="card"
        aria-pressed={ctx.selected === id}
        onClick={() => send({ type: "select", id })}
      >{`#${id} ${card.title} · ${card.done}/${card.total}`}</button>
      <span className="moves">
        {dirs.filter(d => shown[d]).map(dir => (
          <button
            key={dir}
            type="button"
            data-testid={dir}
            aria-label={`move ${dir}`}
            disabled={planMove(ctx, view, id, dir) === null}
            onClick={() => send({ type: "move", id, dir })}
          >
            {ARROWS[dir]}
          </button>
        ))}
      </span>
    </li>
  );
}

function AddCard({ ctx, send }: { ctx: BoardContext; send: Send }) {
  const [title, setTitle] = useState("");
  const add = () => {
    if (!title.trim()) return;
    send({ type: "addCard", title });
    setTitle("");
  };
  return (
    <>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          add();
        }}
      >
        <input
          data-testid="new-card"
          aria-label="New card title"
          placeholder="New card"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        <button type="submit" data-testid="add-card" disabled={ctx.cols.todo.status !== "ready"}>
          add
        </button>
      </form>
      {ctx.addError !== null && (
        <p className="error" role="alert" data-testid="add-error">
          add error: {ctx.addError}
        </p>
      )}
    </>
  );
}

type DetailProps = {
  id: number;
  title: string;
  col: Column;
  checklist: ChecklistView | null;
  renameError: string | null;
  itemError: string | null;
  send: Send;
};

function Detail({ id, title, col, checklist, renameError, itemError, send }: DetailProps) {
  const [newTitle, setNewTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const done = checklist?.items.filter(i => i.done).length ?? 0;
  const total = checklist?.items.length ?? 0;
  return (
    <>
      <h2>{`#${id} ${title}`}</h2>
      <p>{`in ${COLUMN_NAMES[col]}`}</p>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          if (newTitle.trim()) send({ type: "rename", title: newTitle });
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          value={newTitle}
          onChange={e => setNewTitle(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {renameError !== null && (
        <p className="error" role="alert">
          rename error: {renameError}
        </p>
      )}
      <p>
        <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
          archive
        </button>
      </p>
      <div data-testid="checklist">
        {(checklist === null || checklist.status === "loading") && <p>loading checklist</p>}
        {checklist?.status === "error" && (
          <p className="error" role="alert">
            checklist error: {checklist.error}
          </p>
        )}
        {checklist?.status === "ready" && (
          <>
            <ul className="list">
              {checklist.items.map(item => (
                <li key={item.key} className="row">
                  <span data-testid="item">
                    {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                  </span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() => item.id !== null && send({ type: "toggle", itemId: item.id })}
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${done}/${total} done`}</p>
          </>
        )}
      </div>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          if (!itemText.trim()) return;
          send({ type: "addItem", text: itemText });
          setItemText("");
        }}
      >
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          placeholder="New item"
          value={itemText}
          onChange={e => setItemText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={checklist?.status !== "ready"}>
          add item
        </button>
      </form>
      {itemError !== null && (
        <p className="error" role="alert">
          item error: {itemError}
        </p>
      )}
    </>
  );
}
