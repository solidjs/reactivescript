import { useMachine } from "@xstate/react";
import type { FormEvent } from "react";
import { boardMachine, type BoardContext, type BoardEvent } from "./boardMachine";
import {
  COLUMN_NAMES,
  findShown,
  moveOptions,
  shownChecklist,
  shownColumns,
  type ShownColumn,
  type ShownItem,
} from "./board-model";

type Send = (event: BoardEvent) => void;

const submit = (send: Send, event: BoardEvent) => (e: FormEvent) => {
  e.preventDefault();
  send(event);
};

export function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const context = snapshot.context;
  const columns = shownColumns(context);
  const checklistLoading = snapshot.matches({ detail: "loading" });

  return (
    <div className="board-page">
      <div className="board">
        {columns.map(col => (
          <BoardColumn key={col.column} col={col} columns={columns} context={context} send={send} />
        ))}
      </div>
      <div className="messages">
        {context.moveError !== null && (
          <p className="error" role="alert" data-testid="move-error">move error: {context.moveError}</p>
        )}
        {context.archiveError !== null && (
          <p className="error" role="alert" data-testid="archive-error">archive error: {context.archiveError}</p>
        )}
      </div>
      <Detail context={context} columns={columns} checklistLoading={checklistLoading} send={send} />
    </div>
  );
}

function BoardColumn({ col, columns, context, send }: { col: ShownColumn; columns: ShownColumn[]; context: BoardContext; send: Send }) {
  const name = COLUMN_NAMES[col.column];
  return (
    <section className="column" data-testid={`col-${col.column}`} aria-label={name}>
      <h2 data-testid={`head-${col.column}`}>{col.status === "ready" ? `${name} (${col.cards.length})` : name}</h2>
      {col.status === "loading" && <p className="muted">loading</p>}
      {col.status === "error" && (
        <div className="error">
          <span>error: {col.error}</span>{" "}
          <button type="button" data-testid={`retry-${col.column}`} onClick={() => send({ type: "column.retry", column: col.column })}>
            retry
          </button>
        </div>
      )}
      {col.status === "ready" && (
        <ul className="cards">
          {col.cards.map((card, index) => {
            const id = card.id;
            if (id === null) {
              return (
                <li key={card.key} className="card-row pending">
                  <span className="card" data-testid="card">{`${card.title} (adding…)`}</span>
                </li>
              );
            }
            return (
              <li key={card.key} className={id === context.selectedId ? "card-row selected" : "card-row"}>
                <button
                  type="button"
                  className="card"
                  data-testid="card"
                  aria-pressed={id === context.selectedId}
                  onClick={() => send({ type: "card.select", cardId: id })}
                >
                  {`#${id} ${card.title} · ${card.done}/${card.total}`}
                </button>
                <span className="moves">
                  {moveOptions(columns, col.column, index).map(option => (
                    <button
                      key={option.direction}
                      type="button"
                      data-testid={option.direction}
                      disabled={option.disabled}
                      onClick={() => send({ type: "card.move", cardId: id, direction: option.direction })}
                    >
                      {option.direction}
                    </button>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {col.column === "todo" && (
        <form className="add" onSubmit={submit(send, { type: "card.add" })}>
          <input
            data-testid="new-card"
            aria-label="New card title"
            placeholder="New card"
            value={context.newCardTitle}
            onChange={e => send({ type: "newCard.change", value: e.target.value })}
          />
          <button type="submit" data-testid="add-card">add</button>
          {context.addError !== null && (
            <p className="error" role="alert" data-testid="add-error">add error: {context.addError}</p>
          )}
        </form>
      )}
    </section>
  );
}

function Detail({ context, columns, checklistLoading, send }: { context: BoardContext; columns: ShownColumn[]; checklistLoading: boolean; send: Send }) {
  const selected = context.selectedId === null ? null : findShown(columns, context.selectedId);
  if (!selected || selected.card.id === null) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }
  const { card, column } = selected;
  const items = shownChecklist(context);
  return (
    <aside className="detail" data-testid="detail">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p className="muted">{`in ${COLUMN_NAMES[column]}`}</p>

      <form className="rename" onSubmit={submit(send, { type: "card.rename" })}>
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          value={context.titleDraft}
          onChange={e => send({ type: "title.change", value: e.target.value })}
        />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {context.renameError !== null && (
        <p className="error" role="alert" data-testid="rename-error">rename error: {context.renameError}</p>
      )}
      <button type="button" data-testid="archive" onClick={() => send({ type: "card.archive" })}>archive</button>

      <section className="checklist" data-testid="checklist" aria-label="Checklist">
        {checklistLoading && <p className="muted">loading checklist</p>}
        {context.checklistError !== null && <p className="error">checklist error: {context.checklistError}</p>}
        {items && <ChecklistItems items={items} send={send} />}
      </section>
      {context.itemError !== null && (
        <p className="error" role="alert" data-testid="item-error">item error: {context.itemError}</p>
      )}
      {items && (
        <form className="add" onSubmit={submit(send, { type: "item.add" })}>
          <input
            data-testid="item-input"
            aria-label="New item"
            placeholder="New item"
            value={context.itemDraft}
            onChange={e => send({ type: "itemText.change", value: e.target.value })}
          />
          <button type="submit" data-testid="add-item">add item</button>
        </form>
      )}
    </aside>
  );
}

function ChecklistItems({ items, send }: { items: ShownItem[]; send: Send }) {
  const done = items.filter(i => i.done).length;
  return (
    <>
      <ul className="items">
        {items.map(item => {
          const id = item.id;
          return (
            <li key={item.key} className="item-row">
              <span data-testid="item">
                {id === null ? `[ ] ${item.text} (adding…)` : `${item.done ? "[x]" : "[ ]"} ${item.text}`}
              </span>
              {id !== null && (
                <button type="button" data-testid="toggle" onClick={() => send({ type: "item.toggle", itemId: id })}>toggle</button>
              )}
            </li>
          );
        })}
      </ul>
      <p data-testid="progress">{`${done}/${items.length} done`}</p>
    </>
  );
}
