import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import { boardMachine, hasSomewhereToGo, planMove, shown, type BoardContext, type BoardEvent, type Direction } from "./boardMachine";
import { COLUMNS, COLUMN_NAMES, findCard, shownChecklist, type ShownCard } from "./model";

type Send = (event: BoardEvent) => void;

const DIRECTIONS: Direction[] = ["left", "right", "up", "down"];

export function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const ctx = snapshot.context;
  const board = shown(ctx);

  return (
    <main className="board-page">
      <section>
        {ctx.moveError && <p className="error" role="alert" data-testid="move-error">{ctx.moveError}</p>}
        {ctx.archiveError && <p className="error" role="alert" data-testid="archive-error">{ctx.archiveError}</p>}
        <div className="columns">
          {COLUMNS.map(column => (
            <ColumnView key={column} column={column} cards={board[column]} ctx={ctx} send={send} />
          ))}
        </div>
      </section>
      <Detail ctx={ctx} board={board} loading={snapshot.matches({ selected: "loading" })} failed={snapshot.matches({ selected: "failed" })} send={send} />
    </main>
  );
}

function ColumnView({ column, cards, ctx, send }: { column: Column; cards: ShownCard[]; ctx: BoardContext; send: Send }) {
  const status = ctx.columns[column];
  const name = COLUMN_NAMES[column];
  return (
    <div className="column" data-testid={`col-${column}`}>
      <h3 data-testid={`head-${column}`}>{status.status === "ready" ? `${name} (${cards.length})` : name}</h3>
      {status.status === "loading" && <p>loading</p>}
      {status.status === "failed" && (
        <p className="error" role="alert">
          error: {status.message}{" "}
          <button data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>retry</button>
        </p>
      )}
      {status.status === "ready" && (
        <ul className="cards">
          {cards.map(s =>
            s.kind === "adding" ? (
              <li key={s.key} className="card-row pending">
                <span className="card" data-testid="card">{s.title} (adding…)</span>
              </li>
            ) : (
              <li key={s.key} className={`card-row${ctx.selectedId === s.card.id ? " selected" : ""}`}>
                <span
                  className="card"
                  data-testid="card"
                  role="button"
                  tabIndex={0}
                  onClick={() => send({ type: "select", id: s.card.id })}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); send({ type: "select", id: s.card.id }); } }}
                >
                  #{s.card.id} {s.card.title} · {s.card.done}/{s.card.total}
                </span>
                <span className="moves">
                  {DIRECTIONS.filter(dir => hasSomewhereToGo(ctx, s.card.id, dir)).map(dir => (
                    <button
                      key={dir}
                      data-testid={dir}
                      aria-label={`move #${s.card.id} ${dir}`}
                      title={dir}
                      disabled={planMove(ctx, s.card.id, dir) === null}
                      onClick={() => send({ type: "move", id: s.card.id, dir })}
                    >
                      {dir}
                    </button>
                  ))}
                </span>
              </li>
            ),
          )}
        </ul>
      )}
      {column === "todo" && (
        <form
          className="row"
          onSubmit={e => { e.preventDefault(); send({ type: "newCard.submit" }); }}
        >
          <input
            data-testid="new-card"
            aria-label="new card title"
            placeholder="New card"
            value={ctx.newCardDraft}
            onChange={e => send({ type: "newCard.change", value: e.target.value })}
          />
          <button data-testid="add-card" type="submit" disabled={status.status !== "ready"}>add</button>
        </form>
      )}
      {column === "todo" && ctx.addError && <p className="error" role="alert" data-testid="add-error">{ctx.addError}</p>}
    </div>
  );
}

function Detail({ ctx, board, loading, failed, send }: {
  ctx: BoardContext; board: ReturnType<typeof shown>; loading: boolean; failed: boolean; send: Send;
}) {
  const at = ctx.selectedId === null ? undefined : findCard(board, ctx.selectedId);
  if (!at) {
    return <aside className="detail" data-testid="detail"><p>select a card</p></aside>;
  }
  const { card, column } = at;
  const renameError = ctx.renameError?.cardId === card.id ? ctx.renameError.message : null;
  const itemError = ctx.itemError?.cardId === card.id ? ctx.itemError.message : null;
  const items = ctx.checklist && ctx.checklist.cardId === card.id ? shownChecklist(card.id, ctx.checklist.items, ctx.ops) : [];
  const done = items.filter(i => i.kind === "item" && i.item.done).length;
  const ready = !loading && !failed && ctx.checklist?.cardId === card.id;

  return (
    <aside className="detail" data-testid="detail">
      <h3>#{card.id} {card.title}</h3>
      <p>in {COLUMN_NAMES[column]}</p>
      <form className="row" onSubmit={e => { e.preventDefault(); send({ type: "rename" }); }}>
        <input
          data-testid="title-input"
          aria-label="new title"
          placeholder="New title"
          value={ctx.titleDraft}
          onChange={e => send({ type: "title.change", value: e.target.value })}
        />
        <button data-testid="rename" type="submit">rename</button>
      </form>
      {renameError && <p className="error" role="alert">{renameError}</p>}
      <button data-testid="archive" onClick={() => send({ type: "archive" })}>archive</button>

      <h4>Checklist</h4>
      <div data-testid="checklist">
        {loading && <p>loading checklist</p>}
        {failed && (
          <p className="error" role="alert">
            checklist error: {ctx.checklistError}{" "}
            <button data-testid="retry-checklist" onClick={() => send({ type: "checklist.retry" })}>retry</button>
          </p>
        )}
        {ready && (
          <>
            <ul className="items">
              {items.map(s =>
                s.kind === "adding" ? (
                  <li key={s.key} className="row"><span data-testid="item">[ ] {s.text} (adding…)</span></li>
                ) : (
                  <li key={s.key} className="row">
                    <span data-testid="item">{s.item.done ? "[x]" : "[ ]"} {s.item.text}</span>
                    <button data-testid="toggle" onClick={() => send({ type: "toggle", itemId: s.item.id })}>toggle</button>
                  </li>
                ),
              )}
            </ul>
            <p data-testid="progress">{done}/{items.length} done</p>
            <form className="row" onSubmit={e => { e.preventDefault(); send({ type: "item.submit" }); }}>
              <input
                data-testid="item-input"
                aria-label="new item"
                placeholder="New item"
                value={ctx.itemDraft}
                onChange={e => send({ type: "item.change", value: e.target.value })}
              />
              <button data-testid="add-item" type="submit">add item</button>
            </form>
          </>
        )}
      </div>
      {itemError && <p className="error" role="alert">{itemError}</p>}
    </aside>
  );
}
