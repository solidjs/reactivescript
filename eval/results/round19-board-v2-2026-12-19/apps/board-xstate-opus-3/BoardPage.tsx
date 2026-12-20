import { useMachine } from "@xstate/react";
import type { Column } from "./api.js";
import {
  COLUMNS, COLUMN_NAMES, findShown, hasMoveButton, planMove, showBoard, showChecklist,
  type Direction, type Shown, type ShownCard,
} from "./board";
import { boardMachine, type BoardContext, type BoardEvent } from "./boardMachine";

type Send = (event: BoardEvent) => void;

const ARROWS: Record<Direction, string> = { left: "←", right: "→", up: "↑", down: "↓" };
const DIRECTIONS: readonly Direction[] = ["left", "right", "up", "down"];

export function BoardPage() {
  const [state, send] = useMachine(boardMachine);
  const { context } = state;
  const shown = showBoard(context.cards, context.pending, context.known);
  const selected = context.selectedId === null ? null : findShown(shown, context.selectedId);

  return (
    <section className="board-page">
      <div className="notices">
        {context.moveError !== null && <p data-testid="move-error" className="error" role="alert">move error: {context.moveError}</p>}
        {context.archiveError !== null && <p data-testid="archive-error" className="error" role="alert">archive error: {context.archiveError}</p>}
      </div>
      <div className="layout">
        <div className="columns">
          {COLUMNS.map(column => (
            <ColumnView key={column} column={column} context={context} shown={shown} send={send} />
          ))}
        </div>
        <aside data-testid="detail" className="detail">
          {selected && selected.card.id !== null ? (
            <Detail
              id={selected.card.id}
              title={selected.card.title}
              column={selected.column}
              context={context}
              checklistState={state.matches({ detail: { card: "ready" } }) ? "ready" : state.matches({ detail: { card: "error" } }) ? "error" : "loading"}
              send={send}
            />
          ) : (
            <p className="muted">select a card</p>
          )}
        </aside>
      </div>
    </section>
  );
}

function ColumnView({ column, context, shown, send }: { column: Column; context: BoardContext; shown: Shown; send: Send }) {
  const loaded = context.loaded[column];
  const error = context.columnErrors[column];
  const cards = shown[column];
  return (
    <section data-testid={`col-${column}`} className="column">
      <h2 data-testid={`head-${column}`}>{loaded ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column]}</h2>
      {!loaded && error === null && <p className="muted">loading</p>}
      {!loaded && error !== null && (
        <p className="error">
          error: {error}{" "}
          <button data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>retry</button>
        </p>
      )}
      {loaded && (
        <ul className="cards">
          {cards.map((card, index) => (
            <CardRow key={card.key} card={card} column={column} index={index} context={context} shown={shown} send={send} />
          ))}
        </ul>
      )}
      {column === "todo" && <NewCard context={context} send={send} />}
    </section>
  );
}

function CardRow(props: { card: ShownCard; column: Column; index: number; context: BoardContext; shown: Shown; send: Send }) {
  const { card, column, index, context, shown, send } = props;
  const id = card.id;
  if (id === null) {
    return (
      <li className="card-row adding">
        <span data-testid="card" className="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  const isSelected = context.selectedId === id;
  return (
    <li className={isSelected ? "card-row selected" : "card-row"}>
      <button data-testid="card" className="card" aria-pressed={isSelected} onClick={() => send({ type: "select", cardId: id })}>
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <span className="moves">
        {DIRECTIONS.filter(dir => hasMoveButton(shown, column, index, dir)).map(dir => (
          <button
            key={dir}
            data-testid={dir}
            aria-label={`move ${dir}`}
            title={`move ${dir}`}
            disabled={planMove(shown, context.loaded, id, dir) === null}
            onClick={() => send({ type: "move", cardId: id, dir })}
          >
            {ARROWS[dir]}
          </button>
        ))}
      </span>
    </li>
  );
}

function NewCard({ context, send }: { context: BoardContext; send: Send }) {
  return (
    <form
      className="new-card"
      onSubmit={e => {
        e.preventDefault();
        send({ type: "card.add" });
      }}
    >
      <input
        data-testid="new-card"
        aria-label="new card title"
        placeholder="New card"
        value={context.newCardText}
        onChange={e => send({ type: "newCard.change", value: e.target.value })}
      />
      <button data-testid="add-card" type="submit">add</button>
      {context.addError !== null && <p data-testid="add-error" className="error" role="alert">add error: {context.addError}</p>}
    </form>
  );
}

function Detail(props: {
  id: number;
  title: string;
  column: Column;
  context: BoardContext;
  checklistState: "loading" | "error" | "ready";
  send: Send;
}) {
  const { id, title, column, context, checklistState, send } = props;
  const items = showChecklist(context.checklist, context.pending, id);
  const done = items.filter(i => i.done).length;
  const renameError = context.renameError?.cardId === id ? context.renameError.message : null;
  const itemError = context.itemError?.cardId === id ? context.itemError.message : null;
  return (
    <div className="detail-body">
      <h2>{`#${id} ${title}`}</h2>
      <p className="muted">in {COLUMN_NAMES[column]}</p>

      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          aria-label="new title"
          placeholder="New title"
          value={context.titleText}
          onChange={e => send({ type: "title.change", value: e.target.value })}
        />
        <button data-testid="rename" type="submit">rename</button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}
      <button data-testid="archive" className="danger" onClick={() => send({ type: "archive" })}>archive</button>

      <h3>Checklist</h3>
      <div data-testid="checklist" className="checklist">
        {checklistState === "loading" && <p className="muted">loading checklist</p>}
        {checklistState === "error" && (
          <p className="error">
            checklist error: {context.checklistError}{" "}
            <button data-testid="retry-checklist" onClick={() => send({ type: "checklist.retry" })}>retry</button>
          </p>
        )}
        {checklistState === "ready" && (
          <>
            <ul className="items">
              {items.map(item => {
                const itemId = item.id;
                return (
                  <li key={item.key} className="item-row">
                    <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${itemId === null ? " (adding…)" : ""}`}</span>
                    {itemId !== null && (
                      <button data-testid="toggle" onClick={() => send({ type: "toggle", itemId })}>toggle</button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">{`${done}/${items.length} done`}</p>
          </>
        )}
      </div>
      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "item.add" });
        }}
      >
        <input
          data-testid="item-input"
          aria-label="new item"
          placeholder="New item"
          value={context.itemText}
          onChange={e => send({ type: "item.change", value: e.target.value })}
        />
        <button data-testid="add-item" type="submit" disabled={checklistState !== "ready"}>add item</button>
      </form>
      {itemError !== null && <p className="error" role="alert">item error: {itemError}</p>}
    </div>
  );
}
