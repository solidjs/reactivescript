import { useMemo, useState, type ReactNode } from "react";
import { useMachine } from "@xstate/react";
import { boardMachine, type BoardContext, type BoardEvent } from "./boardMachine";
import {
  COLUMNS,
  COLUMN_NAME,
  DIRS,
  moveTarget,
  project,
  shownCards,
  wipBlocked,
  type Card,
  type Column,
  type Item,
} from "./model";

type Status = "loading" | "ready" | "failed";
type Send = (event: BoardEvent) => void;

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx: BoardContext = snap.context;
  const { data, ops, loaded, colError, selected, checklist, errors } = ctx;
  const view = useMemo(() => project(data, ops), [data, ops]);
  const cards = useMemo(() => shownCards(view), [view]);
  const status = snap.value as Record<Column, Status>;
  const selectedCard = selected === null ? undefined : cards.find(c => c.id === selected);
  const selectedItems: Item[] = selected === null ? [] : (view.items[selected] ?? []);

  return (
    <div className="board">
      <div className="columns">
        {COLUMNS.map(column => (
          <BoardColumn
            key={column}
            column={column}
            status={status[column]}
            error={colError[column]}
            loaded={loaded}
            cards={cards}
            send={send}
          >
            {column === "todo" && (
              <AddCard enabled={loaded.todo} error={errors.add} send={send} />
            )}
          </BoardColumn>
        ))}
      </div>
      {errors.move && <p data-testid="move-error">{`move error: ${errors.move}`}</p>}
      {errors.archive && <p data-testid="archive-error">{`archive error: ${errors.archive}`}</p>}
      <Detail
        key={selected ?? "none"}
        card={selectedCard}
        items={selectedItems}
        checklist={checklist}
        errors={errors}
        send={send}
      />
    </div>
  );
}

type ColumnProps = {
  column: Column;
  status: Status;
  error?: string;
  loaded: Record<Column, boolean>;
  cards: Card[];
  send: Send;
  children?: ReactNode;
};

function BoardColumn({ column, status, error, loaded, cards, send, children }: ColumnProps) {
  const inColumn = cards.filter(c => c.column === column);
  return (
    <section data-testid={`col-${column}`}>
      <h2 data-testid={`head-${column}`}>
        {status === "ready" ? `${COLUMN_NAME[column]} (${inColumn.length})` : COLUMN_NAME[column]}
      </h2>
      {status === "loading" && <p>loading</p>}
      {status === "failed" && (
        <p>
          {`error: ${error ?? ""}`}{" "}
          <button data-testid={`retry-${column}`} onClick={() => send({ type: "RETRY", column })}>
            retry
          </button>
        </p>
      )}
      {status === "ready" && (
        <ul>
          {inColumn.map(card => (
            <CardRow key={card.key} card={card} all={cards} loaded={loaded} send={send} />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

function CardRow({ card, all, loaded, send }: { card: Card; all: Card[]; loaded: Record<Column, boolean>; send: Send }) {
  const id = card.id;
  return (
    <li>
      <button
        data-testid="card"
        disabled={id === null}
        onClick={() => {
          if (id !== null) send({ type: "SELECT", id });
        }}
      >
        {id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      {id !== null &&
        DIRS.map(dir => {
          const target = moveTarget(all, id, dir);
          if (!target) return null;
          if ((dir === "left" || dir === "right") && !loaded[target.column]) return null;
          return (
            <button
              key={dir}
              data-testid={dir}
              disabled={wipBlocked(all, id, target)}
              onClick={() => send({ type: "MOVE", id, dir })}
            >
              {dir}
            </button>
          );
        })}
    </li>
  );
}

function AddCard({ enabled, error, send }: { enabled: boolean; error?: string; send: Send }) {
  const [title, setTitle] = useState("");
  return (
    <div>
      <input
        data-testid="new-card"
        value={title}
        placeholder="New card"
        onChange={e => setTitle(e.target.value)}
      />
      <button
        data-testid="add-card"
        disabled={!enabled || title.trim() === ""}
        onClick={() => {
          send({ type: "ADD", title });
          setTitle("");
        }}
      >
        add
      </button>
      {error && <p data-testid="add-error">{`add error: ${error}`}</p>}
    </div>
  );
}

type DetailProps = {
  card: Card | undefined;
  items: Item[];
  checklist: BoardContext["checklist"];
  errors: BoardContext["errors"];
  send: Send;
};

function Detail({ card, items, checklist, errors, send }: DetailProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  if (!card) {
    return (
      <section data-testid="detail">
        <p>select a card</p>
      </section>
    );
  }
  const ready = checklist?.status === "ready";
  const done = items.filter(i => i.done).length;
  return (
    <section data-testid="detail">
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAME[card.column]}`}</p>
      <div>
        <input data-testid="title-input" value={title} onChange={e => setTitle(e.target.value)} />
        <button
          data-testid="rename"
          disabled={title.trim() === ""}
          onClick={() => {
            send({ type: "RENAME", title });
            setTitle("");
          }}
        >
          rename
        </button>
        <button data-testid="archive" onClick={() => send({ type: "ARCHIVE" })}>
          archive
        </button>
      </div>
      {errors.rename && <p>{`rename error: ${errors.rename}`}</p>}
      <section data-testid="checklist">
        {checklist?.status === "loading" && <p>loading checklist</p>}
        {checklist?.status === "failed" && <p>{`checklist error: ${checklist.message ?? ""}`}</p>}
        {ready && (
          <>
            <ul>
              {items.map(item => {
                const itemId = item.id;
                return (
                  <li key={item.key}>
                    <span data-testid="item">
                      {`${item.done ? "[x]" : "[ ]"} ${item.text}${itemId === null ? " (adding…)" : ""}`}
                    </span>
                    {itemId !== null && (
                      <button
                        data-testid="toggle"
                        onClick={() => send({ type: "TOGGLE_ITEM", itemId, done: !item.done })}
                      >
                        toggle
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">{`${done}/${items.length} done`}</p>
          </>
        )}
      </section>
      {errors.item && <p>{`item error: ${errors.item}`}</p>}
      <div>
        <input data-testid="item-input" value={text} onChange={e => setText(e.target.value)} />
        <button
          data-testid="add-item"
          disabled={!ready || text.trim() === ""}
          onClick={() => {
            send({ type: "ADD_ITEM", text });
            setText("");
          }}
        >
          add item
        </button>
      </div>
    </section>
  );
}
