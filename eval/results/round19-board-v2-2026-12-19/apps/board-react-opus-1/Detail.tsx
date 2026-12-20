import { useState } from "react";
import type { Column } from "./api";
import { COLUMN_NAMES, type ChecklistState, type ViewCard } from "./model";

type Props = {
  card: ViewCard;
  column: Column;
  checklist: ChecklistState | null;
  renameError: string | null;
  itemError: string | null;
  onRename: (title: string) => void;
  onArchive: () => void;
  onToggle: (itemId: number, done: boolean) => void;
  onAddItem: (text: string) => void;
};

export default function Detail({ card, column, checklist, renameError, itemError, onRename, onArchive, onToggle, onAddItem }: Props) {
  const [title, setTitle] = useState("");
  const [itemText, setItemText] = useState("");

  const rename = () => {
    const t = title.trim();
    if (!t) return;
    setTitle("");
    onRename(t);
  };
  const addItem = () => {
    const t = itemText.trim();
    if (!t || checklist?.status !== "ok") return;
    setItemText("");
    onAddItem(t);
  };

  const items = checklist?.status === "ok" ? checklist.items : [];
  const doneCount = items.filter(i => i.done).length;

  return (
    <section className="detail" data-testid="detail" aria-label="Card detail">
      <h2>#{card.id} {card.title}</h2>
      <p>in {COLUMN_NAMES[column]}</p>
      <form className="adder" onSubmit={e => { e.preventDefault(); rename(); }}>
        <input data-testid="title-input" aria-label="New title" placeholder="New title" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit" data-testid="rename">Rename</button>
        <button type="button" data-testid="archive" onClick={onArchive}>Archive</button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}
      <div data-testid="checklist">
        {(checklist === null || checklist.status === "loading") && <p>loading checklist</p>}
        {checklist?.status === "error" && <p className="error">checklist error: {checklist.message}</p>}
        {checklist?.status === "ok" && (
          <>
            <ul>
              {items.map(item => (
                <li key={item.temp === undefined ? `i${item.id}` : `t${item.temp}`} className="row">
                  {item.temp === undefined ? (
                    <>
                      <span data-testid="item">{item.done ? "[x]" : "[ ]"} {item.text}</span>
                      <button type="button" data-testid="toggle" onClick={() => onToggle(item.id, !item.done)}>{item.done ? "Undo" : "Done"}</button>
                    </>
                  ) : (
                    <span data-testid="item">[ ] {item.text} (adding…)</span>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{doneCount}/{items.length} done</p>
          </>
        )}
      </div>
      <form className="adder" onSubmit={e => { e.preventDefault(); addItem(); }}>
        <input data-testid="item-input" aria-label="New item" placeholder="New item" value={itemText} onChange={e => setItemText(e.target.value)} />
        <button type="submit" data-testid="add-item">Add item</button>
      </form>
      {itemError !== null && <p className="error" role="alert">item error: {itemError}</p>}
    </section>
  );
}
