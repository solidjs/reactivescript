import { useSelector } from "@xstate/react";
import { useState } from "react";
import type { Card, Column } from "./api.js";
import { Detail } from "./Detail";
import { moveTarget, type BoardRef, type Direction } from "./machines/board";
import type { ColumnSnapshot } from "./machines/column";
import { COLUMNS, COLUMN_NAMES, deriveBoard, locate, type Placeholder } from "./model";

export function BoardPage({ actor }: { actor: BoardRef }) {
  const context = useSelector(actor, s => s.context);
  const todo = useSelector(context.cols.todo, s => s);
  const doing = useSelector(context.cols.doing, s => s);
  const done = useSelector(context.cols.done, s => s);
  const snaps: Record<Column, ColumnSnapshot> = { todo, doing, done };
  const view = deriveBoard({ todo: todo.context, doing: doing.context, done: done.context }, context.ops);
  const ready = (c: Column) => snaps[c].matches("ready");
  const [newTitle, setNewTitle] = useState("");

  const selectedAt = context.selectedId === null ? null : locate(view.cards, context.selectedId);
  const selected = selectedAt ? view.cards[selectedAt.column][selectedAt.index] : null;

  return (
    <section className="board-page">
      <div className="errors">
        {context.moveError !== null && <p className="error" role="alert" data-testid="move-error">move error: {context.moveError}</p>}
        {context.archiveError !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {context.archiveError}</p>}
      </div>
      <div className="layout">
        <div className="columns">
          {COLUMNS.map(column => (
            <ColumnView
              key={column}
              column={column}
              snapshot={snaps[column]}
              cards={view.cards[column]}
              adding={column === "todo" ? view.adding : []}
              selectedId={context.selectedId}
              canMove={(id, dir) => moveTarget(view, ready, id, dir) !== null}
              onSelect={id => actor.send({ type: "select", id })}
              onMove={(id, dir) => actor.send({ type: "move", id, dir })}
              onRetry={() => actor.send({ type: "retry", column })}
            >
              {column === "todo" && (
                <form
                  className="add-card"
                  onSubmit={e => {
                    e.preventDefault();
                    if (!newTitle.trim()) return;
                    actor.send({ type: "addCard", title: newTitle });
                    setNewTitle("");
                  }}
                >
                  <input data-testid="new-card" aria-label="New card title" placeholder="New card" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
                  <button type="submit" data-testid="add-card">add</button>
                  {context.addError !== null && <p className="error" role="alert" data-testid="add-error">add error: {context.addError}</p>}
                </form>
              )}
            </ColumnView>
          ))}
        </div>
        <Detail
          key={context.selectedId ?? "none"}
          actor={actor}
          card={selected}
          column={selectedAt?.column ?? null}
          checklist={selected ? context.checklist : null}
          ops={context.ops}
          renameError={context.renameError}
          itemError={context.itemError}
        />
      </div>
    </section>
  );
}

type ColumnViewProps = {
  column: Column;
  snapshot: ColumnSnapshot;
  cards: Card[];
  adding: Placeholder[];
  selectedId: number | null;
  canMove: (id: number, dir: Direction) => boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, dir: Direction) => void;
  onRetry: () => void;
  children?: React.ReactNode;
};

function ColumnView({ column, snapshot, cards, adding, selectedId, canMove, onSelect, onMove, onRetry, children }: ColumnViewProps) {
  const name = COLUMN_NAMES[column];
  const ready = snapshot.matches("ready");
  const first = column === COLUMNS[0];
  const last = column === COLUMNS[COLUMNS.length - 1];
  return (
    <section className="column" data-testid={`col-${column}`} aria-busy={snapshot.matches("loading")}>
      <h2 data-testid={`head-${column}`}>{ready ? `${name} (${cards.length + adding.length})` : name}</h2>
      {snapshot.matches("loading") && <p className="muted">loading</p>}
      {snapshot.matches("failed") && (
        <p className="error">
          error: {snapshot.context.error}{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={onRetry}>retry</button>
        </p>
      )}
      {ready && (
        <ul className="cards">
          {cards.map((card, i) => (
            <li key={card.id} className={card.id === selectedId ? "selected" : undefined}>
              <button type="button" className="card" data-testid="card" aria-pressed={card.id === selectedId} onClick={() => onSelect(card.id)}>
                {`#${card.id} ${card.title} · ${card.done}/${card.total}`}
              </button>
              <span className="moves">
                {!first && <button type="button" data-testid="left" disabled={!canMove(card.id, "left")} onClick={() => onMove(card.id, "left")}>left</button>}
                {!last && <button type="button" data-testid="right" disabled={!canMove(card.id, "right")} onClick={() => onMove(card.id, "right")}>right</button>}
                {i > 0 && <button type="button" data-testid="up" onClick={() => onMove(card.id, "up")}>up</button>}
                {i < cards.length - 1 && <button type="button" data-testid="down" onClick={() => onMove(card.id, "down")}>down</button>}
              </span>
            </li>
          ))}
          {adding.map(a => (
            <li key={`adding-${a.opId}`} className="adding">
              <div className="card" data-testid="card">{`${a.label} (adding…)`}</div>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}
