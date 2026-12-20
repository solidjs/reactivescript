import { useMemo, useState, type FormEvent } from "react";
import { useMachine } from "@xstate/react";
import {
  boardMachine,
  findCard,
  viewBoard,
  viewItems,
  type BoardCard,
  type BoardContext,
  type BoardEvent,
  type ItemView,
} from "./board";
import { COLUMNS, COLUMN_NAME, WIP_LIMIT, type Column } from "./requests";

type Send = (event: BoardEvent) => void;
type Dir = "left" | "right" | "up" | "down";
interface MoveTarget {
  dir: Dir;
  to: Column;
  index: number;
  disabled: boolean;
}

/** The move buttons a card shows. Buttons with nowhere to go are left out; blocked ones are disabled. */
function moveTargets(column: Column, index: number, ctx: BoardContext, board: Record<Column, BoardCard[]>, doingFull: boolean) {
  const targets: MoveTarget[] = [];
  const at = COLUMNS.indexOf(column);
  const blocked = (to: Column) => ctx.columns[to].state !== "ready" || (to === "doing" && doingFull);
  const prev = COLUMNS[at - 1];
  const next = COLUMNS[at + 1];
  if (prev) targets.push({ dir: "left", to: prev, index: board[prev].length, disabled: blocked(prev) });
  if (next) targets.push({ dir: "right", to: next, index: board[next].length, disabled: blocked(next) });
  if (index > 0) targets.push({ dir: "up", to: column, index: index - 1, disabled: false });
  if (index < board[column].length - 1) targets.push({ dir: "down", to: column, index: index + 1, disabled: false });
  return targets;
}

export function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const ctx = snapshot.context;
  const board = useMemo(() => viewBoard(ctx), [ctx]);
  const doingFull = board.doing.length >= WIP_LIMIT;
  return (
    <div className="board-page">
      {ctx.errors.move !== null && (
        <p className="error" data-testid="move-error">{`move error: ${ctx.errors.move}`}</p>
      )}
      {ctx.errors.archive !== null && (
        <p className="error" data-testid="archive-error">{`archive error: ${ctx.errors.archive}`}</p>
      )}
      <div className="board-layout">
        <div className="columns">
          {COLUMNS.map((column) => (
            <ColumnView key={column} column={column} ctx={ctx} board={board} doingFull={doingFull} send={send} />
          ))}
        </div>
        <Detail ctx={ctx} board={board} send={send} />
      </div>
    </div>
  );
}

