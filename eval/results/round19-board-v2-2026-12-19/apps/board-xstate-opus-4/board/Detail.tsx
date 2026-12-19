import { useState } from "react";
import { COLUMN_NAMES, type BoardCard, type BoardItem, type Column } from "./model";
import type { BoardEvent } from "./machine";

type Props = {
  card: BoardCard;
  id: number;
  column: Column;
  items: BoardItem[];
  checklistState: "loading" | "failed" | "ready";
  checklistError: string | null;
  renameError: string | null;
  itemError: string | null;
  send: (event: BoardEvent) => void;
};

/** The selected card. Mounted afresh for each selection, so its inputs start empty. */
export function Detail({ card, id, column, items, checklistState, checklistError, renameError, itemError, send }: Props) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");

  const rename = () => {
    if (!title.trim()) return;
    send({ type: "rename", title });
    setTitle("");
  };
  const addItem = () => {
    if (!itemText.trim() || checklistState !== "ready") return;
    send({ type: "addItem", text: itemText });
    setItemText("");
  };
  const done = items.filter(i => i.done).length;

  return (
    <div className="detail-body">
      <h2>
        #{id} {card.title}
      </h2>
      <p className="muted">in {COLUMN_NAMES[column]}</p>

      <form
        className="row"
        onSubmit={e => {
          e.preventDefault();
          rename();
        }}
      >
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">
          Rename
        </button>
        <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
          Archive
        </button>
      </form>
      {renameError !== null && <p className="error" role="alert" data-testid="rename-error">rename error: {renameError}</p>}

      <div className="checklist" data-testid="checklist">
        {checklistState === "loading" && <p className="muted">loading checklist</p>}
        {checklistState === "failed" && (
          <p className="error">
            checklist error: {checklistError}{" "}
            <button type="button" data-testid="retry-checklist" onClick={() => send({ type: "retryChecklist" })}>
              retry
            </button>
          </p>
        )}
        {checklistState === "ready" && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">
                    {item.id === null ? `[ ] ${item.text} (adding…)` : `${item.done ? "[x]" : "[ ]"} ${item.text}`}
                  </span>
                  {item.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => send({ type: "toggle", itemId: item.id! })}>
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
      {itemError !== null && <p className="error" role="alert" data-testid="item-error">item error: {itemError}</p>}

      {checklistState === "ready" && (
        <form
          className="row"
          onSubmit={e => {
            e.preventDefault();
            addItem();
          }}
        >
          <input data-testid="item-input" aria-label="New item" placeholder="New item" value={itemText} onChange={e => setItemText(e.target.value)} />
          <button type="submit" data-testid="add-item">
            Add item
          </button>
        </form>
      )}
    </div>
  );
}
