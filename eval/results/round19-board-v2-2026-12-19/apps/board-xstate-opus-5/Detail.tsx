import { useSelector } from "@xstate/react";
import { useState } from "react";
import type { Card, Column } from "./api.js";
import type { BoardRef } from "./machines/board";
import type { ChecklistRef } from "./machines/checklist";
import { COLUMN_NAMES, deriveChecklist, type Op } from "./model";

type DetailProps = {
  actor: BoardRef;
  card: Card | null;
  column: Column | null;
  checklist: ChecklistRef | null;
  ops: Op[];
  renameError: string | null;
  itemError: string | null;
};

export function Detail({ actor, card, column, checklist, ops, renameError, itemError }: DetailProps) {
  const [title, setTitle] = useState("");
  if (!card || !column) {
    return (
      <aside className="detail" data-testid="detail">
        <p className="muted">select a card</p>
      </aside>
    );
  }
  return (
    <aside className="detail" data-testid="detail">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p className="muted">in {COLUMN_NAMES[column]}</p>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          if (title.trim()) actor.send({ type: "rename", title });
        }}
      >
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}
      <button type="button" className="danger" data-testid="archive" onClick={() => actor.send({ type: "archive" })}>archive</button>
      {checklist && <Checklist actor={actor} cardId={card.id} checklist={checklist} ops={ops} itemError={itemError} />}
    </aside>
  );
}

type ChecklistProps = { actor: BoardRef; cardId: number; checklist: ChecklistRef; ops: Op[]; itemError: string | null };

function Checklist({ actor, cardId, checklist, ops, itemError }: ChecklistProps) {
  const snapshot = useSelector(checklist, s => s);
  const [text, setText] = useState("");
  const view = deriveChecklist(cardId, snapshot.context, ops);
  const ready = snapshot.matches("ready");
  const doneCount = view.items.filter(i => i.done).length;
  return (
    <>
      <div className="checklist" data-testid="checklist">
        <h3>Checklist</h3>
        {snapshot.matches("loading") && <p className="muted">loading checklist</p>}
        {snapshot.matches("failed") && (
          <p className="error">
            checklist error: {snapshot.context.error}{" "}
            <button type="button" data-testid="retry-checklist" onClick={() => actor.send({ type: "retryChecklist" })}>retry</button>
          </p>
        )}
        {ready && (
          <>
            <ul className="rows">
              {view.items.map(item => (
                <li key={item.id}>
                  <span data-testid="item">{`${item.done ? "[x]" : "[ ]"} ${item.text}`}</span>
                  <button type="button" data-testid="toggle" onClick={() => actor.send({ type: "toggle", itemId: item.id })}>toggle</button>
                </li>
              ))}
              {view.adding.map(a => (
                <li key={`adding-${a.opId}`} className="adding">
                  <span data-testid="item">{`[ ] ${a.label} (adding…)`}</span>
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${view.items.length + view.adding.length} done`}</p>
          </>
        )}
      </div>
      {itemError !== null && <p className="error" role="alert">item error: {itemError}</p>}
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          if (!text.trim() || !ready) return;
          actor.send({ type: "addItem", text });
          setText("");
        }}
      >
        <input data-testid="item-input" aria-label="New item" placeholder="New item" value={text} onChange={e => setText(e.target.value)} />
        <button type="submit" data-testid="add-item" disabled={!ready}>add item</button>
      </form>
    </>
  );
}
