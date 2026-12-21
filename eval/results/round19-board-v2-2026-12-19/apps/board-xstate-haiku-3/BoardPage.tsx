import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import {
  COLUMNS,
  NAMES,
  WIP_LIMIT,
  boardMachine,
  locate,
  type BoardEvent,
  type CardView,
  type Checklist,
  type ColumnState,
  type ItemView,
} from "./boardMachine";

type Send = (event: BoardEvent) => void;

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const { columns, selectedId, checklist, moveError, addError, renameError, itemError, archiveError } = snap.context;
  const doingFull = columns.doing.cards.length >= WIP_LIMIT;
  const loc = selectedId === null ? undefined : locate(columns, selectedId);
  const selected = loc && loc.card.id !== null ? { id: loc.card.id, title: loc.card.title, column: loc.column } : undefined;

  return (
    <>
      <div>
        {COLUMNS.map((column) => (
          <ColumnView
            key={column}
            column={column}
            state={columns[column]}
            doingFull={doingFull}
            selectedId={selectedId}
            addError={column === "todo" ? addError : ""}
            send={send}
          />
        ))}
      </div>
      {moveError && <p data-testid="move-error">{moveError}</p>}
      {archiveError && <p data-testid="archive-error">{archiveError}</p>}
      <Detail
        selected={selected}
        checklist={checklist}
        renameError={renameError}
        itemError={itemError}
        send={send}
      />
    </>
  );
}

function ColumnView({
  column,
  state,
  doingFull,
  selectedId,
  addError,
  send,
}: {
  column: Column;
  state: ColumnState;
  doingFull: boolean;
  selectedId: number | null;
  addError: string;
  send: Send;
}) {
  const name = NAMES[column];
  return (
    <section data-testid={`col-${column}`} aria-label={name}>
      <h2 data-testid={`head-${column}`}>
        {state.status === "ready" ? `${name} (${state.cards.length})` : name}
      </h2>
      {state.status === "loading" && <p>loading</p>}
      {state.status === "error" && (
        <div>
          <p>{`error: ${state.error}`}</p>
          <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: "retry", column })}>
            retry
          </button>
        </div>
      )}
      {state.status === "ready" && (
        <div>
          {state.cards.map((card, index) => (
            <CardRow
              key={card.key}
              column={column}
              card={card}
              index={index}
              count={state.cards.length}
              selected={card.id !== null && card.id === selectedId}
              doingFull={doingFull}
              send={send}
            />
          ))}
        </div>
      )}
      {column === "todo" && <AddCard addError={addError} send={send} />}
    </section>
  );
}

function CardRow({
  column,
  card,
  index,
  count,
  selected,
  doingFull,
  send,
}: {
  column: Column;
  card: CardView;
  index: number;
  count: number;
  selected: boolean;
  doingFull: boolean;
  send: Send;
}) {
  const at = COLUMNS.indexOf(column);
  const left: Column | undefined = at > 0 ? COLUMNS[at - 1] : undefined;
  const right: Column | undefined = at < COLUMNS.length - 1 ? COLUMNS[at + 1] : undefined;
  const id = card.id;
  return (
    <div>
      <button
        type="button"
        data-testid="card"
        disabled={id === null}
        aria-pressed={selected}
        onClick={() => {
          if (id !== null) send({ type: "select", cardId: id });
        }}
      >
        {id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`}
      </button>
      {id !== null && left && (
        <button
          type="button"
          data-testid="left"
          disabled={left === "doing" && doingFull}
          onClick={() => send({ type: "move", cardId: id, dir: "left" })}
        >
          left
        </button>
      )}
      {id !== null && right && (
        <button
          type="button"
          data-testid="right"
          disabled={right === "doing" && doingFull}
          onClick={() => send({ type: "move", cardId: id, dir: "right" })}
        >
          right
        </button>
      )}
      {id !== null && index > 0 && (
        <button type="button" data-testid="up" onClick={() => send({ type: "move", cardId: id, dir: "up" })}>
          up
        </button>
      )}
      {id !== null && index < count - 1 && (
        <button type="button" data-testid="down" onClick={() => send({ type: "move", cardId: id, dir: "down" })}>
          down
        </button>
      )}
    </div>
  );
}

function AddCard({ addError, send }: { addError: string; send: Send }) {
  const [title, setTitle] = useState("");
  return (
    <div>
      <input
        data-testid="new-card"
        value={title}
        placeholder="New card"
        onChange={(event) => setTitle(event.target.value)}
      />
      <button
        type="button"
        data-testid="add-card"
        onClick={() => {
          if (title.trim() === "") return;
          send({ type: "addCard", title });
          setTitle("");
        }}
      >
        add card
      </button>
      {addError && <p data-testid="add-error">{addError}</p>}
    </div>
  );
}

function Detail({
  selected,
  checklist,
  renameError,
  itemError,
  send,
}: {
  selected: { id: number; title: string; column: Column } | undefined;
  checklist: Checklist | null;
  renameError: string;
  itemError: string;
  send: Send;
}) {
  return (
    <section data-testid="detail" aria-label="detail">
      {selected === undefined ? (
        <p>select a card</p>
      ) : (
        <>
          <h2>{`#${selected.id} ${selected.title}`}</h2>
          <p>{`in ${NAMES[selected.column]}`}</p>
          <RenameForm key={selected.id} send={send} />
          <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
            archive
          </button>
          {renameError && <p data-testid="rename-error">{renameError}</p>}
          {itemError && <p data-testid="item-error">{itemError}</p>}
          {checklist && checklist.cardId === selected.id && <ChecklistView checklist={checklist} send={send} />}
        </>
      )}
    </section>
  );
}

function RenameForm({ send }: { send: Send }) {
  const [title, setTitle] = useState("");
  return (
    <div>
      <input data-testid="title-input" value={title} aria-label="title" onChange={(event) => setTitle(event.target.value)} />
      <button
        type="button"
        data-testid="rename"
        onClick={() => {
          if (title.trim() === "") return;
          send({ type: "rename", title });
        }}
      >
        rename
      </button>
    </div>
  );
}

function ChecklistView({ checklist, send }: { checklist: Checklist; send: Send }) {
  if (checklist.status === "loading") {
    return (
      <section data-testid="checklist">
        <p>loading checklist</p>
      </section>
    );
  }
  if (checklist.status === "error") {
    return (
      <section data-testid="checklist">
        <p>{`checklist error: ${checklist.error}`}</p>
      </section>
    );
  }
  const total = checklist.items.length;
  const done = checklist.items.filter((item) => item.done).length;
  return (
    <section data-testid="checklist">
      <div>
        {checklist.items.map((item) => (
          <ItemRow key={item.key} item={item} send={send} />
        ))}
      </div>
      <p data-testid="progress">{`${done}/${total} done`}</p>
      <ItemForm send={send} />
    </section>
  );
}

function ItemRow({ item, send }: { item: ItemView; send: Send }) {
  const id = item.id;
  return (
    <div>
      <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${id === null ? " (adding…)" : ""}`}</span>
      {id !== null && (
        <button type="button" data-testid="toggle" onClick={() => send({ type: "toggleItem", itemId: id })}>
          toggle
        </button>
      )}
    </div>
  );
}

function ItemForm({ send }: { send: Send }) {
  const [text, setText] = useState("");
  return (
    <div>
      <input data-testid="item-input" value={text} aria-label="new item" onChange={(event) => setText(event.target.value)} />
      <button
        type="button"
        data-testid="add-item"
        onClick={() => {
          if (text.trim() === "") return;
          send({ type: "addItem", text });
          setText("");
        }}
      >
        add item
      </button>
    </div>
  );
}
