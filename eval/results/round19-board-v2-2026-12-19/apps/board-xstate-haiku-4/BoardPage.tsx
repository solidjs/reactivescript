import { useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api";
import { boardMachine, type BoardEvent } from "./boardMachine";
import { COLUMNS, COLUMN_NAME, DOING_LIMIT, findCard, project, type Errors, type VCard, type VItem } from "./model";

type Send = (event: BoardEvent) => void;
type ColStatus = "loading" | "ready" | "failed";
type ChecklistStatus = "idle" | "loading" | "ready" | "failed";

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const { base, ops, errors, selectedId, columnErrors, checklistError } = snap.context;
  const view = useMemo(() => project(base, ops), [base, ops]);
  const states = snap.value as unknown as { columns: Record<Column, ColStatus>; checklist: ChecklistStatus };
  const doingFull = view.columns.doing.length >= DOING_LIMIT;
  /** a move into this column is refused up front: it is not loaded, or Doing is at its limit */
  const blocked = (to: Column) => states.columns[to] !== "ready" || (to === "doing" && doingFull);
  const lengths = { todo: view.columns.todo.length, doing: view.columns.doing.length, done: view.columns.done.length };
  const selected = selectedId === null ? undefined : findCard(view, selectedId);

  return (
    <div>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        {COLUMNS.map((col) => (
          <ColumnPanel
            key={col}
            col={col}
            status={states.columns[col]}
            error={columnErrors[col]}
            cards={view.columns[col]}
            lengths={lengths}
            blocked={blocked}
            selectedId={selectedId}
            addError={col === "todo" ? errors.add : undefined}
            send={send}
          />
        ))}
      </div>
      {errors.move && <p data-testid="move-error">{`move error: ${errors.move}`}</p>}
      {errors.archive && <p data-testid="archive-error">{`archive error: ${errors.archive}`}</p>}
      <section data-testid="detail" style={{ marginTop: 16 }}>
        {selected ? (
          <SelectedCard
            key={selected.card.id ?? 0}
            id={selected.card.id ?? 0}
            card={selected.card}
            column={selected.column}
            state={states.checklist}
            checklistError={checklistError}
            items={view.items[selected.card.id ?? 0] ?? []}
            errors={errors}
            send={send}
          />
        ) : (
          <p>select a card</p>
        )}
      </section>
    </div>
  );
}

function ColumnPanel(props: {
  col: Column;
  status: ColStatus;
  error?: string;
  cards: VCard[];
  lengths: Record<Column, number>;
  blocked: (to: Column) => boolean;
  selectedId: number | null;
  addError?: string;
  send: Send;
}) {
  const { col, status, error, cards, lengths, blocked, selectedId, addError, send } = props;
  const index = COLUMNS.indexOf(col);
  const prev = index > 0 ? COLUMNS[index - 1] : undefined;
  const next = index < COLUMNS.length - 1 ? COLUMNS[index + 1] : undefined;
  return (
    <section data-testid={`col-${col}`} style={{ flex: 1, minWidth: 0 }}>
      <h2 data-testid={`head-${col}`}>
        {status === "ready" ? `${COLUMN_NAME[col]} (${cards.length})` : COLUMN_NAME[col]}
      </h2>
      {status === "loading" && <p>loading</p>}
      {status === "failed" && (
        <div>
          <p>{`error: ${error ?? ""}`}</p>
          <button type="button" data-testid={`retry-${col}`} onClick={() => send({ type: "retry", column: col })}>
            retry
          </button>
        </div>
      )}
      {status === "ready" && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {cards.map((card, i) => (
            <CardRow
              key={card.key}
              card={card}
              col={col}
              index={i}
              count={cards.length}
              prev={prev}
              next={next}
              lengths={lengths}
              blocked={blocked}
              selected={card.id !== null && card.id === selectedId}
              send={send}
            />
          ))}
        </ul>
      )}
      {col === "todo" && <AddCard error={addError} ready={status === "ready"} send={send} />}
    </section>
  );
}