function ColumnView({
  column,
  ctx,
  board,
  doingFull,
  send,
}: {
  column: Column;
  ctx: BoardContext;
  board: Record<Column, BoardCard[]>;
  doingFull: boolean;
  send: Send;
}) {
  const state = ctx.columns[column];
  const cards = board[column];
  const heading = state.state === "ready" ? `${COLUMN_NAME[column]} (${cards.length})` : COLUMN_NAME[column];
  return (
    <section className="column" data-testid={`col-${column}`}>
      <h2 data-testid={`head-${column}`}>{heading}</h2>
      {state.state === "loading" && <p className="muted">loading</p>}
      {state.state === "failed" && (
        <>
          <p className="error">{`error: ${state.message}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>
            retry
          </button>
        </>
      )}
      {state.state === "ready" && (
        <ul className="cards">
          {cards.map((card, index) =>
            card.id === null ? (
              <li key={card.key} className="card-row">
                <div className="card pending" data-testid="card">{`${card.title} (adding…)`}</div>
              </li>
            ) : (
              <CardItem
                key={card.key}
                card={card}
                selected={ctx.selectedId === card.id}
                targets={moveTargets(column, index, ctx, board, doingFull)}
                send={send}
              />
            ),
          )}
        </ul>
      )}
      {column === "todo" && <AddCardForm ready={state.state === "ready"} error={ctx.errors.add} send={send} />}
    </section>
  );
}

function CardItem({
  card,
  selected,
  targets,
  send,
}: {
  card: BoardCard;
  selected: boolean;
  targets: MoveTarget[];
  send: Send;
}) {
  const id = card.id;
  if (id === null) return null;
  return (
    <li className="card-row">
      <button
        type="button"
        className="card"
        data-testid="card"
        aria-pressed={selected}
        onClick={() => send({ type: "select", cardId: id })}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      <div className="moves">
        {targets.map((t) => (
          <button
            key={t.dir}
            type="button"
            data-testid={t.dir}
            disabled={t.disabled}
            onClick={() => send({ type: "move", cardId: id, to: t.to, index: t.index })}
          >
            {t.dir}
          </button>
        ))}
      </div>
    </li>
  );
}

function AddCardForm({ ready, error, send }: { ready: boolean; error: string | null; send: Send }) {
  const [draft, setDraft] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.trim();
    if (!title || !ready) return;
    send({ type: "add", title });
    setDraft("");
  }
  return (
    <form className="add-form" onSubmit={submit}>
      <input
        data-testid="new-card"
        aria-label="New card title"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={!ready}>
        add card
      </button>
      {error !== null && <p className="error" data-testid="add-error">{`add error: ${error}`}</p>}
    </form>
  );
}

function Detail({ ctx, board, send }: { ctx: BoardContext; board: Record<Column, BoardCard[]>; send: Send }) {
  const selectedId = ctx.selectedId;
  const found = selectedId === null ? null : findCard(board, selectedId);
  return (
    <section className="detail" data-testid="detail">
      {selectedId === null || found === null ? (
        <p className="muted">select a card</p>
      ) : (
        <CardDetail key={selectedId} cardId={selectedId} card={found.card} column={found.column} ctx={ctx} send={send} />
      )}
    </section>
  );
}

function CardDetail({
  cardId,
  card,
  column,
  ctx,
  send,
}: {
  cardId: number;
  card: BoardCard;
  column: Column;
  ctx: BoardContext;
  send: Send;
}) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const checklist = ctx.checklists[cardId];
  const ready = checklist !== undefined && checklist.status === "ready";
  const items = viewItems(ctx, cardId);

  function renameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = title.trim();
    if (!next) return;
    send({ type: "rename", cardId, title: next });
  }

  function addItemSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = text.trim();
    if (!next || !ready) return;
    send({ type: "addItem", cardId, text: next });
    setText("");
  }

  return (
    <>
      <h2>{`#${cardId} ${card.title}`}</h2>
      <p className="muted">{`in ${COLUMN_NAME[column]}`}</p>

      <form className="inline-form" onSubmit={renameSubmit}>
        <input
          data-testid="title-input"
          aria-label="Card title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {ctx.errors.rename !== null && (
        <p className="error" data-testid="rename-error">{`rename error: ${ctx.errors.rename}`}</p>
      )}

      <button type="button" className="danger" data-testid="archive" onClick={() => send({ type: "archive", cardId })}>
        archive
      </button>

      <h3>Checklist</h3>
      <div data-testid="checklist">
        {checklist === undefined || checklist.status === "loading" ? (
          "loading checklist"
        ) : checklist.status === "error" ? (
          `checklist error: ${checklist.message}`
        ) : (
          <ul className="items">
            {items.map((item) => (
              <ItemRow key={item.key} cardId={cardId} item={item} send={send} />
            ))}
          </ul>
        )}
      </div>
      {ready && <p data-testid="progress">{`${items.filter((i) => i.done).length}/${items.length} done`}</p>}
      {ctx.errors.item !== null && <p className="error" data-testid="item-error">{`item error: ${ctx.errors.item}`}</p>}

      <form className="inline-form" onSubmit={addItemSubmit}>
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          value={text}
          disabled={!ready}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={!ready}>
          add item
        </button>
      </form>
    </>
  );
}

function ItemRow({ cardId, item, send }: { cardId: number; item: ItemView; send: Send }) {
  const itemId = item.id;
  return (
    <li className="item-row">
      <span data-testid="item">{`${item.done ? "[x]" : "[ ]"} ${item.text}${itemId === null ? " (adding…)" : ""}`}</span>
      {itemId !== null && (
        <button
          type="button"
          data-testid="toggle"
          onClick={() => send({ type: "toggle", cardId, itemId, done: !item.done })}
        >
          toggle
        </button>
      )}
    </li>
  );
}
