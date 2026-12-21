import { useMemo, useState } from "react";
import { useMachine } from "@xstate/react";
import { boardMachine, planMove, type Direction } from "./machine";
import { COLUMNS, COLUMN_NAMES, display, findCard, type BoardCard, type BoardData, type Column } from "./model";
import { Detail } from "./Detail";

const ARROWS: Record<Direction, string> = { left: "←", right: "→", up: "↑", down: "↓" };

export function BoardPage() {
  const [snapshot, send] = useMachine(boardMachine);
  const { board, ops, colErrors, selected, errors, checklistError } = snapshot.context;
  const shown = useMemo(() => display(board, ops), [board, ops]);
  const [newTitle, setNewTitle] = useState("");

  const status = (col: Column) =>
    snapshot.matches({ [col]: "ready" }) ? "ready" : snapshot.matches({ [col]: "failed" }) ? "failed" : "loading";

  const addCard = () => {
    if (!newTitle.trim() || shown.cols.todo === null) return;
    send({ type: "add", title: newTitle });
    setNewTitle("");
  };

  const selectedAt = selected === null ? null : findCard(shown, selected);
  const checklistState = snapshot.matches({ detail: { open: "ready" } })
    ? "ready"
    : snapshot.matches({ detail: { open: "failed" } })
      ? "failed"
      : "loading";

  return (
    <div className="board-page">
      <div className="notices">
        {errors.move !== null && <p className="error" role="alert" data-testid="move-error">move error: {errors.move}</p>}
        {errors.archive !== null && <p className="error" role="alert" data-testid="archive-error">archive error: {errors.archive}</p>}
      </div>
      <div className="board">
        <div className="columns">
          {COLUMNS.map(col => (
            <section key={col} className="column" data-testid={`col-${col}`} aria-label={COLUMN_NAMES[col]}>
              <h2 data-testid={`head-${col}`}>
                {status(col) === "ready" && shown.cols[col] ? `${COLUMN_NAMES[col]} (${shown.cols[col].length})` : COLUMN_NAMES[col]}
              </h2>
              {status(col) === "loading" && <p className="muted">loading</p>}
              {status(col) === "failed" && (
                <div className="error">
                  <span>error: {colErrors[col]}</span>{" "}
                  <button type="button" data-testid={`retry-${col}`} onClick={() => send({ type: "retry", col })}>
                    retry
                  </button>
                </div>
              )}
              {status(col) === "ready" && (
                <ul className="cards">
                  {(shown.cols[col] ?? []).map((card, index, list) => (
                    <CardRow
                      key={card.key}
                      card={card}
                      col={col}
                      index={index}
                      last={index === list.length - 1}
                      shown={shown}
                      selected={card.id !== null && card.id === selected}
                      onSelect={id => send({ type: "select", id })}
                      onMove={(id, dir) => send({ type: "move", id, dir })}
                    />
                  ))}
                </ul>
              )}
              {col === "todo" && (
                <form
                  className="add-card"
                  onSubmit={e => {
                    e.preventDefault();
                    addCard();
                  }}
                >
                  <input
                    data-testid="new-card"
                    aria-label="New card title"
                    placeholder="New card"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                  />
                  <button type="submit" data-testid="add-card">
                    Add
                  </button>
                  {errors.add !== null && <p className="error" role="alert" data-testid="add-error">add error: {errors.add}</p>}
                </form>
              )}
            </section>
          ))}
        </div>
        <aside className="detail" data-testid="detail">
          {selectedAt && selectedAt.card.id !== null ? (
            <Detail
              key={selectedAt.card.id}
              card={selectedAt.card}
              id={selectedAt.card.id}
              column={selectedAt.col}
              items={shown.checklists[selectedAt.card.id] ?? []}
              checklistState={checklistState}
              checklistError={checklistError}
              renameError={errors.rename}
              itemError={errors.item}
              send={send}
            />
          ) : (
            <p className="muted">select a card</p>
          )}
        </aside>
      </div>
    </div>
  );
}

type CardRowProps = {
  card: BoardCard;
  col: Column;
  index: number;
  last: boolean;
  shown: BoardData;
  selected: boolean;
  onSelect: (id: number) => void;
  onMove: (id: number, dir: Direction) => void;
};

function CardRow({ card, col, index, last, shown, selected, onSelect, onMove }: CardRowProps) {
  const id = card.id;
  const dirs: Direction[] = [];
  if (col !== "todo") dirs.push("left");
  if (col !== "done") dirs.push("right");
  if (index > 0) dirs.push("up");
  if (!last) dirs.push("down");
  return (
    <li className={selected ? "card-row selected" : "card-row"}>
      <button
        type="button"
        className="card"
        data-testid="card"
        aria-pressed={selected}
        disabled={id === null}
        onClick={() => id !== null && onSelect(id)}
      >
        {id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      {id !== null && (
        <span className="moves">
          {dirs.map(dir => (
            <button
              key={dir}
              type="button"
              data-testid={dir}
              aria-label={`move ${dir}`}
              title={`move ${dir}`}
              disabled={planMove(shown, id, dir) === null}
              onClick={() => onMove(id, dir)}
            >
              {ARROWS[dir]}
            </button>
          ))}
        </span>
      )}
    </li>
  );
}