function CardRow(props: {
  card: VCard;
  col: Column;
  index: number;
  count: number;
  prev?: Column;
  next?: Column;
  lengths: Record<Column, number>;
  blocked: (to: Column) => boolean;
  selected: boolean;
  send: Send;
}) {
  const { card, col, index, count, prev, next, lengths, blocked, selected, send } = props;
  if (card.id === null) {
    return (
      <li>
        <div data-testid="card">{`${card.title} (adding…)`}</div>
      </li>
    );
  }
  const id = card.id;
  const moveTo = (column: Column, at: number) => (e: ReactMouseEvent) => {
    e.stopPropagation();
    send({ type: "move", id, column, index: at });
  };
  return (
    <li style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center", marginBottom: 6 }}>
      <div
        data-testid="card"
        onClick={() => {
          if (!selected) send({ type: "select", id });
        }}
        style={{ flexBasis: "100%", cursor: "pointer", fontWeight: selected ? 700 : 400 }}
      >
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </div>
      {prev && (
        <MoveButton label="left" disabled={blocked(prev)} onClick={moveTo(prev, lengths[prev])} />
      )}
      {next && (
        <MoveButton label="right" disabled={blocked(next)} onClick={moveTo(next, lengths[next])} />
      )}
      {index > 0 && <MoveButton label="up" onClick={moveTo(col, index - 1)} />}
      {index < count - 1 && <MoveButton label="down" onClick={moveTo(col, index + 1)} />}
    </li>
  );
}

function MoveButton(props: { label: string; disabled?: boolean; onClick: (e: ReactMouseEvent) => void }) {
  return (
    <button type="button" data-testid={props.label} disabled={props.disabled} onClick={props.onClick}>
      {props.label}
    </button>
  );
}

function AddCard({ error, ready, send }: { error?: string; ready: boolean; send: Send }) {
  const [title, setTitle] = useState("");
  const submit = () => {
    const t = title.trim();
    if (t === "" || !ready) return;
    send({ type: "add", title: t });
    setTitle("");
  };
  return (
    <div style={{ marginTop: 8 }}>
      <input
        data-testid="new-card"
        value={title}
        placeholder="New card"
        onChange={(e) => setTitle(e.target.value)}
      />{" "}
      <button type="button" data-testid="add-card" disabled={!ready} onClick={submit}>
        add
      </button>
      {error && <p data-testid="add-error">{`add error: ${error}`}</p>}
    </div>
  );
}

function SelectedCard(props: {
  id: number;
  card: VCard;
  column: Column;
  state: ChecklistStatus;
  checklistError?: string;
  items: VItem[];
  errors: Errors;
  send: Send;
}) {
  const { id, card, column, state, checklistError, items, errors, send } = props;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const done = items.filter((i) => i.done).length;
  const ready = state === "ready";
  return (
    <div>
      <h2>{`#${id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAME[column]}`}</p>
      <div style={{ display: "flex", gap: 8 }}>
        <input data-testid="title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button
          type="button"
          data-testid="rename"
          onClick={() => {
            const t = title.trim();
            if (t !== "") send({ type: "rename", title: t });
          }}
        >
          rename
        </button>
        <button type="button" data-testid="archive" onClick={() => send({ type: "archive" })}>
          archive
        </button>
      </div>
      {errors.rename && <p>{`rename error: ${errors.rename}`}</p>}
      <div data-testid="checklist" style={{ marginTop: 12 }}>
        {state === "ready" && (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {items.map((item) => (
              <ItemRow key={item.key} item={item} send={send} />
            ))}
          </ul>
        )}
        {state === "failed" && `checklist error: ${checklistError ?? ""}`}
        {state !== "ready" && state !== "failed" && "loading checklist"}
      </div>
      {ready && <p data-testid="progress">{`${done}/${items.length} done`}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <input data-testid="item-input" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          type="button"
          data-testid="add-item"
          onClick={() => {
            const t = text.trim();
            if (t === "" || !ready) return;
            send({ type: "addItem", text: t });
            setText("");
          }}
        >
          add
        </button>
      </div>
      {errors.item && <p>{`item error: ${errors.item}`}</p>}
    </div>
  );
}

function ItemRow({ item, send }: { item: VItem; send: Send }) {
  const { id, text, done } = item;
  if (id === null) {
    return (
      <li>
        <span data-testid="item">{`[ ] ${text} (adding…)`}</span>
      </li>
    );
  }
  return (
    <li>
      <span data-testid="item">{`${done ? "[x]" : "[ ]"} ${text}`}</span>{" "}
      <button type="button" data-testid="toggle" onClick={() => send({ type: "toggle", itemId: id, done: !done })}>
        toggle
      </button>
    </li>
  );
}
