import { useMachine } from "@xstate/react";
import { setup, type EventFrom, type SnapshotFrom } from "xstate";
import type { Column } from "./api";
import { archiveMachine, archiveView } from "./archiveMachine";
import { boardMachine } from "./boardMachine";
import { COLUMN_NAMES, COLUMNS, WIP_LIMIT, boardView, checklistView, findCard, type Direction, type ViewCard } from "./boardModel";

const appMachine = setup({
  types: { events: {} as { type: "open.board" } | { type: "open.archive" } },
}).createMachine({
  id: "app",
  initial: "board",
  states: {
    board: { on: { "open.archive": "archive" } },
    archive: { on: { "open.board": "board" } },
  },
});

export default function App() {
  const [state, send] = useMachine(appMachine);
  return (
    <div className="app">
      <nav>
        <button data-testid="tab-board" aria-pressed={state.matches("board")} onClick={() => send({ type: "open.board" })}>
          Board
        </button>
        <button data-testid="tab-archive" aria-pressed={state.matches("archive")} onClick={() => send({ type: "open.archive" })}>
          Archive
        </button>
      </nav>
      {state.matches("board") ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

const cardText = (c: ViewCard) => (c.id === null ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`);

function BoardPage() {
  const [state, send] = useMachine(boardMachine);
  const ctx = state.context;
  const view = boardView(ctx.cards, ctx.ops, ctx.lists);
  const ready: Record<Column, boolean> = {
    todo: state.value.todo === "ready",
    doing: state.value.doing === "ready",
    done: state.value.done === "ready",
  };
  const doingFull = view.doing.length >= WIP_LIMIT;
  const selected = ctx.selected === null ? null : findCard(view, ctx.selected);

  return (
    <main>
      {ctx.moveError !== null && <p data-testid="move-error" role="alert">move error: {ctx.moveError}</p>}
      {ctx.archiveError !== null && <p data-testid="archive-error" role="alert">archive error: {ctx.archiveError}</p>}
      <div className="columns" style={{ display: "flex", gap: "1rem" }}>
        {COLUMNS.map((column, ci) => {
          const cards = view[column];
          return (
            <section key={column} data-testid={`col-${column}`}>
              <h2 data-testid={`head-${column}`}>
                {ready[column] ? `${COLUMN_NAMES[column]} (${cards.length})` : COLUMN_NAMES[column]}
              </h2>
              {state.value[column] === "loading" && <p>loading</p>}
              {state.value[column] === "failed" && (
                <p>
                  error: {ctx.columnErrors[column]}{" "}
                  <button data-testid={`retry-${column}`} onClick={() => send({ type: `retry.${column}` })}>
                    retry
                  </button>
                </p>
              )}
              {ready[column] && (
                <ul>
                  {cards.map((card, i) => {
                    const id = card.id;
                    const moveBtn = (dir: Direction, show: boolean, disabled = false) =>
                      show && id !== null ? (
                        <button data-testid={dir} disabled={disabled} onClick={() => send({ type: "move", id, dir })}>
                          {dir}
                        </button>
                      ) : null;
                    return (
                      <li key={card.key}>
                        {id === null ? (
                          <span data-testid="card">{cardText(card)}</span>
                        ) : (
                          <button
                            type="button"
                            data-testid="card"
                            className="card"
                            aria-pressed={id === ctx.selected}
                            style={{ fontWeight: id === ctx.selected ? "bold" : undefined }}
                            onClick={() => send({ type: "select", id })}
                          >
                            {cardText(card)}
                          </button>
                        )}{" "}
                        {moveBtn("left", ci > 0, column === "done" && doingFull)}
                        {moveBtn("right", ci < COLUMNS.length - 1, column === "todo" && doingFull)}
                        {moveBtn("up", i > 0)}
                        {moveBtn("down", i < cards.length - 1)}
                      </li>
                    );
                  })}
                </ul>
              )}
              {column === "todo" && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    send({ type: "addCard" });
                  }}
                >
                  <input
                    data-testid="new-card"
                    value={ctx.newCard}
                    placeholder="New card"
                    onChange={e => send({ type: "newCard.change", value: e.target.value })}
                  />
                  <button data-testid="add-card" type="submit">
                    add
                  </button>
                  {ctx.addError !== null && <p data-testid="add-error" role="alert">add error: {ctx.addError}</p>}
                </form>
              )}
            </section>
          );
        })}
      </div>
      <aside data-testid="detail">
        {selected === null || selected.card.id === null ? (
          <p>select a card</p>
        ) : (
          <Detail
            id={selected.card.id}
            title={selected.card.title}
            column={selected.column}
            state={state}
            send={send}
          />
        )}
      </aside>
    </main>
  );
}

type BoardSnapshot = SnapshotFrom<typeof boardMachine>;
type BoardSend = (event: EventFrom<typeof boardMachine>) => void;

function Detail({ id, title, column, state, send }: { id: number; title: string; column: Column; state: BoardSnapshot; send: BoardSend }) {
  const ctx = state.context;
  const renameError = ctx.renameError?.cardId === id ? ctx.renameError.message : null;
  const itemError = ctx.itemError?.cardId === id ? ctx.itemError.message : null;
  const loaded = state.matches({ detail: { selected: "ready" } });
  const items = loaded ? checklistView(ctx.lists[id] ?? [], ctx.ops, id) : [];
  const done = items.filter(i => i.done).length;
  return (
    <div>
      <h2>
        #{id} {title}
      </h2>
      <p>in {COLUMN_NAMES[column]}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          value={ctx.titleInput}
          placeholder="New title"
          onChange={e => send({ type: "title.change", value: e.target.value })}
        />
        <button data-testid="rename" type="submit">
          rename
        </button>
      </form>
      {renameError !== null && <p role="alert">rename error: {renameError}</p>}
      <button data-testid="archive" onClick={() => send({ type: "archive" })}>
        archive
      </button>
      <div data-testid="checklist">
        {state.matches({ detail: { selected: "loading" } }) && <p>loading checklist</p>}
        {state.matches({ detail: { selected: "failed" } }) && <p>checklist error: {ctx.checklistError}</p>}
        {loaded && (
          <>
            <ul>
              {items.map(item => {
                const itemId = item.id;
                return (
                  <li key={item.key}>
                    <span data-testid="item">
                      {item.done ? "[x]" : "[ ]"} {item.text}
                      {itemId === null ? " (adding…)" : ""}
                    </span>{" "}
                    {itemId !== null && (
                      <button data-testid="toggle" onClick={() => send({ type: "toggle", itemId })}>
                        toggle
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">
              {done}/{items.length} done
            </p>
          </>
        )}
      </div>
      {itemError !== null && <p role="alert">item error: {itemError}</p>}
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "addItem" });
        }}
      >
        <input
          data-testid="item-input"
          value={ctx.itemInput}
          placeholder="New item"
          onChange={e => send({ type: "item.change", value: e.target.value })}
        />
        <button data-testid="add-item" type="submit">
          add item
        </button>
      </form>
    </div>
  );
}

function ArchivePage() {
  const [state, send] = useMachine(archiveMachine);
  const ctx = state.context;
  return (
    <main>
      <div data-testid="archived">
        {state.matches("loading") && <p>loading archive</p>}
        {state.matches("failed") && (
          <p>
            archive error: {ctx.error}{" "}
            <button data-testid="retry-archive" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </p>
        )}
        {state.matches("ready") && (
          <ul>
            {archiveView(ctx).map(card => (
              <li key={card.id}>
                <span data-testid="archived-card">
                  #{card.id} {card.title}
                </span>{" "}
                <button data-testid="restore" onClick={() => send({ type: "restore", id: card.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {ctx.restoreError !== null && <p data-testid="restore-error" role="alert">restore error: {ctx.restoreError}</p>}
    </main>
  );
}
