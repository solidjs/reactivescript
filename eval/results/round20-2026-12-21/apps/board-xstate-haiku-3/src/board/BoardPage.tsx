import { useMemo, useState, type FormEvent } from "react";
import { useMachine } from "@xstate/react";
import type { BoardEvent } from "./boardMachine";
import { boardMachine } from "./boardMachine";
import {
  COLUMNS,
  COLUMN_NAME,
  DIRS,
  moveOption,
  showCards,
  showItems,
  type BoardContext,
  type Column,
  type Shown,
  type ShownCard,
  type ShownItem,
} from "./model";

type Send = (event: BoardEvent) => void;

export default function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx = snap.context;
  const shown = useMemo(() => showCards(ctx), [ctx]);
  return (
    <section data-testid="board-page" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 700px", minWidth: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
          {COLUMNS.map(col => (
            <ColumnView key={col} col={col} ctx={ctx} shown={shown} send={send} />
          ))}
        </div>
        {ctx.errors.move && <p data-testid="move-error" role="alert">{ctx.errors.move}</p>}
        {ctx.errors.archive && <p data-testid="archive-error" role="alert">{ctx.errors.archive}</p>}
      </div>
      <aside style={{ flex: "0 1 300px", minWidth: 240 }}>
        <Detail key={ctx.selectSeq} ctx={ctx} shown={shown} send={send} />
      </aside>
    </section>
  );
}

function ColumnView({ col, ctx, shown, send }: { col: Column; ctx: BoardContext; shown: Shown; send: Send }) {
  const state = ctx.columns[col];
  const cards = shown[col];
  return (
    <section data-testid={`col-${col}`} style={{ flex: "1 1 230px", minWidth: 230 }}>
      <h2 data-testid={`head-${col}`} style={{ fontSize: "1.1rem" }}>
        {state.status === "loaded" ? `${COLUMN_NAME[col]} (${cards.length})` : COLUMN_NAME[col]}
      </h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "failed" && (
        <div>
          <p>{`error: ${state.error ?? ""}`}</p>
          <button data-testid={`retry-${col}`} onClick={() => send({ type: "retry", column: col })}>
            retry
          </button>
        </div>
      )}
      {state.status === "loaded" && (
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {cards.map(card => (
            <CardRow key={card.key} card={card} ctx={ctx} shown={shown} send={send} />
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard enabled={state.status === "loaded"} send={send} />}
      {col === "todo" && ctx.errors.add && <p data-testid="add-error" role="alert">{ctx.errors.add}</p>}
    </section>
  );
}

/** Every row item shares one height and top, so a card and its buttons sit on one line. */
const ROW_HEIGHT = 30;

function CardRow({ card, ctx, shown, send }: { card: ShownCard; ctx: BoardContext; shown: Shown; send: Send }) {
  const cardId = card.id;
  const label = cardId === null ? `${card.title} (adding…)` : `#${cardId} ${card.title} · ${card.done}/${card.total}`;
  return (
    <li style={{ display: "flex", alignItems: "stretch", gap: 4, listStyle: "none", margin: "6px 0" }}>
      <button
        type="button"
        data-testid="card"
        disabled={cardId === null}
        onClick={() => cardId !== null && send({ type: "select", cardId })}
        style={{ flex: "1 1 0", minWidth: 0, height: ROW_HEIGHT, padding: "0 6px", textAlign: "left", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", font: "inherit", color: "inherit", background: "#fff", border: "1px solid #ccc", borderRadius: 4, cursor: "pointer" }}
      >
        {label}
      </button>
      {cardId !== null &&
        DIRS.map(dir => {
          const option = moveOption(ctx, shown, cardId, dir);
          if (!option) return null;
          return (
            <button key={dir} type="button" data-testid={dir} disabled={!option.enabled} onClick={() => send({ type: "move", cardId, dir })} style={{ height: ROW_HEIGHT, padding: "0 6px", flex: "0 0 auto" }}>
              {dir}
            </button>
          );
        })}
    </li>
  );
}

function AddCard({ enabled, send }: { enabled: boolean; send: Send }) {
  const [draft, setDraft] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const title = draft.trim();
    if (!enabled || title === "") return;
    send({ type: "add", title });
    setDraft("");
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 6, marginTop: 8 }}>
      <input
        data-testid="new-card"
        aria-label="New card title"
        value={draft}
        disabled={!enabled}
        onChange={e => setDraft(e.target.value)}
      />
      <button type="submit" data-testid="add-card" disabled={!enabled}>
        add
      </button>
    </form>
  );
}

function Detail({ ctx, shown, send }: { ctx: BoardContext; shown: Shown; send: Send }) {
  const cardId = ctx.selectedId;
  const card = cardId === null ? undefined : COLUMNS.flatMap(c => shown[c]).find(c => c.id === cardId);
  if (cardId === null || !card) {
    return (
      <section data-testid="detail">
        <p>select a card</p>
      </section>
    );
  }
  const checklist = ctx.checklists[cardId];
  const items = checklist?.status === "loaded" ? showItems(ctx, cardId) : null;
  const loaded = items !== null;
  return (
    <section data-testid="detail">
      <h2 style={{ fontSize: "1.1rem" }}>{`#${cardId} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAME[card.column]}`}</p>
      <RenameForm send={send} />
      <div style={{ margin: "8px 0" }}>
        <button data-testid="archive" onClick={() => send({ type: "archive" })}>
          archive
        </button>
      </div>
      {ctx.errors.rename && <p role="alert">{ctx.errors.rename}</p>}
      <div data-testid="checklist">
        {checklist?.status === "loading" && "loading checklist"}
        {checklist?.status === "failed" && `checklist error: ${checklist.error ?? ""}`}
        {items?.map(item => <ItemRow key={item.key} item={item} send={send} />)}
      </div>
      {items && <p data-testid="progress">{`${items.filter(i => i.done).length}/${items.length} done`}</p>}
      {ctx.errors.item && <p role="alert">{ctx.errors.item}</p>}
      <ItemForm enabled={loaded} send={send} />
    </section>
  );
}

function RenameForm({ send }: { send: Send }) {
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (t !== "") send({ type: "rename", title: t });
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 6 }}>
      <input data-testid="title-input" aria-label="Card title" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="rename">
        rename
      </button>
    </form>
  );
}

function ItemRow({ item, send }: { item: ShownItem; send: Send }) {
  const itemId = item.id;
  return (
    <div style={{ display: "flex", alignItems: "stretch", gap: 4, margin: "4px 0" }}>
      <span data-testid="item" style={{ flex: "1 1 auto", minWidth: 0, height: ROW_HEIGHT, display: "flex", alignItems: "center" }}>
        {`[${item.done ? "x" : " "}] ${item.text}${itemId === null ? " (adding…)" : ""}`}
      </span>
      {itemId !== null && (
        <button type="button" data-testid="toggle" onClick={() => send({ type: "toggleItem", itemId })} style={{ height: ROW_HEIGHT, padding: "0 6px" }}>
          toggle
        </button>
      )}
    </div>
  );
}

function ItemForm({ enabled, send }: { enabled: boolean; send: Send }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!enabled || t === "") return;
    send({ type: "addItem", text: t });
    setText("");
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 6, marginTop: 8 }}>
      <input data-testid="item-input" aria-label="New checklist item" value={text} disabled={!enabled} onChange={e => setText(e.target.value)} />
      <button type="submit" data-testid="add-item" disabled={!enabled}>
        add
      </button>
    </form>
  );
}
