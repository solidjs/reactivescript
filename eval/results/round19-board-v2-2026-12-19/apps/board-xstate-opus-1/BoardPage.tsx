import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import { boardMachine, moveTarget, type Direction } from "./boardMachine";
import { COLUMNS, COLUMN_NAMES, WIP_LIMIT, findCard, view, type BoardData, type ViewCard } from "./model";

type Send = ReturnType<typeof useMachine<typeof boardMachine>>[1];

const ARROWS: Record<Direction, string> = { left: "←", right: "→", up: "↑", down: "↓" };

function CardRow({
  card,
  column,
  index,
  count,
  shown,
  ready,
  selected,
  send,
}: {
  card: ViewCard;
  column: Column;
  index: number;
  count: number;
  shown: BoardData;
  ready: Record<Column, boolean>;
  selected: boolean;
  send: Send;
}) {
  const id = card.id;
  const label = id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`;
  const col = COLUMNS.indexOf(column);
  const has: Record<Direction, boolean> = {
    left: col > 0,
    right: col < COLUMNS.length - 1,
    up: index > 0,
    down: index < count - 1,
  };
  return (
    <li className={`card-row${selected ? " selected" : ""}${card.adding ? " adding" : ""}`}>
      <span
        data-testid="card"
        className="card"
        onClick={id === null ? undefined : () => send({ type: "SELECT", id })}
      >
        {label}
      </span>
      {id !== null && (
        <span className="moves">
          {(["left", "right", "up", "down"] as Direction[]).map(dir =>
            has[dir] ? (
              <button
                key={dir}
                type="button"
                data-testid={dir}
                aria-label={`move ${dir}`}
                disabled={moveTarget(shown, ready, id, dir) === null}
                onClick={() => send({ type: "MOVE", id, dir })}
              >
                {ARROWS[dir]}
              </button>
            ) : null,
          )}
        </span>
      )}
    </li>
  );
}

export default function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const [newTitle, setNewTitle] = useState("");
  const ctx = snapshot.context;
  const shown = view(ctx.base, ctx.ops);

  const addCard = () => {
    if (!newTitle.trim()) return;
    send({ type: "ADD_CARD", title: newTitle });
    setNewTitle("");
  };

  return (
    <div className="board-page">
      <div className="columns">
        {COLUMNS.map(column => {
          const loading = snapshot.matches({ columns: { [column]: "loading" } });
          const failed = snapshot.matches({ columns: { [column]: "error" } });
          const cards = shown.cards[column];
          const ready = !loading && !failed;
          return (
            <section key={column} className="column" data-testid={`col-${column}`}>
              <h2 data-testid={`head-${column}`}>
                {ready ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column]}
              </h2>
              {column === "doing" && ready && cards.length >= WIP_LIMIT && <p className="wip">WIP limit reached</p>}
              {loading && <p className="status">loading</p>}
              {failed && (
                <p className="status error">
                  <span>error: {ctx.columnErrors[column]}</span>{" "}
                  <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "RETRY", column })}>
                    retry
                  </button>
                </p>
              )}
              {ready && (
                <ul className="cards">
                  {cards.map((card, index) => (
                    <CardRow
                      key={card.key}
                      card={card}
                      column={column}
                      index={index}
                      count={cards.length}
                      shown={shown}
                      ready={ctx.ready}
                      selected={card.id !== null && card.id === ctx.selected}
                      send={send}
                    />
                  ))}
                </ul>
              )}
              {column === "todo" && (
                <form
                  className="add-card"
                  onSubmit={e => {
                    e.preventDefault();
                    addCard();
                  }}
                >
                  <input
                    data-testid="new-card"
                    value={newTitle}
                    placeholder="New card"
                    aria-label="New card title"
                    onChange={e => setNewTitle(e.target.value)}
                  />
                  <button type="submit" data-testid="add-card">
                    add
                  </button>
                </form>
              )}
            </section>
          );
        })}
      </div>
      <div className="messages">
        {ctx.moveError !== null && <p data-testid="move-error" className="error">move error: {ctx.moveError}</p>}
        {ctx.addError !== null && <p data-testid="add-error" className="error">add error: {ctx.addError}</p>}
        {ctx.archiveError !== null && (
          <p data-testid="archive-error" className="error">archive error: {ctx.archiveError}</p>
        )}
      </div>
      <Detail key={ctx.selected ?? "none"} snapshot={snapshot} shown={shown} send={send} />
    </div>
  );
}

function Detail({
  snapshot,
  shown,
  send,
}: {
  snapshot: ReturnType<typeof useMachine<typeof boardMachine>>[0];
  shown: BoardData;
  send: Send;
}) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");
  const ctx = snapshot.context;
  const found = ctx.selected === null ? null : findCard(shown, ctx.selected);

  if (!found || found.card.id === null) {
    return (
      <aside className="detail" data-testid="detail">
        <p>select a card</p>
      </aside>
    );
  }
  const card = found.card;
  const items = shown.items[found.card.id] ?? [];
  const checklistReady = snapshot.matches({ detail: { selected: "ready" } });
  const checklistLoading = snapshot.matches({ detail: { selected: "loading" } });
  const done = items.filter(i => i.done).length;

  const rename = () => {
    if (!title.trim()) return;
    send({ type: "RENAME", title });
  };
  const addItem = () => {
    if (!itemText.trim() || !checklistReady) return;
    send({ type: "ADD_ITEM", text: itemText });
    setItemText("");
  };

  return (
    <aside className="detail" data-testid="detail">
      <h2>
        #{card.id} {card.title}
      </h2>
      <p>in {COLUMN_NAMES[found.column]}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          rename();
        }}
      >
        <input
          data-testid="title-input"
          value={title}
          placeholder="New title"
          aria-label="New title"
          onChange={e => setTitle(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {ctx.renameError !== null && <p className="error">rename error: {ctx.renameError}</p>}
      <button type="button" data-testid="archive" onClick={() => send({ type: "ARCHIVE" })}>
        archive
      </button>
      <div data-testid="checklist" className="checklist">
        {checklistLoading && <p>loading checklist</p>}
        {snapshot.matches({ detail: { selected: "error" } }) && <p className="error">checklist error: {ctx.checklistError}</p>}
        {checklistReady && (
          <>
            <ul>
              {items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">
                    {item.done ? "[x]" : "[ ]"} {item.text}
                    {item.adding ? " (adding…)" : ""}
                  </span>
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() => item.id !== null && send({ type: "TOGGLE", itemId: item.id })}
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">
              {done}/{items.length} done
            </p>
          </>
        )}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault();
          addItem();
        }}
      >
        <input
          data-testid="item-input"
          value={itemText}
          placeholder="New item"
          aria-label="New checklist item"
          onChange={e => setItemText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={!checklistReady}>
          add item
        </button>
      </form>
      {ctx.itemError !== null && <p className="error">item error: {ctx.itemError}</p>}
    </aside>
  );
}
