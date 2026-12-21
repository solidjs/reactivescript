import { useSelector } from "@xstate/react";
import { useState, type FormEvent } from "react";
import type { ActorRefFrom } from "xstate";
import type { Column } from "../api";
import { readyColumns, viewBoard, viewItems, type boardMachine } from "../board/boardMachine";
import { COLUMNS, COLUMN_NAMES, locate, moveTarget, type Direction, type ViewCard, type ViewItem } from "../board/model";

type BoardRef = ActorRefFrom<typeof boardMachine>;
type ChecklistStatus = "none" | "loading" | "failed" | "ready";

const DIRECTIONS: readonly Direction[] = ["left", "right", "up", "down"];

const cardText = (c: ViewCard) => (c.id === null ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`);
const itemText = (i: ViewItem) => `${i.done ? "[x]" : "[ ]"} ${i.text}${i.id === null ? " (adding…)" : ""}`;

export function BoardPage({ actor }: { actor: BoardRef }) {
  const context = useSelector(actor, s => s.context);
  const checklistStatus = useSelector(actor, (s): ChecklistStatus =>
    s.matches({ detail: { selected: "ready" } })
      ? "ready"
      : s.matches({ detail: { selected: "failed" } })
        ? "failed"
        : s.matches({ detail: { selected: "loading" } })
          ? "loading"
          : "none",
  );

  const view = viewBoard(context);
  const ready = readyColumns(context);
  const selected = context.selectedId === null ? null : locate(view, context.selectedId);
  const selectedCard = selected ? view[selected.col][selected.index] : null;

  return (
    <div className="board-page">
      {context.moveError !== null && (
        <p className="error" role="alert" data-testid="move-error">move error: {context.moveError}</p>
      )}
      {context.archiveError !== null && (
        <p className="error" role="alert" data-testid="archive-error">archive error: {context.archiveError}</p>
      )}
      <div className="board">
        <div className="columns">
          {COLUMNS.map(col => (
            <BoardColumn
              key={col}
              col={col}
              cards={view[col]}
              status={ready[col] ? "ready" : context.cols[col].error !== null ? "failed" : "loading"}
              error={context.cols[col].error}
              selectedId={context.selectedId}
              moveTargetOf={(id, dir) => moveTarget(view, ready, id, dir)}
              actor={actor}
              addError={col === "todo" ? context.addError : null}
            />
          ))}
        </div>
        <aside className="detail" data-testid="detail">
          {selectedCard && selected && selectedCard.id !== null ? (
            <Detail
              key={selectedCard.id}
              actor={actor}
              id={selectedCard.id}
              title={selectedCard.title}
              column={selected.col}
              status={checklistStatus}
              items={viewItems(context)}
              checklistError={context.checklistError}
              renameError={context.renameError?.cardId === selectedCard.id ? context.renameError.message : null}
              itemError={context.itemError?.cardId === selectedCard.id ? context.itemError.message : null}
            />
          ) : (
            <p className="muted">select a card</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function BoardColumn(props: {
  col: Column;
  cards: ViewCard[];
  status: "loading" | "failed" | "ready";
  error: string | null;
  selectedId: number | null;
  moveTargetOf: (id: number, dir: Direction) => ReturnType<typeof moveTarget>;
  actor: BoardRef;
  addError: string | null;
}) {
  const { col, cards, status, error, selectedId, moveTargetOf, actor, addError } = props;
  const name = COLUMN_NAMES[col];
  return (
    <section className="column" data-testid={`col-${col}`} aria-label={name}>
      <h2 data-testid={`head-${col}`}>{status === "ready" ? `${name} (${cards.length})` : name}</h2>
      {status === "loading" && <p className="muted">loading</p>}
      {status === "failed" && (
        <p className="error">
          error: {error}{" "}
          <button type="button" data-testid={`retry-${col}`} onClick={() => actor.send({ type: "retry", column: col })}>
            retry
          </button>
        </p>
      )}
      {status === "ready" && (
        <ul className="cards">
          {cards.map(card => (
            <li key={card.key} className={`card-row${card.id !== null && card.id === selectedId ? " selected" : ""}${card.id === null ? " pending" : ""}`}>
              <button
                type="button"
                className="card"
                data-testid="card"
                disabled={card.id === null}
                aria-pressed={card.id !== null && card.id === selectedId}
                onClick={() => {
                  if (card.id !== null) actor.send({ type: "select", id: card.id });
                }}
              >
                {cardText(card)}
              </button>
              {card.id !== null && (
                <span className="moves">
                  {DIRECTIONS.map(dir => {
                    const id = card.id;
                    const target = id === null ? null : moveTargetOf(id, dir);
                    if (id === null || !target) return null;
                    return (
                      <button
                        key={dir}
                        type="button"
                        data-testid={dir}
                        title={`move ${dir}`}
                        disabled={target.blocked}
                        onClick={() => actor.send({ type: "move", id, dir })}
                      >
                        {dir}
                      </button>
                    );
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard actor={actor} enabled={status === "ready"} error={addError} />}
    </section>
  );
}

function AddCard({ actor, enabled, error }: { actor: BoardRef; enabled: boolean; error: string | null }) {
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!enabled || !title.trim()) return;
    actor.send({ type: "add", title });
    setTitle("");
  };
  return (
    <form className="add-card" onSubmit={submit}>
      <input data-testid="new-card" value={title} placeholder="New card" aria-label="New card title" onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="add-card" disabled={!enabled}>add</button>
      {error !== null && <p className="error" role="alert" data-testid="add-error">add error: {error}</p>}
    </form>
  );
}

function Detail(props: {
  actor: BoardRef;
  id: number;
  title: string;
  column: Column;
  status: ChecklistStatus;
  items: ViewItem[];
  checklistError: string | null;
  renameError: string | null;
  itemError: string | null;
}) {
  const { actor, id, title, column, status, items, checklistError, renameError, itemError } = props;
  const [newTitle, setNewTitle] = useState("");
  const [itemText_, setItemText] = useState("");
  const done = items.filter(i => i.done).length;

  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    actor.send({ type: "rename", title: newTitle });
    setNewTitle("");
  };
  const addItem = (e: FormEvent) => {
    e.preventDefault();
    if (status !== "ready" || !itemText_.trim()) return;
    actor.send({ type: "addItem", text: itemText_ });
    setItemText("");
  };

  return (
    <div className="detail-body">
      <h2>#{id} {title}</h2>
      <p className="muted">in {COLUMN_NAMES[column]}</p>
      <form className="row" onSubmit={rename}>
        <input data-testid="title-input" value={newTitle} placeholder="New title" aria-label="New title" onChange={e => setNewTitle(e.target.value)} />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}
      <button type="button" className="danger" data-testid="archive" onClick={() => actor.send({ type: "archive" })}>
        archive
      </button>
      <h3>Checklist</h3>
      <div data-testid="checklist">
        {status === "loading" && <p className="muted">loading checklist</p>}
        {status === "failed" && <p className="error">checklist error: {checklistError}</p>}
        {status === "ready" && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.key} className={item.id === null ? "pending" : undefined}>
                  <span data-testid="item">{itemText(item)}</span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() => {
                        if (item.id !== null) actor.send({ type: "toggle", itemId: item.id });
                      }}
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{done}/{items.length} done</p>
          </>
        )}
      </div>
      <form className="row" onSubmit={addItem}>
        <input data-testid="item-input" value={itemText_} placeholder="New item" aria-label="New checklist item" onChange={e => setItemText(e.target.value)} />
        <button type="submit" data-testid="add-item" disabled={status !== "ready"}>add item</button>
      </form>
      {itemError !== null && <p className="error" role="alert">item error: {itemError}</p>}
    </div>
  );
}
