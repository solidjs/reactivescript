import { useEffect, useState } from "react";
import { useActorRef, useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Column } from "../api.js";
import { boardMachine } from "./machine.js";
import { checklistMachine } from "./checklist.js";
import { ChecklistView } from "./Checklist.js";
import { COLUMNS, COLUMN_TITLES, canMove, locate, planMove, type CardView, type Columns, type Dir } from "./model.js";

export type BoardRef = ActorRefFrom<typeof boardMachine>;

const DIRS: Dir[] = ["left", "right", "up", "down"];

export default function BoardPage() {
  const board = useActorRef(boardMachine);
  const moveError = useSelector(board, (s) => s.context.moveError);
  const archiveError = useSelector(board, (s) => s.context.archiveError);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "hidden") board.send({ type: "REFRESH" });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [board]);

  return (
    <main>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        {COLUMNS.map((column) => (
          <ColumnView key={column} board={board} column={column} />
        ))}
      </div>
      {moveError && <p role="alert" data-testid="move-error">{moveError}</p>}
      {archiveError && <p role="alert" data-testid="archive-error">{archiveError}</p>}
      <Detail board={board} />
    </main>
  );
}

function ColumnView({ board, column }: { board: BoardRef; column: Column }) {
  const state = useSelector(board, (s) => s.context.columns[column]);
  const columns = useSelector(board, (s) => s.context.columns);
  const addError = useSelector(board, (s) => (column === "todo" ? s.context.addError : undefined));
  const selectedId = useSelector(board, (s) => s.context.selectedId);
  const heading = state.status === "loaded" ? `${COLUMN_TITLES[column]} (${state.cards.length})` : COLUMN_TITLES[column];

  return (
    <section data-testid={`col-${column}`} style={{ flex: 1, minWidth: 0 }}>
      <h2 data-testid={`head-${column}`}>{heading}</h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <p>
          {`error: ${state.error ?? ""}`}{" "}
          <button type="button" data-testid={`retry-${column}`} onClick={() => board.send({ type: "RETRY", column })}>
            retry
          </button>
        </p>
      )}
      {state.status === "loaded" && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {state.cards.map((card) => (
            <CardRow key={card.key} board={board} columns={columns} card={card} selectedId={selectedId} />
          ))}
        </ul>
      )}
      {column === "todo" && <AddCard board={board} loaded={state.status === "loaded"} addError={addError} />}
    </section>
  );
}

function CardRow({
  board,
  columns,
  card,
  selectedId,
}: {
  board: BoardRef;
  columns: Columns;
  card: CardView;
  selectedId: number | undefined;
}) {
  const id = card.id;
  const label = id === undefined ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`;
  return (
    <li style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 6 }}>
      <button
        type="button"
        data-testid="card"
        aria-pressed={id !== undefined && id === selectedId}
        disabled={id === undefined}
        onClick={() => id !== undefined && board.send({ type: "SELECT", cardId: id })}
        style={{ flex: 1, textAlign: "left" }}
      >
        {label}
      </button>
      {id !== undefined &&
        DIRS.map((dir) => {
          const plan = planMove(columns, id, dir);
          if (!plan) return null;
          return (
            <button
              key={dir}
              type="button"
              data-testid={dir}
              disabled={!canMove(columns, plan)}
              onClick={() => board.send({ type: "MOVE", cardId: id, dir })}
            >
              {dir}
            </button>
          );
        })}
    </li>
  );
}

function AddCard({ board, loaded, addError }: { board: BoardRef; loaded: boolean; addError: string | undefined }) {
  const [title, setTitle] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!loaded || title.trim() === "") return;
        board.send({ type: "ADD", title });
        setTitle("");
      }}
      style={{ marginTop: 8 }}
    >
      <input data-testid="new-card" value={title} onChange={(e) => setTitle(e.target.value)} />{" "}
      <button type="submit" data-testid="add-card" disabled={!loaded}>
        add
      </button>
      {addError && <p role="alert" data-testid="add-error">{addError}</p>}
    </form>
  );
}

function Detail({ board }: { board: BoardRef }) {
  const selectedId = useSelector(board, (s) => s.context.selectedId);
  const columns = useSelector(board, (s) => s.context.columns);
  const renameError = useSelector(board, (s) => s.context.renameError);
  const here = selectedId === undefined ? undefined : locate(columns, selectedId);
  if (selectedId === undefined || !here) {
    return (
      <section data-testid="detail">
        <p>select a card</p>
      </section>
    );
  }
  return (
    <section data-testid="detail">
      <h2>{`#${here.card.id} ${here.card.title}`}</h2>
      <p>{`in ${COLUMN_TITLES[here.column]}`}</p>
      <RenameForm key={`rename-${selectedId}`} board={board} />
      {renameError && <p role="alert">{renameError}</p>}
      <button type="button" data-testid="archive" onClick={() => board.send({ type: "ARCHIVE" })}>
        archive
      </button>
      <Checklist key={`checklist-${selectedId}`} board={board} />
    </section>
  );
}

function RenameForm({ board }: { board: BoardRef }) {
  const [title, setTitle] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() === "") return;
        board.send({ type: "RENAME", title });
        setTitle("");
      }}
    >
      <input data-testid="title-input" value={title} onChange={(e) => setTitle(e.target.value)} />{" "}
      <button type="submit" data-testid="rename">
        rename
      </button>
    </form>
  );
}

function Checklist({ board }: { board: BoardRef }) {
  const child = useSelector(board, (s) => s.children.checklist) as ActorRefFrom<typeof checklistMachine> | undefined;
  if (!child) return null;
  return <ChecklistView actor={child} />;
}

