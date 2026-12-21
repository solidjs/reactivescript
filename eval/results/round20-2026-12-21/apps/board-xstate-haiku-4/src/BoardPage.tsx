import { useState } from "react";
import { useMachine } from "@xstate/react";
import { boardMachine, COLUMNS, computeView, itemsView, locate, TITLES, type VCard } from "./boardMachine";
import type { Column } from "./api.js";

const WIP_LIMIT = 3;

export default function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx = snap.context;
  const [newCard, setNewCard] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [itemDraft, setItemDraft] = useState("");

  const view = computeView(ctx);
  const doingFull = (view.doing?.length ?? 0) >= WIP_LIMIT;
  const selected = ctx.selected === null ? null : locate(view, ctx.selected);
  const checklist = ctx.checklist;
  const items = checklist ? itemsView(checklist) : null;

  const submitAdd = () => {
    if (!newCard.trim() || view.todo === null) return;
    send({ type: "addCard", title: newCard });
    setNewCard("");
  };

  const submitItem = () => {
    if (!itemDraft.trim() || !items) return;
    send({ type: "addItem", text: itemDraft });
    setItemDraft("");
  };

  const renderCards = (column: Column, cards: VCard[]) => (
    <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {cards.map((card, index) => {
        const isPending = card.id === null;
        const prev = cards[index - 1];
        const next = cards[index + 1];
        const cardId = card.id;
        return (
          <li key={card.rowKey} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
            {cardId === null ? (
              <div data-testid="card" style={{ flex: 1, padding: 6, border: "1px dashed #999" }}>
                {`${card.title} (adding…)`}
              </div>
            ) : (
              <button
                type="button"
                data-testid="card"
                onClick={() => {
                  setTitleDraft("");
                  setItemDraft("");
                  send({ type: "select", id: cardId });
                }}
                style={{
                  flex: 1,
                  textAlign: "left",
                  padding: 6,
                  fontWeight: ctx.selected === cardId ? 700 : 400,
                }}
              >
                {`#${cardId} ${card.title} · ${card.done}/${card.total}`}
              </button>
            )}
            {!isPending && cardId !== null && (
              <span style={{ display: "flex", gap: 2 }}>
                {column !== "todo" && (
                  <button
                    type="button"
                    data-testid="left"
                    disabled={column === "done" && doingFull}
                    onClick={() => send({ type: "move", id: cardId, dir: "left" })}
                  >
                    left
                  </button>
                )}
                {column !== "done" && (
                  <button
                    type="button"
                    data-testid="right"
                    disabled={column === "todo" && doingFull}
                    onClick={() => send({ type: "move", id: cardId, dir: "right" })}
                  >
                    right
                  </button>
                )}
                {prev && prev.id !== null && (
                  <button type="button" data-testid="up" onClick={() => send({ type: "move", id: cardId, dir: "up" })}>
                    up
                  </button>
                )}
                {next && next.id !== null && (
                  <button type="button" data-testid="down" onClick={() => send({ type: "move", id: cardId, dir: "down" })}>
                    down
                  </button>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div style={{ fontFamily: "system-ui, sans-serif" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {COLUMNS.map((column) => {
          const cards = view[column];
          const error = ctx.cols[column].error;
          return (
            <section key={column} data-testid={`col-${column}`} style={{ flex: 1, minWidth: 0 }}>
              <h2 data-testid={`head-${column}`}>
                {cards === null ? TITLES[column] : `${TITLES[column]} (${cards.length})`}
              </h2>
              {cards === null && error === null && <p>loading</p>}
              {cards === null && error !== null && (
                <p>
                  <span>{`error: ${error}`}</span>{" "}
                  <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>
                    retry
                  </button>
                </p>
              )}
              {cards !== null && renderCards(column, cards)}
              {column === "todo" && (
                <div style={{ marginTop: 8 }}>
                  <input
                    data-testid="new-card"
                    value={newCard}
                    onChange={(e) => setNewCard(e.target.value)}
                    placeholder="New card"
                  />{" "}
                  <button type="button" data-testid="add-card" onClick={submitAdd}>
                    add
                  </button>
                  {ctx.errors.add && <p data-testid="add-error">{ctx.errors.add}</p>}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {ctx.errors.move && <p data-testid="move-error">{ctx.errors.move}</p>}
      {ctx.errors.archive && <p data-testid="archive-error">{ctx.errors.archive}</p>}

      <section data-testid="detail" style={{ marginTop: 16, borderTop: "1px solid #ccc", paddingTop: 8 }}>
        {selected ? (
          <>
            <h2>{`#${selected.card.id} ${selected.card.title}`}</h2>
            <p>{`in ${TITLES[selected.column]}`}</p>
            <div>
              <input
                data-testid="title-input"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
              />{" "}
              <button type="button" data-testid="rename" onClick={() => send({ type: "rename", title: titleDraft })}>
                rename
              </button>{" "}
              <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
                archive
              </button>
            </div>
            {ctx.errors.rename && <p data-testid="rename-error">{ctx.errors.rename}</p>}
            {ctx.errors.item && <p data-testid="item-error">{ctx.errors.item}</p>}
            {checklist && (
              <div data-testid="checklist">
                {items === null && checklist.error === null && <p>loading checklist</p>}
                {items === null && checklist.error !== null && <p>{`checklist error: ${checklist.error}`}</p>}
                {items !== null && (
                  <>
                    <ul style={{ listStyle: "none", padding: 0 }}>
                      {items.map((item) => (
                        <li key={item.rowKey} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <span data-testid="item">
                            {`${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`}
                          </span>
                          {item.id !== null && (
                            <button
                              type="button"
                              data-testid="toggle"
                              onClick={() => send({ type: "toggleItem", itemId: item.id ?? -1 })}
                            >
                              toggle
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p data-testid="progress">{`${items.filter((i) => i.done).length}/${items.length} done`}</p>
                  </>
                )}
              </div>
            )}
            {checklist && (
              <div>
                <input
                  data-testid="item-input"
                  value={itemDraft}
                  onChange={(e) => setItemDraft(e.target.value)}
                  placeholder="New item"
                />{" "}
                <button type="button" data-testid="add-item" onClick={submitItem}>
                  add item
                </button>
              </div>
            )}
          </>
        ) : (
          <p>select a card</p>
        )}
      </section>
    </div>
  );
}
