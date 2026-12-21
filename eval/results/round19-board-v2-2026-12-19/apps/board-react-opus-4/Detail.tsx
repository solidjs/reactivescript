import { useState } from "react";
import type { Column } from "./api.js";
import type { ListState } from "./boardState";
import { COLUMN_NAMES } from "./model";
import type { VItem } from "./model";

type Props = {
  card: { id: number; title: string };
  column: Column;
  list: ListState;
  items: VItem[];
  renameError: string | null;
  itemError: string | null;
  onRename: (id: number, title: string) => void;
  onArchive: (id: number) => void;
  onToggle: (cardId: number, itemId: number, done: boolean) => void;
  onAddItem: (cardId: number, text: string) => void;
};

export function Detail({ card, column, list, items, renameError, itemError, onRename, onArchive, onToggle, onAddItem }: Props) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");

  const rename = () => {
    const t = title.trim();
    if (!t) return;
    onRename(card.id, t);
  };
  const addItem = () => {
    const t = itemText.trim();
    if (!t) return;
    setItemText("");
    onAddItem(card.id, t);
  };
  const done = items.filter(i => i.done).length;

  return (
    <aside className="detail" data-testid="detail" aria-label="Card detail">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p className="where">{`in ${COLUMN_NAMES[column]}`}</p>
      <form className="row" onSubmit={e => { e.preventDefault(); rename(); }}>
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title}
          onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">rename</button>
      </form>
      {renameError !== null && <p className="error">{renameError}</p>}
      <button type="button" data-testid="archive" onClick={() => onArchive(card.id)}>archive</button>
      <div className="checklist" data-testid="checklist">
        {(!list || list.status === "loading") && <p className="status">loading checklist</p>}
        {list && list.status === "error" && <p className="status error">{`checklist error: ${list.error}`}</p>}
        {list && list.status === "ok" && (
          <>
            <ul className="items">
              {items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">{`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}</span>
                  {item.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => onToggle(card.id, item.id!, !item.done)}>toggle</button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${done}/${items.length} done`}</p>
          </>
        )}
      </div>
      {itemError !== null && <p className="error">{itemError}</p>}
      <form className="row" onSubmit={e => { e.preventDefault(); addItem(); }}>
        <input data-testid="item-input" aria-label="New item" placeholder="New item" value={itemText}
          onChange={e => setItemText(e.target.value)} />
        <button type="submit" data-testid="add-item">add item</button>
      </form>
    </aside>
  );
}
