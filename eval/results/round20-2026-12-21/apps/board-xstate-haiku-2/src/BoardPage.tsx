import { useMachine } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { Checklist } from "./Checklist";
import { COLUMNS, COLUMN_NAMES, WIP_LIMIT } from "./machines/common";
import { boardMachine, findCard, moveOption, type Columns, type Direction } from "./machines/boardMachine";
import type { checklistMachine } from "./machines/checklistMachine";

const DIRECTIONS: Direction[] = ["left", "right", "up", "down"];

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const { columns, selectedId, titleDraft, newCardTitle, moveError, addError, renameError, archiveError } = snap.context;
  const checklist = snap.children.checklist as ActorRefFrom<typeof checklistMachine> | undefined;
  const selected = selectedId === null ? null : findCard(columns, selectedId);

  return (
    <div>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        {COLUMNS.map((column) => (
          <section key={column} style={{ flex: 1, minWidth: 0 }}>
            <h2 data-testid={`head-${column}`}>
              {columns[column].status === "loaded"
                ? `${COLUMN_NAMES[column]} (${columns[column].cards.length})`
                : COLUMN_NAMES[column]}
            </h2>
            <div data-testid={`col-${column}`}>
              {columns[column].status === "loading" && <p>loading</p>}
              {columns[column].status === "failed" && (
                <>
                  <p>{`error: ${columns[column].error}`}</p>
                  <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>
                    retry
                  </button>
                </>
              )}
              {columns[column].status === "loaded" && (
                <ul>
                  {columns[column].cards.map((card) => {
                    if (card.id === null) {
                      return (
                        <li key={card.key}>
                          <div data-testid="card">{`${card.title} (adding…)`}</div>
                        </li>
                      );
                    }
                    const id = card.id;
                    return (
                      <li key={card.key}>
                        <div
                          data-testid="card"
                          onClick={() => send({ type: "select", cardId: id })}
                          style={{ fontWeight: selectedId === id ? "bold" : undefined, cursor: "pointer" }}
                        >
                          {`#${id} ${card.title} · ${card.done}/${card.total}`}
                        </div>
                        {DIRECTIONS.map((direction) => (
                          <MoveButton key={direction} columns={columns} cardId={id} direction={direction} send={send} />
                        ))}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {column === "todo" && (
              <div>
                <input
                  data-testid="new-card"
                  value={newCardTitle}
                  onChange={(event) => send({ type: "typeNewCard", title: event.target.value })}
                />
                <button
                  type="button"
                  data-testid="add-card"
                  disabled={columns.todo.status !== "loaded"}
                  onClick={() => send({ type: "addCard" })}
                >
                  add
                </button>
                {addError && <p data-testid="add-error">{addError}</p>}
              </div>
            )}
          </section>
        ))}
      </div>
      {moveError && <p data-testid="move-error">{moveError}</p>}
      {archiveError && <p data-testid="archive-error">{archiveError}</p>}

      <aside data-testid="detail" style={{ marginTop: 16 }}>
        {selected && selectedId !== null ? (
          <>
            <h2>{`#${selectedId} ${selected.card.title}`}</h2>
            <p>{`in ${COLUMN_NAMES[selected.column]}`}</p>
            <input
              data-testid="title-input"
              value={titleDraft}
              onChange={(event) => send({ type: "typeTitle", title: event.target.value })}
            />
            <button type="button" data-testid="rename" onClick={() => send({ type: "rename" })}>
              rename
            </button>
            <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
              archive
            </button>
            {renameError && <p role="alert">{renameError}</p>}
            {checklist && <Checklist actor={checklist} />}
          </>
        ) : (
          <p>select a card</p>
        )}
      </aside>
    </div>
  );
}

function MoveButton({
  columns,
  cardId,
  direction,
  send,
}: {
  columns: Columns;
  cardId: number;
  direction: Direction;
  send: (event: { type: "move"; cardId: number; direction: Direction }) => void;
}) {
  const option = moveOption(columns, cardId, direction);
  if (option.status === "hidden") return null;
  return (
    <button
      type="button"
      data-testid={direction}
      disabled={option.status === "blocked"}
      title={option.status === "blocked" && columns.doing.cards.length >= WIP_LIMIT ? "Doing is full" : undefined}
      onClick={() => send({ type: "move", cardId, direction })}
    >
      {direction}
    </button>
  );
}
