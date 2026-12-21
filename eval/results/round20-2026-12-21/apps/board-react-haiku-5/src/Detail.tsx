import { useState, type CSSProperties, type FormEvent } from "react";
import type { Column } from "./api";
import { COLUMN_NAMES, type BoardCard, type Checklist, type ItemRow } from "./board";

type DetailProps = {
  id: number;
  card: BoardCard;
  column: Column;
  checklist: Checklist | null;
  renameError: string | null;
  itemError: string | null;
  onRename: (title: string) => void;
  onToggle: (itemId: number, done: boolean) => void;
  onAddItem: (text: string) => void;
  onArchive: () => void;
};

export function Detail(props: DetailProps) {
  const { id, card, column, checklist, renameError, itemError, onRename, onToggle, onAddItem, onArchive } = props;
  const [titleDraft, setTitleDraft] = useState("");
  const [itemDraft, setItemDraft] = useState("");

  const items = checklist !== null && checklist.status === "ok" ? checklist.items : null;
  const doneCount = items ? items.filter(i => i.done).length : 0;

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = titleDraft.trim();
    if (!title) return;
    setTitleDraft("");
    onRename(title);
  }

  function submitItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = itemDraft.trim();
    if (!text || items === null) return;
    setItemDraft("");
    onAddItem(text);
  }

  return (
    <section data-testid="detail" style={detailStyle}>
      <h2 style={titleStyle}>{`#${id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAMES[column]}`}</p>

      <form onSubmit={submitRename} style={formStyle}>
        <input
          data-testid="title-input"
          aria-label="New title"
          value={titleDraft}
          onChange={e => setTitleDraft(e.target.value)}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {renameError !== null && <p>{`rename error: ${renameError}`}</p>}

      <button type="button" data-testid="archive" onClick={onArchive}>
        archive
      </button>

      <section data-testid="checklist" style={checklistStyle}>
        {checklist === null || checklist.status === "loading" ? <p>loading checklist</p> : null}
        {checklist !== null && checklist.status === "error" ? <p>{`checklist error: ${checklist.error}`}</p> : null}
        {items !== null && (
          <>
            <ul style={listStyle}>
              {items.map(row => (
                <ItemView key={row.uid} row={row} onToggle={onToggle} />
              ))}
            </ul>
            <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
          </>
        )}
      </section>

      <form onSubmit={submitItem} style={formStyle}>
        <input
          data-testid="item-input"
          aria-label="New checklist item"
          value={itemDraft}
          onChange={e => setItemDraft(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={items === null}>
          add
        </button>
      </form>
      {itemError !== null && <p>{`item error: ${itemError}`}</p>}
    </section>
  );
}

function ItemView({ row, onToggle }: { row: ItemRow; onToggle: (itemId: number, done: boolean) => void }) {
  const id = row.id;
  const mark = row.done ? "[x]" : "[ ]";
  return (
    <li style={itemStyle}>
      <span data-testid="item">{id === null ? `${mark} ${row.text} (adding…)` : `${mark} ${row.text}`}</span>
      {id !== null && (
        <button type="button" data-testid="toggle" onClick={() => onToggle(id, !row.done)}>
          toggle
        </button>
      )}
    </li>
  );
}

const detailStyle: CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: 12, display: "grid", gap: 8 };
const titleStyle: CSSProperties = { fontSize: 18, margin: 0 };
const formStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };
const checklistStyle: CSSProperties = { display: "grid", gap: 4 };
const listStyle: CSSProperties = { listStyle: "none", padding: 0, margin: 0 };
const itemStyle: CSSProperties = { display: "flex", gap: 6, alignItems: "center", marginBottom: 4 };
