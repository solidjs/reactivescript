import { useActorRef, useSelector } from "@xstate/react";
import { useState, type FormEvent } from "react";
import type { ActorRefFrom } from "xstate";
import type { Column } from "./api.js";
import {
  boardMachine,
  COLUMNS,
  LABEL,
  locate,
  moveButtons,
  type CardView,
  type Columns,
} from "./boardMachine";

type Board = ActorRefFrom<typeof boardMachine>;

export function BoardPage() {
  const board = useActorRef(boardMachine);
  const moveError = useSelector(board, (s) => s.context.moveError);
  const archiveError = useSelector(board, (s) => s.context.archiveError);

  return (
    <section>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {COLUMNS.map((column) => (
          <ColumnView key={column} column={column} board={board} />
        ))}
      </div>
      {moveError && <p role="alert" data-testid="move-error">{moveError}</p>}
      {archiveError && <p role="alert" data-testid="archive-error">{archiveError}</p>}
      <Detail board={board} />
    </section>
  );
}

function ColumnView({ column, board }: { column: Column; board: Board }) {
  const load = useSelector(board, (s) => s.context.loads[column]);
  const columns = useSelector(board, (s) => s.context.columns);
  const cards = columns[column];
  const ready = load.status === "ready";

  return (
    <section data-testid={`col-${column}`} style={{ flex: 1, minWidth: 0 }}>
      <h2 data-testid={`head-${column}`}>{ready ? `${LABEL[column]} (${cards.length})` : LABEL[column]}</h2>
      {load.status === "loading" && <p>loading</p>}
      {load.status === "error" && (
        <div>
          <p>{`error: ${load.message}`}</p>
          <button data-testid={`retry-${column}`} onClick={() => board.send({ type: "retry", column })}>
            Retry
          </button>
        </div>
      )}
      {ready && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {cards.map((card, index) => (
            <CardRow key={card.key} card={card} column={column} index={index} columns={columns} board={board} />
          ))}
        </ul>
      )}
      {column === "todo" && <AddCard board={board} />}
    </section>
  );
}

function CardRow({
  card,
  column,
  index,
  columns,
  board,
}: {
  card: CardView;
  column: Column;
  index: number;
  columns: Columns;
  board: Board;
}) {
  const label =
    card.id === undefined ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`;
  const buttons = card.id === undefined ? [] : moveButtons(columns, column, index);

  return (
    <li style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
      <button
        data-testid="card"
        disabled={card.id === undefined}
        onClick={() => board.send({ type: "select", key: card.key })}
        style={{ flex: 1, textAlign: "left" }}
      >
        {label}
      </button>
      {buttons.map(({ direction, disabled }) => (
        <button
          key={direction}
          data-testid={direction}
          disabled={disabled}
          onClick={() => board.send({ type: "move", key: card.key, direction })}
        >
          {direction}
        </button>
      ))}
    </li>
  );
}

function AddCard({ board }: { board: Board }) {
  const [title, setTitle] = useState("");
  const addError = useSelector(board, (s) => s.context.addError);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    board.send({ type: "add", title });
    setTitle("");
  };

  return (
    <form onSubmit={submit}>
      <input data-testid="new-card" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button data-testid="add-card" type="submit">
        Add
      </button>
      {addError && <p role="alert" data-testid="add-error">{addError}</p>}
    </form>
  );
}

function Detail({ board }: { board: Board }) {
  const selectedKey = useSelector(board, (s) => s.context.selectedKey);
  const columns = useSelector(board, (s) => s.context.columns);
  const found = selectedKey === null ? undefined : locate(columns, selectedKey);

  return (
    <section data-testid="detail" style={{ marginTop: 16, borderTop: "1px solid #ccc", paddingTop: 12 }}>
      {found ? (
        <SelectedCard key={found.card.key} board={board} card={found.card} column={found.column} />
      ) : (
        <p>select a card</p>
      )}
    </section>
  );
}

function SelectedCard({ board, card, column }: { board: Board; card: CardView; column: Column }) {
  const [title, setTitle] = useState("");
  const renameError = useSelector(board, (s) => s.context.renameError);
  const itemError = useSelector(board, (s) => s.context.itemError);

  const rename = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim()) board.send({ type: "rename", title });
  };

  return (
    <div>
      <h3>{`#${card.id} ${card.title}`}</h3>
      <p>{`in ${LABEL[column]}`}</p>
      <form onSubmit={rename} style={{ display: "flex", gap: 6 }}>
        <input data-testid="title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button data-testid="rename" type="submit">
          Rename
        </button>
      </form>
      {renameError && <p role="alert">{renameError}</p>}
      <button data-testid="archive" onClick={() => board.send({ type: "archive" })}>
        Archive
      </button>
      <Checklist board={board} />
      {itemError && <p role="alert">{itemError}</p>}
    </div>
  );
}

function Checklist({ board }: { board: Board }) {
  const checklist = useSelector(board, (s) => s.context.checklist);
  const [text, setText] = useState("");

  if (!checklist) return null;

  if (checklist.status === "loading") {
    return <section data-testid="checklist">loading checklist</section>;
  }
  if (checklist.status === "error") {
    return <section data-testid="checklist">{`checklist error: ${checklist.message}`}</section>;
  }

  const items = checklist.items;
  const doneCount = items.filter((i) => i.done).length;

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    board.send({ type: "addItem", text });
    setText("");
  };

  return (
    <section data-testid="checklist">
      <ul style={{ listStyle: "none", padding: 0 }}>
        {items.map((item) => (
          <li key={item.key} style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span data-testid="item">
              {item.id === undefined
                ? `[ ] ${item.text} (adding…)`
                : `${item.done ? "[x]" : "[ ]"} ${item.text}`}
            </span>
            {item.id !== undefined && (
              <button data-testid="toggle" onClick={() => board.send({ type: "toggle", itemKey: item.key })}>
                toggle
              </button>
            )}
          </li>
        ))}
      </ul>
      <p data-testid="progress">{`${doneCount}/${items.length} done`}</p>
      <form onSubmit={add} style={{ display: "flex", gap: 6 }}>
        <input data-testid="item-input" value={text} onChange={(e) => setText(e.target.value)} />
        <button data-testid="add-item" type="submit">
          Add item
        </button>
      </form>
    </section>
  );
}
