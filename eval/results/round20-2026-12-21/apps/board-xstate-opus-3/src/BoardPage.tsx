import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import { boardMachine, moveTarget, type Direction } from "./boardMachine";
import { COLUMNS, COLUMN_NAMES, WIP_LIMIT, locate, shownColumns, shownItems, type Columns, type ShownCard } from "./boardModel";

const DIRECTIONS: Direction[] = ["left", "right", "up", "down"];

/** Whether a move button shows at all (it has somewhere to go), and whether it is held back. */
function buttonState(columns: Columns, column: Column, index: number, card: ShownCard, direction: Direction): "hidden" | "enabled" | "disabled" {
  const cards = columns[column]!;
  const c = COLUMNS.indexOf(column);
  if (direction === "up" && index === 0) return "hidden";
  if (direction === "down" && index === cards.length - 1) return "hidden";
  if (direction === "left" && c === 0) return "hidden";
  if (direction === "right" && c === COLUMNS.length - 1) return "hidden";
  return moveTarget(columns, card.id, direction) ? "enabled" : "disabled";
}

export function BoardPage() {
  const [state, send] = useMachine(boardMachine);
  const { context } = state;
  const columns = shownColumns(context.base, context.ops);
  const selectedAt = context.selectedId !== null ? locate(columns, context.selectedId) : null;
  const selected = selectedAt ? columns[selectedAt.column]![selectedAt.index] : null;
  const items = context.checklist && context.selectedId !== null ? shownItems(context.checklist.items, context.selectedId, context.ops) : null;
  const doingFull = (columns.doing?.length ?? 0) >= WIP_LIMIT;

  return (
    <section className="board-page">
      {context.moveError !== null && <p className="error" role="alert" data-testid="move-error">move error: {context.moveError}</p>}
      {context.archiveError !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {context.archiveError}</p>}
      <div className="board">
        <div className="columns">
          {COLUMNS.map(column => {
            const cards = columns[column];
            const failed = state.matches({ [column]: "failed" });
            return (
              <div key={column} className="column" data-testid={`col-${column}`}>
                <h2 data-testid={`head-${column}`}>
                  {COLUMN_NAMES[column]}
                  {cards ? ` (${cards.length})` : ""}
                </h2>
                {column === "doing" && doingFull && <p className="hint">limit of {WIP_LIMIT} reached</p>}
                {!cards && !failed && <p>loading</p>}
                {!cards && failed && (
                  <p className="error">
                    <span>error: {context.columnErrors[column]}</span>{" "}
                    <button data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>retry</button>
                  </p>
                )}
                {cards && (
                  <ul className="list">
                    {cards.map((card, index) => (
                      <li key={card.adding ? `new${card.id}` : card.id} className={card.id === context.selectedId ? "row selected" : "row"}>
                        {card.adding ? (
                          <span data-testid="card" className="card pending">{card.title} (adding…)</span>
                        ) : (
                          <>
                            <span
                              data-testid="card"
                              className="card"
                              role="button"
                              tabIndex={0}
                              onClick={() => send({ type: "select", id: card.id })}
                              onKeyDown={e => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  send({ type: "select", id: card.id });
                                }
                              }}
                            >
                              #{card.id} {card.title} · {card.done}/{card.total}
                            </span>
                            {DIRECTIONS.map(direction => {
                              const b = buttonState(columns, column, index, card, direction);
                              if (b === "hidden") return null;
                              return (
                                <button
                                  key={direction}
                                  data-testid={direction}
                                  disabled={b === "disabled"}
                                  onClick={() => send({ type: "move", id: card.id, direction })}
                                >
                                  {direction}
                                </button>
                              );
                            })}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {column === "todo" && (
                  <form
                    className="add"
                    onSubmit={e => {
                      e.preventDefault();
                      send({ type: "card.add" });
                    }}
                  >
                    <input
                      data-testid="new-card"
                      aria-label="New card title"
                      value={context.newCard}
                      onChange={e => send({ type: "newCard.change", value: e.target.value })}
                    />
                    <button data-testid="add-card" type="submit" disabled={!cards}>add-card</button>
                    {context.addError !== null && <p className="error" role="alert" data-testid="add-error">add error: {context.addError}</p>}
                  </form>
                )}
              </div>
            );
          })}
        </div>
        <aside className="detail" data-testid="detail">
          {!selected || !selectedAt ? (
            <p>select a card</p>
          ) : (
            <>
              <h2>#{selected.id} {selected.title}</h2>
              <p>in {COLUMN_NAMES[selectedAt.column]}</p>
              <form
                className="add"
                onSubmit={e => {
                  e.preventDefault();
                  send({ type: "rename" });
                }}
              >
                <input
                  data-testid="title-input"
                  aria-label="New title"
                  value={context.titleDraft}
                  onChange={e => send({ type: "title.change", value: e.target.value })}
                />
                <button data-testid="rename" type="submit">rename</button>
              </form>
              {context.renameError && context.renameError.cardId === selected.id && (
                <p className="error" role="alert">rename error: {context.renameError.message}</p>
              )}
              <button data-testid="archive" onClick={() => send({ type: "archive" })}>archive</button>
              <div data-testid="checklist" className="checklist">
                {state.matches({ detail: { selected: "loading" } }) && <p>loading checklist</p>}
                {state.matches({ detail: { selected: "failed" } }) && (
                  <p className="error">
                    <span>checklist error: {context.checklistError}</span>{" "}
                    <button data-testid="retry-checklist" onClick={() => send({ type: "checklist.retry" })}>retry</button>
                  </p>
                )}
                {items && (
                  <>
                    <ul className="list">
                      {items.map(item => (
                        <li key={item.adding ? `new${item.id}` : item.id} className="row">
                          <span data-testid="item">
                            [{item.done ? "x" : " "}] {item.text}
                            {item.adding ? " (adding…)" : ""}
                          </span>
                          {!item.adding && (
                            <button data-testid="toggle" onClick={() => send({ type: "toggle", itemId: item.id })}>toggle</button>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p data-testid="progress">
                      {items.filter(i => i.done).length}/{items.length} done
                    </p>
                  </>
                )}
              </div>
              <form
                className="add"
                onSubmit={e => {
                  e.preventDefault();
                  send({ type: "item.add" });
                }}
              >
                <input
                  data-testid="item-input"
                  aria-label="New checklist item"
                  value={context.itemDraft}
                  onChange={e => send({ type: "item.change", value: e.target.value })}
                />
                <button data-testid="add-item" type="submit">add-item</button>
              </form>
              {context.itemError && context.itemError.cardId === selected.id && (
                <p className="error" role="alert">item error: {context.itemError.message}</p>
              )}
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
